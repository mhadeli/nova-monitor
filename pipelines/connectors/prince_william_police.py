"""Prince William County Police: crime reports from the last two weeks, counted by ZIP code and day.

The county's public crime map gives a point for each report. Only the counts leave this module.
"""

import json
from collections import Counter
from datetime import datetime
from itertools import pairwise
from zoneinfo import ZoneInfo

import httpx

from pipelines.records import Metric
from pipelines.runner import ZIPS_FILE

URL = (
    "https://services2.arcgis.com/0Q7l03Ls62VG0fy4/arcgis/rest/services"
    "/Public_Crime_Reports/FeatureServer/0/query"
)
# FBI offense names under the same headings as Fairfax's codes. Any other name counts as "Other".
CATEGORIES = {
    "ALL OTHER LARCENY": "Theft",
    "POCKET-PICKING": "Theft",
    "PURSE-SNATCHING": "Theft",
    "SHOPLIFTING": "Theft",
    "THEFT FROM BUILDING": "Theft",
    "THEFT FROM COIN-OPERATED MACHINE OR DEVICE": "Theft",
    "THEFT FROM MOTOR VEHICLE": "Theft",
    "THEFT OF MOTOR VEHICLE PARTS OR ACCESSORIES": "Theft",
    "MOTOR VEHICLE THEFT": "Vehicle theft",
    "BURGLARY": "Burglary",
    "ROBBERY": "Robbery",
    "AGGRAVATED ASSAULT": "Assault and threats",
    "INTIMIDATION": "Assault and threats",
    "SIMPLE ASSAULT": "Assault and threats",
    "DESTRUCTION/DAMAGE/VANDALISM OF PROPERTY": "Vandalism",
    "COUNTERFEITING/FORGERY": "Fraud and forgery",
    "CREDIT CARD/ATM FRAUD": "Fraud and forgery",
    "EMBEZZLEMENT": "Fraud and forgery",
    "FALSE PRETENSES/SWINDLE/CONFIDENCE GAME": "Fraud and forgery",
    "HACKING/COMPUTER INVASION": "Fraud and forgery",
    "IDENTITY THEFT": "Fraud and forgery",
    "IMPERSONATION": "Fraud and forgery",
    "WELFARE FRAUD": "Fraud and forgery",
    "WIRE FRAUD": "Fraud and forgery",
    "DRUG EQUIPMENT VIOLATION": "Drugs",
    "DRUG/NARCOTIC VIOLATION": "Drugs",
    "WEAPON LAW VIOLATION": "Weapons",
}
# The offenses whose codes start with 90, which Fairfax's counts leave out too.
MINOR = {
    "ALL OTHER OFFENSES",
    "CURFEW/LOITERING/VAGRANCY VIOLATION",
    "DISORDERLY CONDUCT",
    "DRIVING UNDER THE INFLUENCE",
    "FAMILY OFFENSES, NONVIOLENT",
    "LIQUOR LAW VIOLATION",
    "TRESPASS OF REAL PROPERTY",
}


def fetch(client: httpx.Client) -> dict:
    response = client.get(
        URL,
        params={
            "where": "OccurredOn > CURRENT_TIMESTAMP - INTERVAL '14' DAY"
            " AND OccurredOn < CURRENT_TIMESTAMP"
            " AND (Disposition IS NULL OR Disposition <> 'Unfounded')",
            "outFields": "CaseNo,OccurredOn,IBRCode",  # not the address
            "outSR": 4326,
            "f": "json",
        },
    )
    response.raise_for_status()
    result = response.json()
    if "features" not in result or result.get("exceededTransferLimit"):
        raise ValueError(f"no reports, or not all of them: {result.get('error')}")
    return result


def parse(raw: dict) -> list[Metric]:
    # The layer repeats most rows, so each offense in a case counts once.
    reports = {(r["attributes"]["CaseNo"], r["attributes"]["IBRCode"]): r for r in raw["features"]}
    counts = Counter(
        (
            CATEGORIES.get(offense, "Other"),
            zip_at(report["geometry"]["x"], report["geometry"]["y"]),
            datetime.fromtimestamp(
                report["attributes"]["OccurredOn"] / 1000, ZoneInfo("America/New_York")
            ).date(),
        )
        for (_, offense), report in reports.items()
        if offense not in MINOR
    )
    return [
        Metric(metric=name, zip=zip_code, period=day, value=count)
        for (name, zip_code, day), count in counts.items()
        if zip_code
    ]


def zip_edges() -> dict[str, list]:
    edges = {}
    for feature in json.loads(ZIPS_FILE.read_text())["features"]:
        shape = feature["geometry"]["coordinates"]
        polygons = shape if feature["geometry"]["type"] == "MultiPolygon" else [shape]
        edges[feature["properties"]["GEOID"]] = [
            edge for polygon in polygons for ring in polygon for edge in pairwise(ring)
        ]
    return edges


ZIP_EDGES = zip_edges()


def zip_at(x: float, y: float) -> str | None:
    """The ZIP code around a point. A line drawn east from inside crosses its edges an odd number
    of times, holes included."""
    for zip_code, edges in ZIP_EDGES.items():
        crossings = sum(
            (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1
            for (x1, y1), (x2, y2) in edges
        )
        if crossings % 2:
            return zip_code
    return None
