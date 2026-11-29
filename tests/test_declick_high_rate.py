"""Above 48 kHz, Medium/Strong click removal runs as Light, and the extract timeout scales.

See the measurement note above ``DECLICK_PRESETS`` in audio_processor.py.  Every place that runs
adeclick on a source (export, album-gain measurement, the A/B test, the click scan) must use the
strength that source's rate allows, or the measurement, the preview and the scan would not
describe what the export does.
"""

import shutil
import subprocess
import uuid

import pytest
from fastapi.testclient import TestClient

import audio_processor
import backend.api as api
import click_detection
from audio_processor import (
    DECLICK_PRESETS,
    EXTRACT_TIMEOUT_MIN_S,
    AudioProcessor,
    Loudness,
    LoudnessSource,
    Track,
    build_export_filters,
    effective_declick,
    extract_timeout_s,
    run_ffmpeg,
)
from backend.api import app, session_store

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


@pytest.mark.parametrize("rate", [44100, 48000])
@pytest.mark.parametrize("level", ["off", "light", "medium", "strong"])
def test_rates_up_to_48k_keep_the_chosen_strength(level, rate):
    assert effective_declick(level, rate) == level


@pytest.mark.parametrize("rate", [88200, 96000, 192000])
def test_medium_and_strong_run_as_light_above_48k(rate):
    assert effective_declick("medium", rate) == "light"
    assert effective_declick("strong", rate) == "light"
    assert effective_declick("light", rate) == "light"
    assert effective_declick("off", rate) == "off"


@pytest.mark.parametrize("level", ["off", "light", "medium", "strong"])
def test_unknown_rate_changes_nothing(level):
    assert effective_declick(level, None) == level


def test_timeout_has_a_floor_and_grows_with_duration_and_rate():
    assert extract_timeout_s(20, 44100) == EXTRACT_TIMEOUT_MIN_S == 600
    assert extract_timeout_s(20, None) == EXTRACT_TIMEOUT_MIN_S
    assert extract_timeout_s(1200, 44100) == 4800
    assert extract_timeout_s(1200, 48000) == 4800
    assert extract_timeout_s(1200, 96000) == pytest.approx(9600)
    assert extract_timeout_s(1200, 96000) > extract_timeout_s(900, 96000)
    assert extract_timeout_s(1200, None) == 4800


def _make_wav(path, rate, seconds=4):
    run_ffmpeg(
        ["-y", "-f", "lavfi", "-i", f"anoisesrc=d={seconds}:c=pink:r={rate}:a=0.3:seed=7",
         "-ac", "2", "-c:a", "pcm_s16le", str(path)],
        capture_output=True, check=True,
    )
    return path


@pytest.fixture
def ffmpeg_calls(monkeypatch):
    """Record every ffmpeg call extract_track makes, delegating to the real binary.

    The real call gets at least 120 s: tests may lower the timeout floor to see the scaled
    value, and that value must not become a wall-clock limit on a loaded CI runner."""
    calls = []
    real = audio_processor.run_ffmpeg

    def spy(args, **kwargs):
        calls.append((list(args), kwargs))
        return real(args, **{**kwargs, "timeout": max(kwargs.get("timeout") or 0, 120)})

    monkeypatch.setattr(audio_processor, "run_ffmpeg", spy)
    return calls


def _encode_call(calls):
    """The call that writes the track (the only one with ``-y``)."""
    return next(c for c in calls if "-y" in c[0])


@needs_ffmpeg
def test_strong_at_96k_runs_the_light_preset_with_a_scaled_timeout(tmp_path, ffmpeg_calls, monkeypatch):
    # Without the floor, a 2 s cut at 96 kHz gets 2 s x 4 x 2 (rate factor): shows the scaled value
    # really reaches ffmpeg (with the 600 s floor a fixed timeout would pass too).
    monkeypatch.setattr(audio_processor, "EXTRACT_TIMEOUT_MIN_S", 0)
    src = _make_wav(tmp_path / "hi.wav", 96000)
    out = tmp_path / "o.flac"
    assert AudioProcessor().extract_track(src, Track(1, 1.0, 3.0), out, "flac", declick="strong")
    args, kwargs = _encode_call(ffmpeg_calls)
    chain = args[args.index("-af") + 1]
    assert DECLICK_PRESETS["light"] in chain
    assert DECLICK_PRESETS["strong"] not in chain
    assert kwargs["timeout"] == pytest.approx(16.0)


@needs_ffmpeg
def test_strong_at_44k_keeps_the_strong_preset(tmp_path, ffmpeg_calls):
    src = _make_wav(tmp_path / "cd.wav", 44100)
    out = tmp_path / "o.flac"
    assert AudioProcessor().extract_track(src, Track(1, 1.0, 3.0), out, "flac", declick="strong")
    args, kwargs = _encode_call(ffmpeg_calls)
    assert DECLICK_PRESETS["strong"] in args[args.index("-af") + 1]
    assert kwargs["timeout"] == EXTRACT_TIMEOUT_MIN_S


