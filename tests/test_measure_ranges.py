"""``AudioProcessor.measure_ranges`` must hear exactly what the export writes: only the
active ranges, cut sample-exactly (ffmpeg's ``aselect`` keeps or drops whole decoder
frames, so a frame straddling a range's end used to leak neighbouring audio in)."""

import re

import pytest

from audio_processor import AudioProcessor, Track, album_gain_db, run_ffmpeg


def make_wav(path, expression, seconds):
    result = run_ffmpeg(
        ["-f", "lavfi", "-i", f"aevalsrc='{expression}':s=44100:d={seconds}",
         "-c:a", "pcm_s16le", "-y", str(path)],
        capture_output=True,
    )
    assert result.returncode == 0, result.stderr
    return path


def test_unfiltered_measurement_matches_export(tmp_path):
    # A quiet kept track, then loud audio 0.5 ms after its end that is NOT exported.
    source = make_wav(
        tmp_path / "s.wav",
        "(0.9*gte(t,15.0005)+0.01*lt(t,15.0005))*sin(2*PI*1000*t)", 20,
    )
    processor = AudioProcessor()
    measured = processor.measure_ranges(source, [(5.0, 15.0)])
    exported_path = tmp_path / "o.flac"
    assert processor.extract_track(
        source, Track(number=1, start=5.0, end=15.0), exported_path, "flac", gain_db=0.0, bit_depth=24
    )
    exported = processor.measure_file(exported_path)
    assert measured.true_peak == pytest.approx(exported.true_peak, abs=0.3)
    assert album_gain_db(measured) == pytest.approx(album_gain_db(exported), abs=0.3)


@pytest.mark.parametrize("rumble", [False, True])
def test_audio_outside_the_active_ranges_is_not_measured(tmp_path, rumble):
    # 0-5 s and 12-17 s quiet (kept); 5-10 s loud, e.g. an ignored track between them (the
    # quiet second range starts 2 s after it so a high-pass step transient has died away).
    source = make_wav(
        tmp_path / "s.wav",
        "(0.8*gte(t,5)*lt(t,10)+0.03*(1-gte(t,5)*lt(t,10)))*sin(2*PI*440*t)", 17,
    )
    quiet_only = make_wav(tmp_path / "q.wav", "0.03*sin(2*PI*440*t)", 10)
    processor = AudioProcessor()
    measured = processor.measure_ranges(source, [(0.0, 5.0), (12.0, 17.0)], rumble=rumble)
    expected = processor.measure_ranges(quiet_only, [(0.0, 10.0)], rumble=rumble)
    assert measured.integrated == pytest.approx(expected.integrated, abs=0.3)
    assert measured.true_peak == pytest.approx(expected.true_peak, abs=0.3)
    assert measured.true_peak < -20, "the loud stretch must not set the peak"


def test_each_range_is_cut_exactly_like_the_export_cuts_it(tmp_path, monkeypatch):
    """With album gain on, the export always cuts a padded window and trims it sample-exactly
    (a gain counts as processing).  The measurement must read the same samples: compare the
    seek/duration and trim arguments ffmpeg receives, for ranges whose sample boundaries fall
    between decoder frames (11 of 65 such ranges differed by one sample on an unpadded cut)."""
    import audio_processor

    source = make_wav(tmp_path / "s.wav", "0.1*sin(2*PI*440*t)", 40)
    ranges = [(0.0, 7.123456), (7.123456, 14.987654), (14.987654, 30.000333), (30.000333, 39.9)]
    calls = []
    real = audio_processor.run_ffmpeg

    def spy(args, **kwargs):
        calls.append(list(args))
        return real(args, **kwargs)

    monkeypatch.setattr(audio_processor, "run_ffmpeg", spy)
    processor = AudioProcessor()

    def cut_arguments(call):
        """(seek, duration) of each input and the atrim sample bounds, in order."""
        seeks = [(call[i + 1], call[i + 3]) for i, arg in enumerate(call) if arg == "-ss"]
        trims = re.findall(r"atrim=start_sample=(\d+):end_sample=(\d+)", " ".join(call))
        return seeks, trims

    exported = []
    for number, (start, end) in enumerate(ranges, 1):
        calls.clear()
        assert processor.extract_track(
            source, Track(number=number, start=start, end=end), tmp_path / f"o{number}.flac", "flac",
            gain_db=0.0, bit_depth=24,
        )
        exported.append(cut_arguments(next(c for c in calls if "-af" in c)))
    calls.clear()
    assert processor.measure_ranges(source, ranges) is not None
    seeks, trims = cut_arguments(next(c for c in calls if "ebur128" in " ".join(c)))
    assert seeks == [e[0][0] for e in exported]
    assert trims == [e[1][0] for e in exported]


