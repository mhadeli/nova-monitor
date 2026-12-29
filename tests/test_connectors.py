from itertools import pairwise

import pytest
from pydantic import ValidationError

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
from pipelines.records import Place, Reading


def test_nws_keeps_county_codes_and_missing_shapes(sample):
    alerts = nws.parse(sample("nws"))
    assert len(alerts) == 3
    assert any(set(a.area_ids) & {"51107", "51153", "51683"} for a in alerts)
    assert any(a.geometry is None for a in alerts)
    assert all(a.source_url and a.observed_at for a in alerts)


def test_nws_skips_cancelled_alerts(sample):
    raw = sample("nws")
    raw["features"][0]["properties"]["messageType"] = "Cancel"
    assert len(nws.parse(raw)) == 2


def test_nws_rejects_an_unknown_severity(sample):
    raw = sample("nws")
    raw["features"][0]["properties"]["severity"] = "Purple"
    with pytest.raises(ValidationError):
        nws.parse(raw)


def test_usgs_pairs_gauges_with_readings(sample):
    records = usgs.parse(sample("usgs"))
    places = {r.id: r for r in records if isinstance(r, Place)}
    readings = [r for r in records if isinstance(r, Reading)]
    assert len(places) == len(readings) == 5
    assert all(r.place_id in places and r.unit == "ft" for r in readings)


def test_usgs_skips_empty_readings_and_unknown_gauges(sample):
    raw = sample("usgs")
    raw["readings"][0]["properties"]["value"] = None
    raw["gauges"].pop()
    assert sum(isinstance(r, Reading) for r in usgs.parse(raw)) == 3


@pytest.mark.parametrize(
    ("raw", "tidy"),
    [
        ("DEAD RUN NR MCLEAN,VA", "Dead Run near McLean, VA"),
        ("POTOMAC RIVER AT HARPERS FERRY, WV", "Potomac River at Harpers Ferry, WV"),
        ("S F LITTLE RUN ABOVE MOUTH", "S F Little Run above Mouth"),
    ],
)
def test_gauge_names_are_readable(raw, tidy):
    assert usgs.tidy_name(raw) == tidy


def test_crime_counts_crimes_only_and_keeps_no_address(sample):
    raw = sample("fairfax_police")
    metrics = fairfax_police.parse(raw)
    found = sorted((str(m.period), m.metric, m.value) for m in metrics)
    assert found == [
        ("2026-12-21", "Theft", 1),
        ("2026-12-22", "Theft", 1),
        ("2026-12-22", "Vehicle theft", 1),
        ("2026-12-23", "Assault and threats", 1),
        ("2026-12-24", "Vandalism", 1),
        ("2026-12-28", "Theft", 1),
    ], "no warrants, no missing people, and not the oldest, partial day"
    assert "EXAMPLE" in raw and not any("EXAMPLE" in m.model_dump_json() for m in metrics)


def test_crime_reads_addresses_split_in_two(sample):
    line = (
        "1,LARC-23-3,LARCENY - SHOPLIFTING (23C),2026-12-25,1200,100 EXAMPLE ST,705,MCLN,VA,22102"
    )
    metrics = fairfax_police.parse(sample("fairfax_police") + line)
    assert any(m.zip == "22102" for m in metrics)


def test_prince_william_counts_each_offense_in_a_case_once(sample):
    metrics = prince_william_police.parse(sample("prince_william_police"))
    assert sorted((str(m.period), m.zip, m.metric, m.value) for m in metrics) == [
        ("2026-12-26", "22193", "Assault and threats", 1),
        ("2026-12-26", "22193", "Theft", 1),
        ("2026-12-27", "20155", "Other", 1),
    ], "repeated rows count once, minor offenses and places outside the region not at all"


def test_a_point_in_the_hole_of_a_zip_code_is_not_in_it():
    square = [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)]
    hole = [(1, 1), (3, 1), (3, 3), (1, 3), (1, 1)]
    edges = [edge for ring in (square, hole) for edge in pairwise(ring)]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(prince_william_police, "ZIP_EDGES", {"00000": edges})
        assert prince_william_police.zip_at(0.5, 2) == "00000"
        assert prince_william_police.zip_at(2, 2) is None


def test_loudoun_reads_both_layouts_and_keeps_no_names(sample):
    raw = sample("loudoun_sheriff").split("=====")
    metrics = loudoun_sheriff.parse(raw)
    towns = {zip_code: town for town, zip_code in loudoun_sheriff.TOWNS.items()}
    assert sorted((str(m.period), towns[m.zip], m.metric, m.value) for m in metrics) == [
        ("2026-12-18", "Paeonian Springs", "Vandalism", 1),
        ("2026-12-19", "Leesburg", "Assault and threats", 1),
        ("2026-12-20", "Sterling", "Theft", 2),
    ], "no drunkenness, no late report from October, and no date that hasn't come yet"
    assert not any("Example" in m.model_dump_json() for m in metrics)


def test_zillow_keeps_13_months_and_skips_gaps(sample):
    raw = sample("zillow")
    latest = max(column for column in raw["rent"][0] if column.startswith("20"))
    raw["rent"][0][latest] = ""
    metrics = zillow.parse(raw)
    assert len({m.period for m in metrics if m.metric == "home_value"}) == 13
    skipped = raw["rent"][0]["RegionName"]
    assert not any(
        m.metric == "rent" and m.zip == skipped and str(m.period) == latest for m in metrics
    )


def test_news_keeps_known_local_outlets_only(sample):
    raw = sample("gdelt")
    news = gdelt.parse(raw)
    assert {n.raw["outlet"] for n in news} <= set(gdelt.OUTLETS.values())
    assert 0 < len(news) < len(raw["articles"])


@pytest.mark.parametrize(
    ("raw", "tidy"),
    [
        ("Up 1 . 5 % , says county – WTOP News", "Up 1.5%, says county"),
        ("Permits hit 2 , 080 in 400 - page study", "Permits hit 2,080 in 400-page study"),
        ("Storm rips down trees in DC area – NBC4 Washington", "Storm rips down trees in DC area"),
        ("Sec . Smith  visits ( again )", "Sec. Smith visits (again)"),
        ("Work to start Tuesday – here what to know", "Work to start Tuesday – here what to know"),
    ],
)
def test_headlines_are_readable(raw, tidy):
    assert gdelt.tidy_title(raw) == tidy


def test_county_news_reads_both_feeds(sample):
    news = county_news.parse(sample("county_news"))
    assert {n.raw["outlet"] for n in news} == {"Fairfax County Police", "Loudoun County"}
    assert all(n.title and n.observed_at.tzinfo for n in news)
