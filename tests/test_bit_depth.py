"""Plan 06 slice 2: output bit depth (parser, settings, upload probe, export)."""

import json
import subprocess

import numpy as np
import pytest
from fastapi.testclient import TestClient
from mutagen.aiff import AIFF
from mutagen.flac import FLAC

from audio_processor import (
    AudioProcessor,
    Track,
    build_export_filters,
    parse_source_bit_depth,
    run_ffmpeg,
    target_bit_depth,
)
from backend import api
from config import Config


# --- parser -----------------------------------------------------------------

def _line(codec_and_rest):
    return f"  Stream #0:0: Audio: {codec_and_rest}\n"


@pytest.mark.parametrize(
    "stream,expected",
    [
        ("pcm_s16le ([1][0][0][0] / 0x0001), 44100 Hz, stereo, s16, 1411 kb/s", 16),
        ("pcm_s24le ([1][0][0][0] / 0x0001), 48000 Hz, stereo, s32, 2304 kb/s", 24),
        ("pcm_s32le ([1][0][0][0] / 0x0001), 96000 Hz, stereo, s32, 6144 kb/s", 24),
        ("pcm_f32le ([3][0][0][0] / 0x0003), 48000 Hz, stereo, flt, 3072 kb/s", 24),
        ("pcm_s16be, 44100 Hz, stereo, s16, 1411 kb/s", 16),
        ("pcm_s24be, 44100 Hz, stereo, s32, 2116 kb/s", 24),
        ("flac, 44100 Hz, stereo, s32 (24 bit)", 24),
        ("flac, 44100 Hz, stereo, s16", 16),
        ("pcm_u8 ([1][0][0][0] / 0x0001), 8000 Hz, mono, u8", 16),
        ("somethingweird, 44100 Hz, stereo", None),
        ("flac, 96000 Hz, stereo, s32 (24 bit)", 24),
        ("aac (LC), 44100 Hz, stereo, fltp, 256 kb/s", 24),
    ],
)
def test_parse_source_bit_depth(stream, expected):
    assert parse_source_bit_depth(_line(stream)) == expected


@pytest.mark.parametrize(
    "stream",
    [
        # 8-bit PCM codec names carry no endianness suffix.  ``pcm_s8`` has no sample-format token the
        # fallback knows (``s8``), so only the codec name tells the depth: without it the depth is unknown
        # and the export would go to 24 bit.
        "pcm_s8, 44100 Hz, stereo, s8, 705 kb/s",
        "pcm_s8, 44100 Hz, stereo",
        "pcm_u8 ([1][0][0][0] / 0x0001), 44100 Hz, stereo, u8, 705 kb/s",
    ],
)
def test_parse_source_bit_depth_8_bit(stream):
    assert parse_source_bit_depth(_line(stream)) == 16


@pytest.mark.parametrize(
    "codec",
    ["pcm_bluray", "pcm_s16le_planar", "pcm_s24daud", "pcm_s16be_planar", "pcm_dvd"],
)
def test_parse_source_bit_depth_ignores_other_pcm_names(codec):
    """Word boundaries: only exact ``pcm_<s|u|f><bits>[le|be]`` names are read."""
    assert parse_source_bit_depth(_line(f"{codec}, 48000 Hz, stereo, 1536 kb/s")) is None


def test_parse_unknown_or_empty():
    # Unknown -> None, which export treats as 24 so nothing is ever truncated.
    assert parse_source_bit_depth("") is None
    assert parse_source_bit_depth(None) is None
    assert parse_source_bit_depth("Duration: 00:00:03.00, no streams") is None


def test_target_bit_depth():
    assert target_bit_depth("source", 16) == 16
    assert target_bit_depth("source", 24) == 24
    assert target_bit_depth("source", None) == 24
    assert target_bit_depth("24", 16) == 24