@needs_ffmpeg
def test_a_timed_out_extraction_returns_false(tmp_path, monkeypatch):
    """The pipeline fails the job on False; a real timeout must produce it (subprocess.run
    kills ffmpeg and raises TimeoutExpired, which extract_track turns into False)."""
    src = _make_wav(tmp_path / "cd.wav", 44100)
    out = tmp_path / "o.flac"
    real = audio_processor.run_ffmpeg

    def time_out_on_encode(args, **kwargs):
        if "-y" in args:
            out.write_bytes(b"partial")   # what a killed ffmpeg leaves behind
            raise subprocess.TimeoutExpired(args, kwargs.get("timeout"))
        return real(args, **kwargs)

    monkeypatch.setattr(audio_processor, "run_ffmpeg", time_out_on_encode)
    assert AudioProcessor().extract_track(src, Track(1, 1.0, 3.0), out, "flac", declick="light") is False


# --- album-gain measurement: the same strength as the export ------------------------------

class _Graphs(list):
    """The captured graphs, plus the timeout each pass was given."""
    def __init__(self):
        super().__init__()
        self.timeouts = []


@pytest.fixture
def measured_graphs(monkeypatch):
    """Capture the ffmpeg arguments of every loudness pass instead of running it."""
    graphs = _Graphs()

    def fake_measure(self, args, timeout=audio_processor.MEASURE_TIMEOUT_MIN_S):
        graphs.append(" ".join(args))
        graphs.timeouts.append(timeout)
        return Loudness(-20.0, -3.0)

    monkeypatch.setattr(AudioProcessor, "_measure", fake_measure)
    return graphs


@needs_ffmpeg
def test_measure_ranges_uses_the_effective_strength_of_each_range(tmp_path, measured_graphs):
    hi = _make_wav(tmp_path / "hi.wav", 96000)
    cd = _make_wav(tmp_path / "cd.wav", 44100)
    audio = AudioProcessor()
    # Panel strong and a per-track medium override, both above 48 kHz: everything runs as light.
    audio.measure_ranges(hi, [(0.5, 2.0), (2.0, 3.5, "medium")], False, "strong")
    graph = measured_graphs[-1]
    assert DECLICK_PRESETS["light"] in graph
    assert DECLICK_PRESETS["strong"] not in graph and DECLICK_PRESETS["medium"] not in graph
    # At 44.1 kHz the same request keeps both strengths.
    audio.measure_ranges(cd, [(0.5, 2.0), (2.0, 3.5, "medium")], False, "strong")
    graph = measured_graphs[-1]
    assert DECLICK_PRESETS["strong"] in graph and DECLICK_PRESETS["medium"] in graph


@needs_ffmpeg
def test_measure_ranges_maps_strong_and_medium_overrides_alike_at_96k(tmp_path, measured_graphs):
    """Strong and medium ranges at 96 kHz both run as light."""
    hi = _make_wav(tmp_path / "hi.wav", 96000)
    AudioProcessor().measure_ranges(hi, [(0.5, 2.0, "strong"), (2.0, 3.5, "medium")], False, "off")
    assert DECLICK_PRESETS["light"] in measured_graphs[-1]


@needs_ffmpeg
def test_measure_sources_uses_each_sources_own_rate(tmp_path, measured_graphs):
    hi = _make_wav(tmp_path / "hi.wav", 96000)
    cd = _make_wav(tmp_path / "cd.wav", 44100)
    audio = AudioProcessor()
    audio.measure_sources([
        LoudnessSource(hi, [(0.5, 2.0), (2.0, 3.5, "medium")], False, "strong"),
        LoudnessSource(cd, [(0.5, 2.0)], False, "strong"),
    ])
    final = measured_graphs[-1]                       # the combined pass
    chains = final.split("-filter_complex ")[1].split(";")
    hi_parts, cd_part = chains[:2], chains[2]
    for part in hi_parts:
        assert DECLICK_PRESETS["light"] in part and DECLICK_PRESETS["strong"] not in part
    assert DECLICK_PRESETS["strong"] in cd_part
    # The per-source native pass of a mixed group (peak bound) agrees with the export too.
    assert any(DECLICK_PRESETS["light"] in g and DECLICK_PRESETS["strong"] not in g
               for g in measured_graphs[:-1])


# --- A/B test: processed and Removed renders, album gain -----------------------------------

@pytest.fixture
def session_at(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path / "uploads")
    created = []

    def make(rate, seconds=12):
        source = _make_wav(tmp_path / f"s{rate}.wav", rate, seconds)
        file_id = str(uuid.uuid4())
        session_store.create(
            session_id=file_id, source_audio=source, source_filename="t.wav",
            source_duration=float(seconds), source_size=source.stat().st_size,
        )
        api.get_session_path(file_id).mkdir(parents=True, exist_ok=True)
        created.append(file_id)
        return file_id

    yield make
    for file_id in created:
        session_store.remove(file_id)


