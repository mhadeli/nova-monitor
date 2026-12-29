"""The real Dagster jobs, database and dbt models. Only the network call is replaced."""

import json
from datetime import UTC, datetime, timedelta

import pytest

from pipelines import runner
from pipelines.connectors import nws, usgs

NOW = datetime.now(UTC)


@pytest.fixture
def run_job(db, monkeypatch):
    from pipelines.definitions import defs

    def run(connector, raw):
        source = connector.__name__.split(".")[-1]
        monkeypatch.setattr(connector, "fetch", lambda client: raw)
        # the saved samples are smaller than a real response
        monkeypatch.setattr(runner.SOURCES[source], "min_rows", 0)
        return defs.resolve_job_def(f"update_{source}").execute_in_process(raise_on_error=False)

    return run


@pytest.fixture
def alerts(sample):
    """The saved alerts, moved to today: one flood in the region, one elsewhere, and one with
    no shape that is given a Northern Virginia county."""
    raw = sample("nws")
    for feature in raw["features"]:
        feature["properties"]["sent"] = NOW.isoformat()
        feature["properties"]["ends"] = (NOW + timedelta(hours=6)).isoformat()
        if feature["geometry"] is None:
            feature["properties"]["geocode"]["SAME"] = ["051013", "051001"]
    return raw


@pytest.fixture
def levels(sample):
    """The saved readings, moved to today, except the gauge that went quiet in July."""
    raw = sample("usgs")
    for feature in raw["readings"]:
        if feature["properties"]["time"] > "2026-12":
            feature["properties"]["time"] = NOW.isoformat()
    return raw


def published(tmp_path, layer):
    return json.loads((tmp_path / f"live/{layer}.geojson").read_text())


def test_alerts_are_published_for_the_region_only(run_job, alerts, tmp_path):
    assert run_job(nws, alerts).success
    layer = published(tmp_path, "weather")
    assert len(layer["features"]) == 2
    assert datetime.fromisoformat(layer["updated_at"]) > NOW
    by_county = next(
        f for f in layer["features"] if f["properties"]["area_names"] == ["Arlington County"]
    )
    assert "Polygon" in by_county["geometry"]["type"], "an alert with no shape uses its county's"


def test_an_alert_ends_when_the_source_drops_it(run_job, alerts, tmp_path, db):
    run_job(nws, alerts)
    assert run_job(nws, {"features": []}).success, "no alerts at all is a normal day"
    assert published(tmp_path, "weather")["features"] == []
    kept = db.execute("select count(*) from raw.events where ended_at is not null").fetchone()
    assert kept == (2,), "ended alerts stay in history"
    run_job(nws, alerts)
    assert len(published(tmp_path, "weather")["features"]) == 2, "an alert can come back"


def test_an_expired_alert_is_not_shown(run_job, alerts, tmp_path):
    for feature in alerts["features"]:
        feature["properties"]["ends"] = (NOW - timedelta(minutes=1)).isoformat()
    assert run_job(nws, alerts).success
    assert published(tmp_path, "weather")["features"] == []


def test_streams_drop_quiet_and_distant_gauges(run_job, levels, tmp_path):
    assert run_job(usgs, levels).success
    names = {f["properties"]["name"] for f in published(tmp_path, "streams")["features"]}
    assert len(names) == 3
    assert any(name.startswith("Potomac River near Wash") for name in names), (
        "Potomac gauges are outside Virginia's boundary but belong on the map"
    )


def test_running_twice_does_not_duplicate(run_job, levels, db):
    run_job(usgs, levels)
    before = db.execute("select count(*) from raw.readings").fetchone()
    run_job(usgs, levels)
    assert db.execute("select count(*) from raw.readings").fetchone() == before


def test_a_failed_data_test_keeps_the_last_good_file(run_job, levels, tmp_path):
    run_job(usgs, levels)
    good = published(tmp_path, "streams")
    for feature in levels["readings"]:
        feature["properties"]["unit_of_measure"] = "m"
    assert not run_job(usgs, levels).success
    assert published(tmp_path, "streams") == good


def test_a_failed_fetch_is_logged_and_changes_nothing(run_job, levels, db, monkeypatch):
    run_job(usgs, levels)
    monkeypatch.setattr(runner.SOURCES["usgs"], "min_rows", 20)
    monkeypatch.setattr(usgs, "fetch", lambda client: {"readings": [], "gauges": []})
    with pytest.raises(ValueError, match="expected at least 20"):
        runner.run("usgs")
    ok, error = db.execute("select ok, error from raw.runs order by id desc limit 1").fetchone()
    assert not ok and "got 0 records" in error
    assert db.execute("select count(*) from raw.readings").fetchone()[0] > 0
