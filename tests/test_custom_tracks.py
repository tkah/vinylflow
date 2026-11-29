"""Custom (user-added) tracks and renamed Discogs titles: request validation, the per-job release
copy, numbering/totals, the pipeline hand-off and album jobs. Offline; Discogs is faked."""
import copy
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend import api
from backend.sessions import OutputSpec, SessionStore, pipeline
from metadata_handler import DiscogsRelease, DiscogsTrack, MetadataHandler, with_custom_tracks
from tests.test_pipeline import FakeAudio, FakeBoundary, FakeMetadata, FakeRelease
from tests.test_tagging import FakeFlacAudio
from tests.test_unfold_index import FakeTrack, WORK, symphony

SEQ = "sequential_disc_per_lp"
HANDLER = MetadataHandler(discogs_token="", user_agent="")


def album():
    """A/B sides with a gap at B5, a credited track and an index track on side C."""
    release = DiscogsRelease(SimpleNamespace(
        id=7, title="Album", year=1999, artists=[SimpleNamespace(
            name="The Band", data={"name": "The Band"}, join="", anv="")],
        labels=[], formats=[], images=[], genres=[], credits=[], data={}, tracklist=[]))
    release.tracks = [DiscogsTrack(p, t, d, artist="Solo") for p, t, d in [
        ("A1", "One", "3:00"), ("A2", "Two", "4:00"), ("B1", "Three", "2:30"),
        ("B4", "Four", "5:00"), ("B6", "Six", "1:00")]]
    return release


def tag(release, position, job, split=()):
    return HANDLER._build_tag_set(FakeTrack(position), release, None, SEQ, job, split_works=list(split))


def test_rename_keeps_duration_credits_and_artist_and_leaves_the_cache_alone():
    release = album()
    release.tracks[1].credits = ["credit"]
    before = copy.deepcopy(vars(release.tracks[1]))
    job = with_custom_tracks(release, [("A2", "Deux")])
    renamed = job.tracks[1]
    assert (renamed.title, renamed.duration_str, renamed.duration_seconds) == ("Deux", "4:00", 240)
    assert renamed.credits == ["credit"] and renamed.artist == "Solo" and renamed.position == "A2"
    assert release.tracks[1].title == "Two" and vars(release.tracks[1]) == before
    assert job is not release and job.tracks is not release.tracks and job.title == "Album"


def test_new_track_is_inserted_in_order_for_the_release_artist():
    release = album()
    job = with_custom_tracks(release, [("B5", "Hidden"), ("C1", "Bonus"), ("A3", "Extra")])
    assert [t.position for t in job.tracks] == ["A1", "A2", "A3", "B1", "B4", "B5", "B6", "C1"]
    new = {t.position: t for t in job.tracks}["B5"]
    assert (new.title, new.artist, new.duration_str, new.parts) == ("Hidden", "The Band", "", [])
    assert [t.position for t in release.tracks] == ["A1", "A2", "B1", "B4", "B6"]  # cache untouched


def test_numbering_and_totals_include_the_new_track():
    release = album()
    job = with_custom_tracks(release, [("B5", "Hidden")])
    exported = ["B4", "B5", "B6"]
    assert [tag(job, p, exported).track_number for p in exported] == ["4", "5", "6"]
    assert tag(job, "B5", exported).title == "Hidden"
    assert tag(job, "B5", exported).track_total == "6"
    assert tag(release, "B6", ["B6"]).track_number == "5"  # without it B6 was track 5 of 5
    filename = HANDLER.create_track_filename(FakeTrack("B5"), job, "flac", exported)
    assert "B5" in filename and "Hidden" in filename


def test_rename_of_an_index_part_and_the_flac_tag():
    release = symphony()
    job = with_custom_tracks(release, [("B1", "Scherzo, renamed")], split_works=["A1"])   # a part: the work is split
    parts = job.tracks[0].parts
    assert [p["title"] for p in parts][2] == "Scherzo, renamed" and parts[0]["title"].startswith("I.")
    assert release.tracks[0].parts[2]["title"] == "III. Scherzo"
    exported = ["A1", "A2", "B1", "B2"]
    assert tag(job, "B1", exported, split=["A1"]).title == f"{WORK}: Scherzo, renamed"
    out = FakeFlacAudio()
    HANDLER._apply_vorbis(out, tag(with_custom_tracks(album(), [("B5", "Hidden")]), "B5", ["B5"]))
    assert out.values["TITLE"] == "Hidden"


