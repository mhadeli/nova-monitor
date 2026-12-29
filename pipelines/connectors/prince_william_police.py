"""Prince William County Police: crime reports from the last two weeks, counted by ZIP code and day.

The county's public crime map gives a point for each report. Only the counts leave this module.
"""

from collections import Counter
from datetime import datetime
from itertools import pairwise

import httpx

from pipelines import crime
from pipelines.records import Metric

URL = (
    "https://services2.arcgis.com/0Q7l03Ls62VG0fy4/arcgis/rest/services"
    "/Public_Crime_Reports/FeatureServer/0/query"
)
# FBI offense names under the same headings as Fairfax's codes. Any other name counts as "Other".
CATEGORY = crime.by_offense(
    {
        "Theft": [
            "ALL OTHER LARCENY",
            "POCKET-PICKING",
            "PURSE-SNATCHING",
            "SHOPLIFTING",
            "THEFT FROM BUILDING",
            "THEFT FROM COIN-OPERATED MACHINE OR DEVICE",
            "THEFT FROM MOTOR VEHICLE",
            "THEFT OF MOTOR VEHICLE PARTS OR ACCESSORIES",
        ],
        "Vehicle theft": ["MOTOR VEHICLE THEFT"],
        "Burglary": ["BURGLARY"],
        "Robbery": ["ROBBERY"],
        "Assault and threats": ["AGGRAVATED ASSAULT", "INTIMIDATION", "SIMPLE ASSAULT"],
        "Vandalism": ["DESTRUCTION/DAMAGE/VANDALISM OF PROPERTY"],
        "Fraud and forgery": [
            "COUNTERFEITING/FORGERY",
            "CREDIT CARD/ATM FRAUD",
            "EMBEZZLEMENT",
            "FALSE PRETENSES/SWINDLE/CONFIDENCE GAME",
            "HACKING/COMPUTER INVASION",
            "IDENTITY THEFT",
            "IMPERSONATION",
            "WELFARE FRAUD",
            "WIRE FRAUD",
        ],
        "Drugs": ["DRUG EQUIPMENT VIOLATION", "DRUG/NARCOTIC VIOLATION"],
        "Weapons": ["WEAPON LAW VIOLATION"],
    }
)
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
    result = response.raise_for_status().json()
    if "features" not in result or result.get("exceededTransferLimit"):
        raise ValueError(f"no reports, or not all of them: {result.get('error')}")
    return result


def parse(raw: dict) -> list[Metric]:
    # The layer repeats most rows, so each offense in a case counts once.
    reports = {(r["attributes"]["CaseNo"], r["attributes"]["IBRCode"]): r for r in raw["features"]}
    counts = Counter()
    for (_, offense), report in reports.items():
        zip_code = zip_at(report["geometry"]["x"], report["geometry"]["y"])
        if zip_code and offense not in MINOR:
            seconds = report["attributes"]["OccurredOn"] / 1000
            day = datetime.fromtimestamp(seconds, crime.VIRGINIA_TIME).date()
            counts[CATEGORY.get(offense, "Other"), zip_code, day] += 1
    return crime.metrics(counts)


def zip_edges() -> dict[str, list]:
    edges = {}
    for feature in crime.zip_codes():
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
