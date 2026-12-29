import pytest
from pydantic import ValidationError

from pipelines.connectors import fairfax_police, nws, schools, usgs, zillow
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


def test_schools_match_results_and_links_by_name(sample):
    places = {p.name: p for p in schools.parse(sample("schools"))}
    langley = places["Langley High"]
    assert str(langley.source_url).endswith("/schools/langley-high")
    assert langley.details["reading"] == 97 and langley.details["reading_target"] == 83
    assert langley.details["grades"] == "9 to 12"
    assert "reading" not in places["Early Childhood Center"].details
    assert "N Virginia Reg Spec Ed Pgm" not in places, "programs without results are left out"


def test_schools_fail_when_names_stop_matching(sample):
    raw = sample("schools")
    for feature in raw["locations"]:
        feature["properties"]["LEA_NAME"] = "Renamed"
    with pytest.raises(ValueError, match="0 of 2 school results"):
        schools.parse(raw)
