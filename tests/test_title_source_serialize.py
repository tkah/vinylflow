"""The title-source donor/primary fixtures as the API serialises them: `parts` always, `splittable` per work."""
from backend import api
from tests.test_title_source import load


def test_donor_fixture_still_offers_its_movements_to_the_client():
    donor = api._serialize_release(load(9326206))
    assert len(donor["tracks"][0].get("parts", [])) == 23   # donorMovementOptions needs track.parts


def test_primary_fixture_still_exposes_the_slots_of_its_work():
    primary = api._serialize_release(load(16440030))
    assert [p["position"] for p in primary["tracks"][0].get("parts", [])] == ["A", "B1"]   # replaceableWorks slots


def test_every_umbrella_carries_a_splittable_flag_and_unsplittable_ones_keep_their_parts():
    donor = api._serialize_release(load(9326206))["tracks"][0]
    assert donor["splittable"] is False   # numeric movements 1.1..1.23: usable as a title source, never split
    primary = api._serialize_release(load(16440030))["tracks"][0]
    assert primary["splittable"] is False   # a bare "A" part
    tracks = api._serialize_release(load(16440030))["tracks"]
    assert all(("splittable" in track) == ("parts" in track) for track in tracks)   # the flag rides with parts only