@pytest.mark.parametrize("rumble", [False, True])
def test_measured_samples_are_the_exported_samples(tmp_path, monkeypatch, rumble):
    """Render the measurement graph (without ebur128) to PCM and compare it with what
    ``extract_track`` writes for the same ranges: same sample count and the same samples
    (up to the 24-bit export's quantisation), at awkward range edges."""
    import numpy as np

    source = tmp_path / "noise.wav"
    result = run_ffmpeg(
        ["-f", "lavfi", "-i", "anoisesrc=d=12:c=pink:r=44100:a=0.3:s=7", "-ac", "2",
         "-c:a", "pcm_s16le", "-y", str(source)],
        capture_output=True,
    )
    assert result.returncode == 0, result.stderr
    ranges = [(0.0, 3.0001), (3.0001, 7.123457), (11.2, 12.0)]
    processor = AudioProcessor()
    captured = {}
    monkeypatch.setattr(processor, "_measure", lambda args, timeout=1800: captured.setdefault("args", list(args)))
    processor.measure_ranges(source, ranges, rumble=rumble)
    args = captured["args"]
    graph = args[-1].replace(",ebur128=peak=true:framelog=quiet", "")
    assert "ebur128" not in graph
    measured = run_ffmpeg(
        [*args[:-1], graph, "-f", "s32le", "-c:a", "pcm_s32le", "-"], capture_output=True, text=False
    )
    assert measured.returncode == 0
    measured_samples = np.frombuffer(measured.stdout, dtype="<i4")

    exported = []
    for number, (start, end) in enumerate(ranges, 1):
        out = tmp_path / f"e{number}.flac"
        assert processor.extract_track(
            source, Track(number=number, start=start, end=end), out, "flac",
            rumble=rumble, gain_db=0.0, bit_depth=24,
        )
        decoded = run_ffmpeg(["-v", "error", "-i", str(out), "-f", "s32le", "-c:a", "pcm_s32le", "-"],
                             capture_output=True, text=False)
        exported.append(np.frombuffer(decoded.stdout, dtype="<i4"))
    expected = np.concatenate(exported)
    assert len(measured_samples) == len(expected)
    assert np.abs(measured_samples.astype(np.int64) - expected).max() <= 256  # 24-bit quantisation in a 32-bit word


@pytest.mark.parametrize("rumble", [False, True])
def test_shared_album_measurement_hears_the_exported_samples(tmp_path, monkeypatch, rumble):
    """``measure_sources`` (shared album jobs) cuts each range like the export too: its graph,
    rendered to PCM, equals the concatenated exports of both recordings, sample for sample."""
    import numpy as np
    from audio_processor import LoudnessSource

    def noise(name, seed):
        path = tmp_path / name
        result = run_ffmpeg(
            ["-f", "lavfi", "-i", f"anoisesrc=d=10:c=pink:r=44100:a=0.3:s={seed}", "-ac", "2",
             "-c:a", "pcm_s16le", "-y", str(path)], capture_output=True)
        assert result.returncode == 0, result.stderr
        return path

    first, second = noise("a.wav", 3), noise("b.wav", 5)
    # Many awkward edges: an unpadded -ss/-t cut was off by a sample on roughly one range in six.
    cuts = [0.0, 0.7311, 1.4097, 2.2231, 3.0001, 3.8449, 4.5519, 5.3367, 6.1993, 7.123457, 8.0013, 9.9]
    ranges_a = list(zip(cuts, cuts[1:]))
    ranges_b = [(1.234567, 9.9), (0.0173, 0.9141)]
    processor = AudioProcessor()
    captured = {}
    def capture_graph(args, timeout=1800):
        captured["args"] = list(args)  # only the graph is wanted; no measurement result

    monkeypatch.setattr(processor, "_measure", capture_graph)
    processor.measure_sources([LoudnessSource(first, ranges_a, rumble=rumble),
                               LoudnessSource(second, ranges_b, rumble=rumble)])
    args = captured["args"]
    graph = args[-1].replace(",ebur128=peak=true:framelog=quiet", "")
    measured = run_ffmpeg([*args[:-1], graph, "-f", "s32le", "-c:a", "pcm_s32le", "-"],
                          capture_output=True, text=False)
    assert measured.returncode == 0
    exported = []
    for source, ranges in ((first, ranges_a), (second, ranges_b)):
        for number, (start, end) in enumerate(ranges, 1):
            out = tmp_path / f"e_{source.name}_{number}.flac"
            assert processor.extract_track(source, Track(number=number, start=start, end=end), out, "flac",
                                           rumble=rumble, gain_db=0.0, bit_depth=24)
            decoded = run_ffmpeg(["-v", "error", "-i", str(out), "-f", "s32le", "-c:a", "pcm_s32le", "-"],
                                 capture_output=True, text=False)
            exported.append(np.frombuffer(decoded.stdout, dtype="<i4"))
    expected = np.concatenate(exported)
    got = np.frombuffer(measured.stdout, dtype="<i4")
    assert len(got) == len(expected)
    assert np.abs(got.astype(np.int64) - expected).max() <= 256
