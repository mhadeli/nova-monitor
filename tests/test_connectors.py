from datetime import UTC, datetime
from itertools import pairwise

import httpx
import pytest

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


def test_county_news_reads_every_feed(sample):
    news = county_news.parse(sample("county_news"))
    assert {n.raw["outlet"] for n in news} == {
        "Fairfax County Police",
        "Loudoun County",
        "City of Falls Church",
    }
    assert all(n.title and n.observed_at.tzinfo for n in news)


def test_realtor_skips_empty_numbers(sample):
    raw = sample("realtor")
    assert {str(m.period) for m in realtor.parse(raw)} == {"2026-11-01"}
    assert len(realtor.parse(raw)) == 9
    raw[0]["median_days_on_market"] = ""
    assert len(realtor.parse(raw)) == 8


def test_census_takes_the_newest_year_that_is_out():
    def answer(request):
        year = int(request.url.path.split("/")[4])
        asked.append(year)
        if year > this_year - 3:
            return httpx.Response(401)  # announced, but not out yet
        header = "GEO_ID|B01003_E001|B01003_M001"
        rows = "0500000US51059|1147837|-555555555\n860Z200US22003|57755|2242\n860Z200US90210|9|9"
        return httpx.Response(200, text=f"{header}\n{rows}")

    asked = []
    this_year = datetime.now(UTC).year
    raw = census_population.fetch(httpx.Client(transport=httpx.MockTransport(answer)))
    assert asked == [this_year - 1, this_year - 2, this_year - 3]
    assert raw["year"] == this_year - 3
    assert [row["GEO_ID"][-5:] for row in raw["rows"]] == ["22003"], "only ZIP codes around here"


def test_census_skips_codes_for_no_number(sample):
    raw = sample("census_population")
    assert {str(m.period) for m in census_population.parse(raw)} == {"2024-12-31"}
    everything = len(census_population.parse(raw))
    raw["rows"][0]["B01003_M001"] = "-555555555"
    assert len(census_population.parse(raw)) == everything - 1


def test_zoning_leaves_out_withdrawn_cases_and_applicants(sample):
    raw = sample("fairfax_zoning")
    cases = fairfax_zoning.parse(raw)
    assert [(c.raw["kind"], c.raw["status"]) for c in cases] == [
        ("Rezoning", "In review"),
        ("Special exception", "At the Planning Commission"),
    ]
    assert "APPLICANT" not in fairfax_zoning.FIELDS


def test_data_centers_count_buildings(sample):
    projects = loudoun_data_centers.parse(sample("loudoun_data_centers"))
    assert len(projects) == 2
    assert all(p.raw["planned"] > 0 and p.raw["built"] >= 0 for p in projects)


@pytest.mark.parametrize(
    ("raw", "tidy"),
    [
        ("TECH PARK AT DULLES", "Tech Park at Dulles"),
        ("YONDR-TARRING", "Yondr-Tarring"),
        ("ST. JOHN'S LOT 2", "St. John's Lot 2"),
        ("CIT GUILFORD DRIVE LLC", "CIT Guilford Drive LLC"),
    ],
)
def test_data_center_names_are_readable(raw, tidy):
    assert loudoun_data_centers.tidy_name(raw) == tidy
