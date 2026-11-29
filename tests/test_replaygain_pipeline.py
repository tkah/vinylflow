"""``pipeline.write_replaygain_paths``: which files are tagged, what the album value covers, and
what the progress message says when something was skipped (fakes; real ffmpeg is exercised in
test_pipeline_loudness.py)."""

from pathlib import Path

import pytest

from audio_processor import Loudness, format_replaygain_gain, format_replaygain_peak
from backend.sessions import pipeline


class FakeAudio:
    """measure_file / measure_files answer from attributes: a value is returned, an Exception raised."""

    def __init__(self):
        self.file_loudness = Loudness(-20.0, -3.0)   # a callable is asked per path
        self.album_loudness = Loudness(-20.0, -10.0)  # peak below the tracks': must not win
        self.measured_files = []
        self.measured_album_paths = []

    @staticmethod
    def _answer(value):
        if isinstance(value, Exception):
            raise value
        return value

    def measure_file(self, path):
        self.measured_files.append(Path(path))
        value = self.file_loudness
        return self._answer(value(path) if callable(value) else value)

    def measure_files(self, paths):
        self.measured_album_paths.append([Path(path) for path in paths])
        return self._answer(self.album_loudness)


class FakeMetadata:
    def __init__(self):
        self.calls = []
        self.error = None
        self.ok = True

    def write_replaygain(self, path, output_format, track_gain, track_peak, album_gain, album_peak):
        if self.error:
            raise self.error
        self.calls.append((Path(path).name, track_gain, track_peak, album_gain, album_peak))
        return self.ok


def tag(paths, audio=None, metadata=None, **kwargs):
    audio, metadata = audio or FakeAudio(), metadata or FakeMetadata()
    messages = []
    result = pipeline.write_replaygain_paths(
        [Path(p) for p in paths], "flac", audio, metadata, lambda event: messages.append(event.message), **kwargs
    )
    return result, audio, metadata, messages


def test_clean_run_says_tags_written_and_the_album_peak_is_the_highest():
    ok, _, metadata, messages = tag(["a.flac", "b.flac"])
    assert ok and messages[-1].startswith("ReplayGain tags written")
    assert all(call[4] == format_replaygain_peak(-3.0) for call in metadata.calls), "album peak >= every track peak"
    assert all(call[3] == format_replaygain_gain(2.0) for call in metadata.calls)


def test_a_track_that_could_not_be_measured_is_named():
    audio = FakeAudio()
    audio.file_loudness = lambda path: None if Path(path).name == "a.flac" else Loudness(-20.0, -3.0)
    ok, _, metadata, messages = tag(["a.flac", "b.flac"], audio)
    assert not ok and messages[-1] == "Warning: ReplayGain track tags missing for 1 of 2 files"
    assert metadata.calls[0][1] is None and metadata.calls[0][3] is not None, "album tags only for that file"


def test_a_failed_album_measurement_says_album_tags_were_skipped():
    audio = FakeAudio()
    audio.album_loudness = None
    ok, _, metadata, messages = tag(["a.flac", "b.flac"], audio)
    assert not ok
    assert messages[-1] == "Warning: ReplayGain album tags skipped (album loudness could not be measured)"
    assert all(call[3] is None and call[1] is not None for call in metadata.calls)


def test_an_incomplete_album_group_skips_the_album_value_without_a_warning():
    ok, audio, metadata, messages = tag(["a.flac"], include_album=False)
    assert ok and messages[-1] == "Track ReplayGain tags written; shared album tags skipped"
    assert audio.measured_album_paths == [] and metadata.calls[0][3] is None


def test_unwritable_tags_are_counted():
    metadata = FakeMetadata()
    metadata.ok = False
    ok, _, _, messages = tag(["a.flac", "b.flac"], metadata=metadata)
    assert not ok and messages[-1] == "Warning: ReplayGain tags could not be written for 2 of 2 files"


@pytest.mark.parametrize("failing", ["measure_file", "measure_files", "write_replaygain"])
def test_exceptions_never_escape_and_produce_a_warning(failing):
    audio, metadata = FakeAudio(), FakeMetadata()
    error = RuntimeError("ffmpeg exploded")
    if failing == "measure_file":
        audio.file_loudness = error
    elif failing == "measure_files":
        audio.album_loudness = error
    else:
        metadata.error = error
    ok, _, _, messages = tag(["a.flac", "b.flac"], audio, metadata)
    assert not ok and messages[-1].startswith("Warning: ReplayGain")


def test_duplicate_paths_are_measured_and_tagged_once_in_order():
    _, audio, metadata, _ = tag(["a.flac", "b.flac", "a.flac"])
    assert audio.measured_files == [Path("a.flac"), Path("b.flac")]
    assert audio.measured_album_paths == [[Path("a.flac"), Path("b.flac")]]
    assert [call[0] for call in metadata.calls] == ["a.flac", "b.flac"]


def test_no_paths_is_a_noop():
    ok, audio, metadata, messages = tag([])
    assert ok is False and messages == [] and metadata.calls == [] and audio.measured_files == []