def test_dither_only_with_processing():
    assert build_export_filters(False, "off", None, dither_to_16=True) is None
    chain = build_export_filters(True, "light", None, dither_to_16=True)
    assert chain.endswith("aresample=osf=s16:dither_method=triangular")
    assert "dither" not in build_export_filters(True, "light", None)
    # declick alone or rumble alone also counts as processing
    assert "dither" in build_export_filters(False, "strong", None, dither_to_16=True)
    assert "dither" in build_export_filters(True, "off", None, dither_to_16=True)
    # the chain starts in double precision so every filter runs in doubles; rumble alone included
    assert build_export_filters(True, "off", None) == "aformat=sample_fmts=dblp,highpass=f=15"
    assert build_export_filters(False, "light", None) == "aformat=sample_fmts=dblp,adeclick=t=2.5:b=3:w=30"
    assert build_export_filters(True, "medium", None, dither_to_16=True) == (
        "aformat=sample_fmts=dblp,highpass=f=15,adeclick=t=1.8:b=3:w=30,"
        "aresample=osf=s16:dither_method=triangular"
    )
    # one aformat only, even where the hum notch and the zero-phase rumble carry their own
    for chain in (build_export_filters(True, "off", None, hum=50), build_export_filters(True, "off", None, hum=60, zero_phase_hum=True, zero_phase_rumble=True)):
        assert chain.count("aformat=sample_fmts=dblp") == 1 and chain.startswith("aformat=sample_fmts=dblp,")


# --- settings ---------------------------------------------------------------

client = TestClient(api.app)


@pytest.fixture
def tmp_config(tmp_path, monkeypatch):
    cfg = Config(env_path=tmp_path / ".env", settings_path=tmp_path / "settings.json")
    monkeypatch.setattr(api, "config", cfg)
    return cfg


def test_bit_depth_default_persist_validate(tmp_config, tmp_path):
    assert client.get("/api/config").json()["bit_depth"] == "source"
    r = client.put("/api/config", json={"bit_depth": "24"})
    assert r.status_code == 200 and r.json()["bit_depth"] == "24"
    assert json.loads((tmp_path / "settings.json").read_text())["BIT_DEPTH"] == "24"
    reloaded = Config(env_path=tmp_path / ".env", settings_path=tmp_path / "settings.json")
    assert reloaded.bit_depth == "24"
    assert client.put("/api/config", json={"bit_depth": "16"}).status_code == 400
    assert client.get("/api/config").json()["bit_depth"] == "24"


def test_invalid_stored_value_falls_back(tmp_path):
    (tmp_path / "settings.json").write_text(json.dumps({"BIT_DEPTH": "32"}))
    cfg = Config(env_path=tmp_path / ".env", settings_path=tmp_path / "settings.json")
    assert cfg.bit_depth == "source"


# --- real ffmpeg ------------------------------------------------------------

def make_audio(path, sample_fmt_codec, seconds=4):
    codec = sample_fmt_codec
    r = run_ffmpeg(
        ["-f", "lavfi", "-i", f"anoisesrc=d={seconds}:c=pink:r=44100:a=0.3:seed=7",
         "-ac", "2", "-c:a", codec, "-y", str(path)],
        capture_output=True,
    )
    assert r.returncode == 0, r.stderr
    return path