# ---- the request ----

def process_body(**extra):
    return {"file_id": "nope", "release_id": 1, "track_mapping": [{"detected": 1, "discogs": "A1"}], **extra}


@pytest.fixture
def client():
    return TestClient(api.app)


@pytest.mark.parametrize("bad", [
    {"position": "5", "title": "x"}, {"position": "a1", "title": "x"}, {"position": "A1", "title": "   "},
    {"position": "A1", "title": "x" * 201}, {"position": "A1"}, {"position": "A1 ", "title": "x"}])
def test_bad_custom_track_is_422(client, bad):
    assert client.post("/api/process", json=process_body(custom_tracks=[bad])).status_code == 422


def test_too_many_is_422_and_duplicate_positions_are_400(client):
    many = [{"position": f"A{i}", "title": "t"} for i in range(1, 101)]
    assert client.post("/api/process", json=process_body(custom_tracks=many)).status_code == 422
    twice = [{"position": "B5", "title": "a"}, {"position": "B5", "title": "b"}]
    # The recording lookup comes first over HTTP, so check the shared validator directly.
    with pytest.raises(api.HTTPException) as refused:
        api._validate_process_options(api.ProcessRequest(**process_body(custom_tracks=twice)))
    assert refused.value.status_code == 400


def test_valid_custom_tracks_pass_validation_and_titles_are_trimmed(client):
    body = process_body(custom_tracks=[{"position": "B5", "title": "  Hidden  "}, {"position": "B6.1", "title": "Sub"}])
    # Validation passes; the unknown recording is what is refused.
    assert client.post("/api/process", json=body).status_code == 404
    request = api.ProcessRequest(**body)
    spec = api._output_spec(request)
    assert spec.custom_tracks == (("B5", "Hidden"), ("B6.1", "Sub"))
    assert api._output_spec(api.ProcessRequest(**process_body())).custom_tracks == ()


# ---- pipeline and album jobs ----

def test_pipeline_tags_with_a_per_job_copy(tmp_path):
    release = album()
    release.cover_url = None
    names = {}

    class Metadata(FakeMetadata):
        def create_album_folder_name(self, rel):
            return "Album"

        def tag_file(self, file_path, track, rel, cover_data, output_format, track_numbering="vinyl", job_positions=None,
                     prefix_part_titles=True):
            names[track.vinyl_number] = HANDLER._build_tag_set(track, rel, None, SEQ, job_positions).title

    store = SessionStore()
    source = tmp_path / "s.wav"
    source.write_bytes(b"x")
    session = store.create(session_id="s", source_audio=source, source_filename="s.wav", source_duration=120.0, source_size=1)
    session.set_boundaries([FakeBoundary(1, 0, 60), FakeBoundary(2, 60, 120)])
    session.set_mappings({1: "B5", 2: "A2"})
    spec = OutputSpec(output_format="flac", output_dir=tmp_path / "out", replaygain=False, track_numbering=SEQ,
                      custom_tracks=(("B5", "Hidden"), ("A2", "Deux")))
    pipeline.run(session, spec, 7, FakeAudio(), Metadata(release=release), lambda event: None)
    assert names == {"B5": "Hidden", "A2": "Deux"}
    assert [t.title for t in release.tracks] == ["One", "Two", "Three", "Four", "Six"]  # cached object untouched


def test_album_job_carries_custom_tracks_to_every_member(tmp_path, monkeypatch):
    store = SessionStore()
    monkeypatch.setattr(api, "session_store", store)
    monkeypatch.setattr(api, "album_jobs", {}, raising=False)
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    for index in range(2):
        path = tmp_path / f"{index}.wav"
        path.write_bytes(b"x")
        store.create(str(index), path, path.name, 60, 1)
    async def idle(job):
        job.status = "processing"
    monkeypatch.setattr(api, "_run_album_job", idle, raising=False)
    files = [{"file_id": str(i), "release_id": 99, "output_format": "flac", "album_gain": False, "replaygain": True,
              "track_boundaries": [{"number": 1, "start": 0, "end": 60, "duration": 60}],
              "track_mapping": [{"detected": 1, "discogs": ["A1", "B5"][i]}],
              "custom_tracks": [{"position": "B5", "title": "Hidden"}] if i == 1 else []} for i in range(2)]
    client = TestClient(api.app)
    assert client.post("/api/process-album", json={"job_id": str(uuid.uuid4()), "files": files}).status_code == 200
    (job,) = api.album_jobs.values()
    assert [m.spec.custom_tracks for m in job.members] == [(("B5", "Hidden"),)] * 2

    # Recordings of one release must agree on a title.
    for store_id in ("0", "1"):
        store.get(store_id).export_reserved = False
    files[0]["custom_tracks"] = [{"position": "B5", "title": "Other"}]
    answer = client.post("/api/process-album", json={"job_id": str(uuid.uuid4()), "files": files})
    assert answer.status_code == 400 and "B5" in answer.json()["detail"]


