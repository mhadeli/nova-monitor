"""Loudoun County: data center projects that still have buildings to come."""

import re
from datetime import UTC, datetime

import httpx

from pipelines.records import Event

URL = "https://logis.loudoun.gov/gis/rest/services/COL/DataCenters/MapServer/1/query"
FIELDS = (
    "OBJECTID,DCP_PARENT_PROJECT_NAME,DCP_PARENT_PLAN_STATUS,DCP_PROPOSED_BUILDING_COUNT,"
    "DCP_EXISTING_BUILDING_COUNT,DCP_AS_OF_DATE"
)


def fetch(client: httpx.Client) -> dict:
    params = {
        "where": "DCP_PROPOSED_BUILDING_COUNT > 0",
        "outFields": FIELDS,
        "outSR": 4326,
        "geometryPrecision": 5,
        "f": "geojson",
    }
    return client.get(URL, params=params).raise_for_status().json()


def parse(raw: dict) -> list[Event]:
    return [
        Event(
            # the county's own project number repeats when a project has two sites
            id=f"loudoun_data_centers:{p['OBJECTID']}",
            source_url="https://www.loudoun.gov/datacenters",
            category="development",
            title=tidy_name(p["DCP_PARENT_PROJECT_NAME"] or "DATA CENTER"),
            severity="unknown",
            geometry=feature["geometry"],
            area_ids=["51107"],
            observed_at=datetime.fromtimestamp(p["DCP_AS_OF_DATE"] / 1000, UTC),
            expires_at=None,
            raw={
                "kind": "Data center",
                "status": p["DCP_PARENT_PLAN_STATUS"].capitalize(),
                "planned": p["DCP_PROPOSED_BUILDING_COUNT"],
                "built": p["DCP_EXISTING_BUILDING_COUNT"] or 0,
            },
        )
        for feature in raw["features"]
        if (p := feature["properties"]) and feature["geometry"]
    ]


def tidy_name(name: str) -> str:
    """TECH PARK AT DULLES -> Tech Park at Dulles. Short words stay, as in JK or LLC."""
    name = re.sub(r"[A-Z']{4,}|\b(LOT|RUN|ST|WAY)\b", lambda word: word[0].capitalize(), name)
    return re.sub(r"\b(AND|AT|OF|THE)\b", lambda word: word[0].lower(), name)