def pcm_md5(path, start=None, dur=None, codec="pcm_s32le"):
    """md5 of decoded PCM (s32 container so 16/24-bit compare losslessly)."""
    args = []
    if start is not None:
        args += ["-ss", str(start), "-t", str(dur)]
    args += ["-i", str(path), "-f", "md5", "-c:a", codec, "-"]
    r = run_ffmpeg(args, capture_output=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def export(src, out, fmt, src_depth, setting="source", restore=False, gain=None):
    ap = AudioProcessor()
    track = Track(number=1, start=1.0, end=3.0)
    ok = ap.extract_track(
        src, track, out, fmt,
        rumble=restore,
        declick="light" if restore else "off",
        gain_db=gain,
        bit_depth=target_bit_depth(setting, src_depth),
    )
    assert ok
    return out


def depth_of(path):
    if path.suffix == ".flac":
        return FLAC(str(path)).info.bits_per_sample
    return AIFF(str(path)).info.bits_per_sample


@pytest.fixture
def wav16(tmp_path):
    return make_audio(tmp_path / "s16.wav", "pcm_s16le")


@pytest.fixture
def wav24(tmp_path):
    return make_audio(tmp_path / "s24.wav", "pcm_s24le")


@pytest.mark.parametrize("fmt", ["flac", "aiff"])
def test_8_bit_source_exports_at_16_bit(tmp_path, fmt):
    src = make_audio(tmp_path / "u8.wav", "pcm_u8")
    depth = AudioProcessor().probe_audio(src)[1]
    out = export(src, tmp_path / f"o.{fmt}", fmt, depth)
    assert depth_of(out) == 16


def test_probe_audio(wav16, wav24, tmp_path):
    ap = AudioProcessor()
    d16, b16 = ap.probe_audio(wav16)
    d24, b24 = ap.probe_audio(wav24)
    aif = make_audio(tmp_path / "s24.aiff", "pcm_s24be")
    assert (b16, b24, ap.probe_audio(aif)[1]) == (16, 24, 24)
    assert abs(d16 - 4.0) < 0.1 and abs(d24 - 4.0) < 0.1


def test_16_none_source_is_16_and_bit_exact(wav16, tmp_path):
    out = export(wav16, tmp_path / "o.flac", "flac", 16)
    assert depth_of(out) == 16
    assert pcm_md5(out) == pcm_md5(wav16, 1.0, 2.0)


def test_16_restore_source_is_16(wav16, tmp_path):
    out = export(wav16, tmp_path / "o.flac", "flac", 16, restore=True)
    assert depth_of(out) == 16


def test_16_restore_24_setting_is_24(wav16, tmp_path):
    out = export(wav16, tmp_path / "o.flac", "flac", 16, setting="24", restore=True)
    assert depth_of(out) == 24


def test_24_none_source_is_24(wav24, tmp_path):
    out = export(wav24, tmp_path / "o.flac", "flac", 24)
    assert depth_of(out) == 24
    assert pcm_md5(out) == pcm_md5(wav24, 1.0, 2.0)


def test_24_to_aiff_source_is_24(wav24, tmp_path):
    out = export(wav24, tmp_path / "o.aiff", "aiff", 24)
    assert depth_of(out) == 24
    assert pcm_md5(out) == pcm_md5(wav24, 1.0, 2.0)


def test_16_to_aiff_album_gain_is_16(wav16, tmp_path):
    out = export(wav16, tmp_path / "o.aiff", "aiff", 16, gain=-3.0)
    assert depth_of(out) == 16


def test_16_to_aiff_unprocessed_bit_exact(wav16, tmp_path):
    out = export(wav16, tmp_path / "o.aiff", "aiff", 16)
    assert pcm_md5(out) == pcm_md5(wav16, 1.0, 2.0)


def test_24_src_24bit_flac_with_gain_still_24(wav24, tmp_path):
    out = export(wav24, tmp_path / "o.flac", "flac", 24, gain=-2.0)
    assert depth_of(out) == 24


# --- upload probe -----------------------------------------------------------

def test_upload_records_source_bit_depth(wav24, wav16, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path / "up")
    monkeypatch.setattr(api, "start_envelope", lambda *a, **k: None)

    async def _noop(*a, **k):
        return None

    monkeypatch.setattr(api, "preconvert_to_mp3", _noop)
    for path, expected in ((wav24, 24), (wav16, 16)):
        with open(path, "rb") as fh:
            r = client.post("/api/upload", files={"files": (path.name, fh, "audio/wav")})
        assert r.status_code == 200, r.text
        fid = r.json()["files"][0]["id"]
        assert api.session_store.get(fid).source_bit_depth == expected


@pytest.mark.parametrize('requested, expected', [('24', '24'), ('source', 'source'), (None, 'source')])
def test_recovered_export_uses_its_saved_depth(tmp_config, tmp_path, monkeypatch, requested, expected):
    """A recovered workspace can differ from today's server default without changing that default."""
    import asyncio
    from backend.sessions import SessionStore

    store = SessionStore()
    monkeypatch.setattr(api, 'session_store', store)
    source = tmp_path / 'recovered.wav'
    source.write_bytes(b'fake audio; the pipeline is stubbed')
    store.create('depth-recovery', source, source.name, 120, source.stat().st_size)
    specs = []

    def capture_spec(session, spec, *args):
        """Capture the export contract without invoking FFmpeg or Discogs."""
        specs.append(spec)

    monkeypatch.setattr(api.pipeline, 'run', capture_spec)
    request = api.ProcessRequest(file_id='depth-recovery', release_id=7, track_mapping=[], bit_depth=requested)
    asyncio.run(api.process_file_background(request))
    assert specs[0].bit_depth == expected
    assert api.config.bit_depth == 'source'
    invalid = client.post('/api/process', json={
        'file_id': 'depth-recovery', 'release_id': 7, 'track_mapping': [], 'bit_depth': '16'})
    assert invalid.status_code == 400


def _decode_s32(path, start=None, duration=None):
    args = ["-ss", str(start), "-t", str(duration)] if start is not None else []
    args += ["-v", "error", "-i", str(path), "-f", "s32le", "-ac", "2", "pipe:1"]
    out = run_ffmpeg(args, text=False, capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype="<i4")


def test_rumble_only_16_bit_export_is_really_dithered(tmp_path):
    """highpass accepts s16p: without the leading aformat a rumble-only chain stays in 16-bit
    integers and the dither is a plain repack (byte-identical output).  The reference is the
    export's own chain without the dither (double-precision highpass, plain rounding to s16)."""
    src = make_audio(tmp_path / "s16.wav", "pcm_s16le", seconds=5)
    out = tmp_path / "o.flac"
    assert AudioProcessor().extract_track(
        src, Track(number=1, start=1.0, end=3.0), out, "flac", rumble=True,
        bit_depth=target_bit_depth("source", 16),
    )
    undithered = tmp_path / "plain.flac"
    run_ffmpeg(["-y", "-i", str(src), "-af", build_export_filters(True, "off", None), "-c:a", "flac",
                "-sample_fmt", "s16", str(undithered)], capture_output=True, check=True)
    # Same filter state from sample 0 (the export reads 1 s of pre-roll), so the interiors line up
    exported = _decode_s32(out).astype(np.int64)
    reference = _decode_s32(undithered, 1.0, 2.0).astype(np.int64)
    count = min(len(exported), len(reference))
    lsb_diff = np.abs(exported[:count] - reference[:count]) // 65536   # one 16-bit step in s32 words
    assert lsb_diff.any(), "the export equals the undithered chain: no dither was applied"
    assert lsb_diff.max() <= 2, "dither moves a sample by a step or two at most"


def test_rumble_only_16_bit_source_at_24_uses_the_low_bits(tmp_path):
    """At the 24-bit setting a rumble-only export must not be a 16-bit signal padded with zeros."""
    src = make_audio(tmp_path / "s16.wav", "pcm_s16le")
    out = export(src, tmp_path / "o.flac", "flac", 16, setting="24")  # unprocessed: low bits are zero
    assert not np.any((_decode_s32(out) >> 8) & 0xFF)
    out = tmp_path / "r.flac"
    assert AudioProcessor().extract_track(
        src, Track(number=1, start=1.0, end=3.0), out, "flac", rumble=True,
        bit_depth=target_bit_depth("24", 16),
    )
    assert np.any((_decode_s32(out) >> 8) & 0xFF), "the low 8 bits of the 24-bit output are all zero"
