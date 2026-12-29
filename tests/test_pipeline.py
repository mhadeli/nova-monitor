"""The real Dagster jobs, database and dbt models. Only the network call is replaced."""

import json
import re
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime

import pytest

from pipelines import runner
from pipelines.connectors import (
    county_news,
    fairfax_police,
    gdelt,
    loudoun_sheriff,
    nws,
    prince_william_police,
    usgs,
    zillow,
)
from pipelines.due import due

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


def test_streams_carry_their_recent_path(run_job, levels, tmp_path):
    run_job(usgs, levels)
    for reading in (f["properties"] for f in levels["readings"]):
        if reading["time"] == NOW.isoformat():
            reading.update(time=(NOW - timedelta(hours=2)).isoformat(), value="1.5")
    run_job(usgs, levels)
    for stream in published(tmp_path, "streams")["features"]:
        p = stream["properties"]
        assert p["trend"] == [1.5, p["value"]], "oldest first, ending at the latest level"
        assert datetime.fromisoformat(p["trend_from"]) == NOW - timedelta(hours=2)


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


def test_a_source_is_due_when_its_time_has_passed_or_it_failed(db):
    def ran(source, hours_ago, ok=True):
        db.execute(
            "insert into raw.runs (source, started_at, finished_at, ok) values (%s, %s, %s, %s)",
            [source, NOW, NOW - timedelta(hours=hours_ago), ok],
        )

    assert set(due(NOW)) == set(runner.SOURCES), "with no history, all of them"
    for source in runner.SOURCES:
        ran(source, 0)
    assert due(NOW) == []
    db.execute("truncate raw.runs")
    ran("nws", 0.9)
    ran("usgs", 0.2)
    ran("fairfax_police", 23.8)
    ran("loudoun_sheriff", 20)
    ran("prince_william_police", 30)
    ran("prince_william_police", 0.1, ok=False)
    for source in ("gdelt", "county_news", "zillow"):
        ran(source, 0)
    assert due(NOW) == ["nws", "fairfax_police", "prince_william_police"]


def test_crime_covers_the_last_7_full_days(run_job, sample, tmp_path, db):
    assert run_job(fairfax_police, sample("fairfax_police")).success
    [zip_code] = [f["properties"] for f in published(tmp_path, "crime")["features"]]
    assert (zip_code["first_day"], zip_code["last_day"]) == ("2026-12-21", "2026-12-27")
    assert zip_code["reports"] == 5, "today is not over, so it is not counted"
    assert zip_code["by_type"][0] == ["Theft", 2]

    # a report the police remove from their file goes away here too
    kept = [line for line in sample("fairfax_police").splitlines() if "13B" not in line]
    run_job(fairfax_police, "\n".join(kept))
    again = published(tmp_path, "crime")["features"][0]["properties"]
    assert again["reports"] == 4


def test_crime_departments_share_one_layer(run_job, sample, tmp_path, db):
    for connector in (fairfax_police, prince_william_police):
        assert run_job(connector, sample(connector.__name__.split(".")[-1])).success
    # Leesburg has two ZIP codes, and the Sheriff names only the town
    assert run_job(loudoun_sheriff, sample("loudoun_sheriff").split("=====")).success
    db.execute(
        "update raw.runs set finished_at = finished_at - interval '3 days' "
        "where source = 'fairfax_police'"
    )
    assert run_job(prince_william_police, sample("prince_william_police")).success

    layer = published(tmp_path, "crime")
    assert set(layer["sources"]) == {"fairfax_police", "prince_william_police", "loudoun_sheriff"}
    assert datetime.fromisoformat(layer["updated_at"]) < NOW - timedelta(days=2), (
        "one department falling behind makes the layer old"
    )
    names = {(f["properties"]["source"], f["properties"]["name"]) for f in layer["features"]}
    assert ("loudoun_sheriff", "Leesburg") in names
    assert ("prince_william_police", "22193 Woodbridge") in names
    assert ("fairfax_police", "22152 Springfield") in names


def test_home_values_show_the_change_over_a_year(run_job, sample, tmp_path):
    raw = sample("zillow")
    assert run_job(zillow, raw).success
    homes = {f["properties"]["id"]: f for f in published(tmp_path, "homes")["features"]}
    assert set(homes) == {"homes:22152", "homes:20105"}, "Richmond is not in the region"
    springfield = homes["homes:22152"]
    [row] = [r for r in raw["home_value"] if r["RegionName"] == "22152"]
    months = sorted(column for column in row if column.startswith("20"))
    now, before = float(row[months[-1]]), float(row[months[-13]])
    assert springfield["properties"]["home_value"] == round(now)
    assert springfield["properties"]["home_value_change"] == round(100 * (now / before - 1), 1)
    assert len(springfield["properties"]["trend"]) == 13
    assert springfield["properties"]["trend"][-1] == round(now)
    assert springfield["properties"]["rent_trend"][-1] == springfield["properties"]["rent"]
    assert "Polygon" in springfield["geometry"]["type"]


def test_news_is_recent_and_shown_once(run_job, sample, tmp_path):
    raw = sample("gdelt")
    story = next(a for a in raw["articles"] if a["domain"] in gdelt.OUTLETS)
    story["seendate"] = NOW.strftime("%Y%m%dT%H%M%SZ")
    copy = {**story, "url": "https://example.com/copy"}
    old = {
        **story,
        "url": "https://example.com/old",
        "title": "Old",
        "seendate": "20200101T000000Z",
    }
    assert run_job(gdelt, {"articles": [story, copy, old]}).success
    [feature] = published(tmp_path, "news")["features"]
    assert feature["properties"]["title"] == gdelt.tidy_title(story["title"])


@pytest.mark.parametrize(
    ("title", "place"),
    [
        ("Crash in Sterling, Loudoun County says", "Loudoun County"),  # the longest name wins
        ("New trail opens in reston", "Reston"),
        ("Fairfax police seek witnesses", "Fairfax County"),
        ("Fairfax City picks a new mayor", "Fairfax City"),
        ("Alexandria ferry returns", "Alexandria City"),
        ("Storm hits the region", None),
        ("Sterlings win again", None),  # not part of a longer word
    ],
)
def test_a_story_is_placed_by_its_title(run_job, sample, tmp_path, title, place):
    story = next(a for a in sample("gdelt")["articles"] if a["domain"] in gdelt.OUTLETS)
    story |= {"title": title, "seendate": NOW.strftime("%Y%m%dT%H%M%SZ")}
    assert run_job(gdelt, {"articles": [story]}).success
    [feature] = published(tmp_path, "news")["features"]
    assert feature["properties"]["place"] == place
    assert "Polygon" in feature["geometry"]["type"], "with no place, the whole region"


def test_county_news_is_published_with_its_link(run_job, sample, tmp_path):
    raw = sample("county_news")
    today = format_datetime(NOW)
    raw = {url: re.sub(r"(?<=<pubDate>)[^<]+", today, feed) for url, feed in raw.items()}
    assert run_job(county_news, raw).success
    updates = [f["properties"] for f in published(tmp_path, "official")["features"]]
    assert {u["outlet"] for u in updates} == {"Fairfax County Police", "Loudoun County"}
    assert all(u["source_url"].startswith("https://") for u in updates)