# ---- review round: positions, titles, compilations, split-aware renames ----
from pydantic import ValidationError  # noqa: E402


@pytest.mark.parametrize("position", ["A1", "B12", "A1a", "B4a", "B1.a", "B1-a", "B4.1", "B4-2", "AA1", "CD1"])
def test_every_lettered_position_shape_is_accepted_for_a_rename(position):
    request = api.ProcessRequest(**process_body(custom_tracks=[{"position": position, "title": "x"}]))
    assert api._output_spec(request).custom_tracks == ((position, "x"),)


@pytest.mark.parametrize("position", ["1", "a1", "A", "A1A", "A1.", "A1.1.1", "A1 ", "", "A1\n"])
def test_unsupported_position_shapes_are_refused(position):
    with pytest.raises(ValidationError):
        api.ProcessRequest(**process_body(custom_tracks=[{"position": position, "title": "x"}]))


def test_the_request_pattern_is_the_part_pattern_so_a_part_rename_never_422s():
    from metadata_handler import PART_POSITION_PATTERN
    assert api.CUSTOM_TRACK_POSITION == PART_POSITION_PATTERN.pattern


@pytest.mark.parametrize("position", ["A1a", "B4a", "B1.a", "B4.1"])
def test_a_rename_at_a_lettered_position_reaches_the_tags(position):
    release = album()
    release.tracks.append(DiscogsTrack(position, "Old", "1:00"))
    job = with_custom_tracks(release, [(position, "New")])
    assert tag(job, position, [position]).title == "New"


@pytest.mark.parametrize("title", ["a\nb", "a\x00b", "a\tb", "a\x1fb", "a\x7fb"])
def test_control_characters_in_a_title_are_refused(title):
    with pytest.raises(ValidationError):
        api.ProcessRequest(**process_body(custom_tracks=[{"position": "A1", "title": title}]))


def test_custom_track_on_a_various_artists_release_gets_no_artist_tag():
    release = album()
    release.artist, release.various_artists = "Various", True
    job = with_custom_tracks(release, [("B5", "Hidden")])
    assert tag(job, "B5", ["B5"]).artist == ""
    flac = FakeFlacAudio()
    HANDLER._apply_vorbis(flac, tag(job, "B5", ["B5"]))
    assert "ARTIST" not in flac.values and flac.values["ALBUMARTIST"] == "Various Artists"
    id3 = SimpleNamespace(tags={})
    HANDLER._apply_id3(id3, tag(job, "B5", ["B5"]))
    assert "TPE1" not in id3.tags
    assert tag(job, "A1", ["A1"]).artist == "Solo"   # a Discogs track keeps its own artist


def test_rename_at_the_shared_position_hits_the_part_only_when_the_work_is_split():
    release = symphony()
    folded = with_custom_tracks(release, [("A1", "Whole work")])
    assert folded.tracks[0].title == "Whole work" and folded.tracks[0].parts[0]["title"].startswith("I.")
    split = with_custom_tracks(release, [("A1", "First movement")], split_works=["A1"])
    assert split.tracks[0].title == WORK and split.tracks[0].parts[0]["title"] == "First movement"
    assert tag(split, "A1", ["A1"], split=["A1"]).title == f"{WORK}: First movement"


def test_an_unsplittable_umbrella_is_renamed_as_a_whole_even_when_listed_as_split():
    release = symphony()
    release.tracks[0].parts[0]["position"] = "1"   # a numeric part position: the work cannot be split
    job = with_custom_tracks(release, [("A1", "Whole")], split_works=["A1"])
    assert job.tracks[0].title == "Whole"


