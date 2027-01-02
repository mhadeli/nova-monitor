"""The real Dagster jobs, database and dbt models. Only the network call is replaced."""

import json
import re
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime

import pytest

from pipelines import runner
from pipelines.connectors import (
    census_population,
    county_news,
    fairfax_police,
    fairfax_zoning,
    gdelt,
    loudoun_data_centers,
    loudoun_sheriff,
    prince_william_police,
    realtor,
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


def published(tmp_path, layer):
    return json.loads((tmp_path / f"live/{layer}.geojson").read_text())


def test_running_twice_does_not_duplicate(run_job, sample, db):
    run_job(zillow, sample("zillow"))
    before = db.execute("select count(*) from raw.metrics").fetchone()
    assert before[0] > 0
    run_job(zillow, sample("zillow"))
    assert db.execute("select count(*) from raw.metrics").fetchone() == before


def test_a_failed_data_test_keeps_the_last_good_file(run_job, sample, tmp_path):
    raw = sample("zillow")
    assert run_job(zillow, raw).success
    good = published(tmp_path, "homes")
    for home in raw["home_value"]:
        home.update({column: "1" for column in home if column.startswith("20")})
    assert not run_job(zillow, raw).success
    assert published(tmp_path, "homes") == good


def test_a_failed_fetch_is_logged_and_changes_nothing(run_job, sample, db, monkeypatch):
    run_job(zillow, sample("zillow"))
    monkeypatch.setattr(runner.SOURCES["zillow"], "min_rows", 20)
    monkeypatch.setattr(zillow, "fetch", lambda client: {"home_value": [], "rent": []})
    with pytest.raises(ValueError, match="expected at least 20"):
        runner.run("zillow")
    ok, error = db.execute("select ok, error from raw.runs order by id desc limit 1").fetchone()
    assert not ok and "got 0 records" in error
    assert db.execute("select count(*) from raw.metrics").fetchone()[0] > 0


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
    ran("gdelt", 0.9)
    ran("county_news", 0.2)
    ran("fairfax_police", 23.8)
    ran("loudoun_sheriff", 20)
    ran("prince_william_police", 30)
    ran("prince_william_police", 0.1, ok=False)
    for source in runner.SOURCES.keys() - {"gdelt", "county_news"}:
        if not source.endswith(("police", "sheriff")):
            ran(source, 0)
    assert due(NOW) == ["fairfax_police", "prince_william_police", "gdelt"]


def test_crime_covers_the_last_7_full_days(run_job, sample, tmp_path, db):
    assert run_job(fairfax_police, sample("fairfax_police")).success
    areas = [f["properties"] for f in published(tmp_path, "crime")["features"]]
    [zip_code] = [area for area in areas if area["reports"]]
    assert "22060 Fort Belvoir" in {area["name"] for area in areas}, "no reports is a 0, not a gap"
    assert "22203 Arlington" not in {area["name"] for area in areas}, "only its edge is in Fairfax"
    assert (zip_code["first_day"], zip_code["last_day"]) == ("2026-12-21", "2026-12-27")
    assert zip_code["reports"] == 5, "today is not over, so it is not counted"
    assert zip_code["by_type"][0] == ["Theft", 2]

    # a report the police remove from their file goes away here too
    kept = [line for line in sample("fairfax_police").splitlines() if "13B" not in line]
    run_job(fairfax_police, "\n".join(kept))
    again = [f["properties"]["reports"] for f in published(tmp_path, "crime")["features"]]
    assert sum(again) == 4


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
    for feature in layer["features"]:
        assert "Polygon" in feature["geometry"]["type"], "the whole area"
        lon, lat = feature["properties"]["center"]
        assert -78 < lon < -77 and 38.5 < lat < 39.4, "a place for its number"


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


def test_homes_for_sale_join_the_home_values(run_job, sample, tmp_path):
    assert run_job(zillow, sample("zillow")).success
    homes = [f["properties"] for f in published(tmp_path, "homes")["features"]]
    assert all(home["for_sale"] is None for home in homes), "values don't wait for listings"
    assert run_job(realtor, sample("realtor")).success
    layer = published(tmp_path, "homes")
    assert set(layer["sources"]) == {"zillow", "realtor"}
    homes = {f["properties"]["id"]: f["properties"] for f in layer["features"]}
    [listed] = [row for row in sample("realtor") if row["postal_code"] == "22152"]
    assert homes["homes:22152"]["for_sale"] == int(listed["active_listing_count"])
    assert homes["homes:22152"]["listed_month"] == "2026-11-01"


def test_population_says_which_years_it_is_for(run_job, sample, tmp_path):
    assert run_job(census_population, sample("census_population")).success
    features = published(tmp_path, "population")["features"]
    areas = {f["properties"]["name"]: f["properties"] for f in features}
    assert set(areas) == {"22003 Annandale", "20117 Middleburg"}, "not Richmond"
    annandale = areas["22003 Annandale"]
    assert (annandale["population"], annandale["margin"]) == (57755, 2242)
    assert annandale["years"] == "2020–2024"


def test_development_drops_cases_the_county_no_longer_lists(run_job, sample, tmp_path):
    cases = sample("fairfax_zoning")
    assert run_job(fairfax_zoning, cases).success
    assert run_job(loudoun_data_centers, sample("loudoun_data_centers")).success
    features = published(tmp_path, "development")["features"]
    assert len(features) == 4
    assert all(f["geometry"]["type"] == "Point" and f["properties"]["place"] for f in features)
    assert run_job(fairfax_zoning, {"features": cases["features"][:1]}).success
    assert len(published(tmp_path, "development")["features"]) == 3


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
    assert {u["outlet"] for u in updates} == {
        "Fairfax County Police",
        "Loudoun County",
        "City of Falls Church",
    }
    assert all(u["source_url"].startswith("https://") for u in updates)
