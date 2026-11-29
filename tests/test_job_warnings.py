"""A single export's ``Warning:`` progress messages (album gain skipped, ReplayGain tags
incomplete, album description unavailable) are replaced by the next step within moments, so the
run keeps them: recorded synchronously in the worker thread, returned in the job JSON and sent
with the progress / complete / error broadcasts together with the run id and file name."""

import asyncio
from datetime import datetime
from types import SimpleNamespace

from fastapi.testclient import TestClient

from backend import api
from backend.sessions import ProgressEvent, SessionStore
from backend.sessions.events import ProcessingRun

client = TestClient(api.app)
REPLAY = "Warning: ReplayGain album tags skipped (album loudness could not be measured)"


def run_job(tmp_path, monkeypatch, messages, fail=False):
    """Run process_file_background with a stub pipeline emitting ``messages``; return (session, broadcasts)."""
    store = SessionStore()
    monkeypatch.setattr(api, "session_store", store)
    source = tmp_path / "recording.wav"
    source.write_bytes(b"fake audio; the pipeline is stubbed")
    session = store.create("job", source, source.name, 120, source.stat().st_size)
    session.link_release(SimpleNamespace(id=7))
    session.set_boundaries([SimpleNamespace(number=1, start=0.0, end=60.0)])
    broadcasts = []

    async def capture(message):
        broadcasts.append(message)

    monkeypatch.setattr(api, "broadcast_message", capture)

    def stub_pipeline(session_, spec, release_id, audio, metadata, on_progress):
        session_.mark_processing(ProcessingRun(started_at=datetime.now()))
        for index, message in enumerate(messages):
            on_progress(ProgressEvent(phase="measuring_loudness", fraction=0.3 + index / 100, message=message))
            # The worker thread is back from on_progress but the event loop has not run emit():
            # the run itself must already hold the warning.
            if message.startswith("Warning:"):
                assert message in api._serialize_job(session_)["warnings"]
        if fail:
            on_progress(ProgressEvent(phase="error", fraction=0.9, message="Processing failed: boom", error="boom"))
            session_.mark_failed("boom")
            raise RuntimeError("boom")
        session_.mark_complete(tmp_path, ["A1.flac"])
        # A status poll in this gap must already see the warnings with "complete".
        job = api._serialize_job(session_)
        assert job["status"] == "complete"
        assert job["warnings"] == [m for m in dict.fromkeys(messages) if m.startswith("Warning:")]
        on_progress(ProgressEvent(phase="complete", fraction=1.0, message="Complete!"))

    monkeypatch.setattr(api.pipeline, "run", stub_pipeline)
    request = api.ProcessRequest(file_id="job", release_id=7, track_mapping=[])

    async def drive():
        await api.process_file_background(request)
        await asyncio.sleep(0.2)  # let the events scheduled from the worker thread run

    asyncio.run(drive())
    return session, broadcasts


def test_warnings_are_kept_once_on_the_job_and_sent_with_completion(tmp_path, monkeypatch):
    session, broadcasts = run_job(tmp_path, monkeypatch, ["Measuring...", REPLAY, REPLAY, "Processing track 1/1..."])
    assert api._serialize_job(session)["warnings"] == [REPLAY]
    assert [m for m in broadcasts if m["type"] == "complete"][0]["warnings"] == [REPLAY]
    assert client.get("/api/process/job").json()["warnings"] == [REPLAY]


def test_a_job_without_warnings_has_an_empty_list(tmp_path, monkeypatch):
    session, broadcasts = run_job(tmp_path, monkeypatch, ["Processing track 1/1..."])
    assert api._serialize_job(session)["warnings"] == []
    assert [m for m in broadcasts if m["type"] == "complete"][0]["warnings"] == []


def test_a_failed_job_sends_its_warnings_with_the_error_broadcast(tmp_path, monkeypatch):
    session, broadcasts = run_job(tmp_path, monkeypatch, [REPLAY], fail=True)
    assert [m for m in broadcasts if m["type"] == "error"][0]["warnings"] == [REPLAY]
    assert api._serialize_job(session)["warnings"] == [REPLAY]


def test_broadcasts_and_job_carry_run_id_and_filename(tmp_path, monkeypatch):
    session, broadcasts = run_job(tmp_path, monkeypatch, ["Warning: x", "Processing..."])
    job = api._serialize_job(session)
    assert job["run_id"] and job["filename"] == "recording.wav"
    assert broadcasts
    for message in broadcasts:
        assert message["run_id"] == job["run_id"] and message["filename"] == "recording.wav", message


def test_each_run_has_its_own_id(tmp_path, monkeypatch):
    first, _ = run_job(tmp_path, monkeypatch, ["Warning: x"])
    second, _ = run_job(tmp_path, monkeypatch, ["Warning: x"])
    assert api._serialize_job(first)["run_id"] != api._serialize_job(second)["run_id"]


def test_a_rerun_failing_before_it_starts_does_not_resend_the_previous_runs_warnings(tmp_path, monkeypatch):
    """Until the pipeline calls mark_processing, ``session.last_run`` is the PREVIOUS export's record.
    A re-export failing that early must not broadcast the first run's run_id and warnings as its own."""
    session, _ = run_job(tmp_path, monkeypatch, [REPLAY])
    first_run_id = api._serialize_job(session)["run_id"]
    broadcasts = []

    async def capture(message):
        broadcasts.append(message)

    monkeypatch.setattr(api, "broadcast_message", capture)

    def failing_before_start(session_, spec, release_id, audio, metadata, on_progress):
        on_progress(ProgressEvent(phase="fetching_release", fraction=0.2, message="Fetching release..."))
        on_progress(ProgressEvent(phase="error", fraction=0.2, message="Failed to fetch Discogs release", error="x"))
        raise RuntimeError("Discogs unreachable")

    monkeypatch.setattr(api.pipeline, "run", failing_before_start)

    async def drive():
        await api.process_file_background(api.ProcessRequest(file_id="job", release_id=7, track_mapping=[]))
        await asyncio.sleep(0.2)

    asyncio.run(drive())
    assert broadcasts, "the failed re-run is broadcast"
    for message in broadcasts:
        assert message["run_id"] != first_run_id and message["warnings"] == [], message
    assert session.last_run.run_id == first_run_id and session.last_run.warnings == [REPLAY]