def test_pipeline_hands_split_works_to_with_custom_tracks(tmp_path, monkeypatch):
    seen = {}
    real = pipeline.with_custom_tracks

    def recording(release, custom_tracks, split_works=()):
        seen["args"] = (list(custom_tracks), list(split_works))
        return real(release, custom_tracks, split_works)
    monkeypatch.setattr(pipeline, "with_custom_tracks", recording)

    class Metadata(FakeMetadata):
        def tag_file(self, *args, **kwargs):   # the real tagger takes split_works; the fake only needs to accept it
            pass
    release = symphony()
    release.cover_url = None
    store = SessionStore()
    source = tmp_path / "s.wav"
    source.write_bytes(b"x")
    session = store.create(session_id="s", source_audio=source, source_filename="s.wav", source_duration=120.0, source_size=1)
    session.set_boundaries([FakeBoundary(1, 0, 60)])
    session.set_mappings({1: "A1"})
    spec = OutputSpec(output_format="flac", output_dir=tmp_path / "out", split_works=("A1",), custom_tracks=(("A1", "First"),))
    pipeline.run(session, spec, 7, FakeAudio(), Metadata(release=release), lambda event: None)
    assert seen["args"] == ([("A1", "First")], ["A1"])


# ---- round 3: a hidden part is never renamed by a custom track the client could not have meant ----
from tests.test_unfold_index import index_track, plain_release, raw  # noqa: E402


def titles_by_position(release):
    return [(t.position, t.title) for t in release.tracks]


@pytest.mark.parametrize("parts", [[("A2a", "I"), ("A2a", "II")], [("A2a", "I"), ("2", "II")]])
def test_custom_track_at_a_part_position_of_an_unsplittable_work_is_a_new_track(parts):
    """The client never sees the parts of a work that cannot be split, so a custom position equal to
    one of them is a new track, not a hidden retitle."""
    release = plain_release([raw("A1", "One", "3:00"), index_track(parts), raw("B1", "Last", "3:00")])
    assert not release.tracks[1].splittable
    job = with_custom_tracks(release, [("A2a", "Mine")], [])
    assert [(t.position, t.title) for t in job.tracks if t.custom] == [("A2a", "Mine")]
    assert [p["title"] for p in job.tracks[1].parts] == [p[1] for p in parts], "the hidden part keeps its title"
    assert tag(job, "A2a", ["A2a"]).title == "Mine"


def test_custom_track_at_another_works_part_position_with_a_shared_position_is_a_new_track():
    release = plain_release([index_track([("A1a", "I"), ("A2", "II")]), raw("A2", "Other", "3:00"), raw("B1", "L", "3:00")])
    assert not release.tracks[0].splittable   # the work's part shares a position with a plain track
    job = with_custom_tracks(release, [("A1a", "Mine")], [])
    assert [t.title for t in job.tracks if t.custom] == ["Mine"]


def test_a_part_rename_still_works_for_a_split_splittable_work():
    release = plain_release([raw("A1", "One", "3:00"), index_track([("B1", "I"), ("B2", "II"), ("B3", "III")]), raw("B4", "E", "3:00")])
    job = with_custom_tracks(release, [("B2", "Deux")], ["B1"])
    assert [p["title"] for p in job.tracks[1].parts] == ["I", "Deux", "III"]
    assert not any(t.custom for t in job.tracks)
    # not split: the same position is no part of anything the user can see, so it is a new track
    folded = with_custom_tracks(release, [("B2", "Deux")], [])
    assert [(t.position, t.title) for t in folded.tracks if t.custom] == [("B2", "Deux")]


def test_a_custom_track_never_lands_inside_a_split_work_and_sorts_after_it():
    release = plain_release([raw("A1", "One", "3:00"), index_track([("B1", "I"), ("B2", "II"), ("B3", "III")]), raw("B4", "E", "3:00")])
    job = with_custom_tracks(release, [("B1a", "Mine"), ("B2.1", "Also")], ["B1"])
    assert [t.position for t in job.tracks] == ["A1", "B1", "B1a", "B2.1", "B4"]


def test_a_custom_position_equal_to_a_split_works_umbrella_position_is_that_first_part():
    """A request that bypasses the client's refusal cannot add a second track at the umbrella's position:
    the position means the first part of the split work (as in _find_discogs_track), so it renames it."""
    release = plain_release([raw("A1", "One", "3:00"), index_track([("B1", "I"), ("B2", "II")])])
    job = with_custom_tracks(release, [("B1", "Uno")], ["B1"])
    assert [p["title"] for p in job.tracks[1].parts] == ["Uno", "II"]
    assert not any(t.custom for t in job.tracks) and [t.position for t in job.tracks] == ["A1", "B1"]
    assert tag(job, "B1", ["B1"], split=["B1"]).title.endswith("Uno")