def _ab(client, file_id, **kw):
    body = {"file_id": file_id, "start": 1.0, "end": 5.0, "rumble": False, "declick": "strong",
            "album_gain": False}
    body.update(kw)
    return client.post("/api/restoration-test", json=body)


@needs_ffmpeg
def test_ab_test_renders_the_strength_the_export_would_use(session_at):
    client = TestClient(app)
    hi, cd = session_at(96000), session_at(44100)
    body_hi = _ab(client, hi)
    assert body_hi.status_code == 200, body_hi.text
    assert body_hi.json()["chain"] == build_export_filters(False, "light", None)
    assert body_hi.json()["declick"] == "light"
    body_cd = _ab(client, cd)
    assert body_cd.status_code == 200, body_cd.text
    assert body_cd.json()["chain"] == build_export_filters(False, "strong", None)
    # The 96 kHz Strong request shares its cached render with a Light request (same chain).
    light = _ab(client, hi, declick="light").json()
    assert light["processed_url"] == body_hi.json()["processed_url"]
    assert light["cached"] is True


@needs_ffmpeg
def test_ab_album_gain_measures_the_effective_strength(session_at, measured_graphs):
    client = TestClient(app)
    hi = session_at(96000)
    res = _ab(client, hi, album_gain=True, album_ranges=[[1.0, 3.0], [3.0, 5.0, "medium"]])
    assert res.status_code == 200, res.text
    graph = next(g for g in measured_graphs if "concat" in g)
    assert DECLICK_PRESETS["light"] in graph
    assert DECLICK_PRESETS["strong"] not in graph and DECLICK_PRESETS["medium"] not in graph


# --- click scan: the effective strength is what is scanned, cached and reported -------------

@pytest.fixture
def scan_calls(monkeypatch):
    calls = []

    def fake_scan(source, start, end, strength, *args, **kwargs):
        calls.append(strength)
        return [1.0, 2.0]

    monkeypatch.setattr(click_detection, "scan_clicks", fake_scan)
    return calls


def _wait(client, file_id, declick):
    import time
    for _ in range(100):
        body = client.get(f"/api/clicks/{file_id}", params={"declick": declick}).json()
        if body["status"] in ("done", "error"):
            return body
        time.sleep(0.05)
    raise AssertionError("scan did not finish")


@needs_ffmpeg
def test_click_scan_above_48k_runs_reports_and_caches_as_light(session_at, scan_calls):
    hi = session_at(96000, seconds=24)
    with TestClient(app) as client:
        started = client.post(f"/api/clicks/{hi}", json={"declick": "strong"}).json()
        assert started["strength"] == "light" and started["requested"] == "strong"
        done = _wait(client, hi, "strong")
        assert done["status"] == "done"
        assert done["strength"] == "light" and done["requested"] == "strong"
        assert scan_calls == ["light"]
        assert (api.get_session_path(hi) / "clicks_light.json").is_file()
        assert not (api.get_session_path(hi) / "clicks_strong.json").exists()
        # Panel Off scans at Medium, which is Light up here: the same cached result, no new scan.
        again = client.post(f"/api/clicks/{hi}", json={"declick": "off"}).json()
        assert again["status"] == "done" and again["strength"] == "light" and again["requested"] == "off"
        assert scan_calls == ["light"]


@needs_ffmpeg
def test_click_scan_at_44k_keeps_the_requested_strength(session_at, scan_calls):
    cd = session_at(44100, seconds=24)
    with TestClient(app) as client:
        client.post(f"/api/clicks/{cd}", json={"declick": "strong"})
        done = _wait(client, cd, "strong")
        assert done["strength"] == "strong" and scan_calls == ["strong"]
        assert (api.get_session_path(cd) / "clicks_strong.json").is_file()


@needs_ffmpeg
def test_measurement_timeouts_scale_with_the_audio_and_its_rate(tmp_path, measured_graphs, monkeypatch):
    """The measurement runs the clean-up chain once more, so it gets the export's allowance
    (4 s per second of audio, x rate/48 kHz) instead of a fixed 1800 s. Floor lowered to 0 so the
    scaled value shows."""
    monkeypatch.setattr(audio_processor, "MEASURE_TIMEOUT_MIN_S", 0)
    hi = _make_wav(tmp_path / "hi.wav", 96000)
    cd = _make_wav(tmp_path / "cd.wav", 44100)
    audio = AudioProcessor()
    audio.measure_ranges(hi, [(0.5, 2.0), (2.0, 3.5)], False, "light")
    assert measured_graphs.timeouts[-1] == pytest.approx(3.0 * 4 * 2)
    audio.measure_ranges(cd, [(0.5, 3.5)], False, "light")
    assert measured_graphs.timeouts[-1] == pytest.approx(3.0 * 4)
    sources = [LoudnessSource(cd, [(0.5, 3.5)], False, "light"), LoudnessSource(hi, [(0.5, 3.5)], False, "light")]
    audio.measure_sources(sources)
    assert measured_graphs.timeouts[-1] == pytest.approx(3.0 * 4 + 3.0 * 4 * 2)
