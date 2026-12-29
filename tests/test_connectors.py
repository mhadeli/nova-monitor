import pytest
from pydantic import ValidationError

from pipelines.connectors import nws, usgs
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
