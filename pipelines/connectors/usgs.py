"""U.S. Geological Survey: latest stream levels (gage height) and the gauges that report them."""

import os
import re

import httpx

from pipelines.records import Place, Reading

URL = "https://api.waterdata.usgs.gov/ogcapi/v0/collections"
BBOX = "-77.97,38.50,-77.03,39.33"
GAGE_HEIGHT = "00065"
LIMIT = 1000


def fetch(client: httpx.Client) -> dict:
    headers = {"X-Api-Key": key} if (key := os.environ.get("USGS_API_KEY")) else {}

    def items(collection: str, **params) -> list[dict]:
        response = client.get(
            f"{URL}/{collection}/items",
            params={"f": "json", "limit": LIMIT, **params},
            headers=headers,
        )
        response.raise_for_status()
        features = response.json()["features"]
        if len(features) == LIMIT:
            raise ValueError(f"{collection} hit the {LIMIT} row limit, so results are cut off")
        return features

    readings = items("latest-continuous", bbox=BBOX, parameter_code=GAGE_HEIGHT)
    ids = sorted({f["properties"]["monitoring_location_id"] for f in readings})
    gauges = items("monitoring-locations", id=",".join(ids), properties="monitoring_location_name")
    return {"readings": readings, "gauges": gauges}


def parse(raw: dict) -> list[Place | Reading]:
    places = [
        Place(
            id=f"usgs:{gauge['id']}",
            source_url=f"https://waterdata.usgs.gov/monitoring-location/{gauge['id']}/",
            kind="stream_gauge",
            name=tidy_name(gauge["properties"]["monitoring_location_name"]),
            lon=gauge["geometry"]["coordinates"][0],
            lat=gauge["geometry"]["coordinates"][1],
        )
        for gauge in raw["gauges"]
    ]
    known = {place.id for place in places}
    readings = [
        Reading(
            place_id=place_id,
            metric="gage_height",
            observed_at=p["time"],
            value=p["value"],
            unit=p["unit_of_measure"],
        )
        for feature in raw["readings"]
        if (p := feature["properties"])["value"] is not None
        and (place_id := f"usgs:{p['monitoring_location_id']}") in known
    ]
    return [*places, *readings]


def tidy_name(name: str) -> str:
    """DEAD RUN NR MCLEAN,VA -> Dead Run near McLean, VA"""
    name = re.sub(r"[A-Za-z']+", lambda word: word[0].capitalize(), name)
    name = re.sub(r"\bNr\b", "near", name)
    name = re.sub(r"\b(Near|At|Above|Below|And|Of)\b", lambda word: word[0].lower(), name)
    name = re.sub(r"\bMc([a-z])", lambda word: f"Mc{word[1].upper()}", name)
    return re.sub(r",\s*(Va|Md|Dc|Wv)\b", lambda word: f", {word[1].upper()}", name)
