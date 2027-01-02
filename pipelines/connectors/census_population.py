"""Census Bureau: residents by ZIP code, from the American Community Survey's 5-year estimates."""

import csv
from datetime import UTC, datetime

import httpx

from pipelines.records import Metric

URL = (
    "https://www2.census.gov/programs-surveys/acs/summary_file/{year}"
    "/table-based-SF/data/5YRData/acsdt5y{year}-b01003.dat"
)
COLUMNS = {"population": "B01003_E001", "margin": "B01003_M001"}
ZIPS = ("860Z200US201", "860Z200US22")  # Northern Virginia. The file covers the whole country.


def fetch(client: httpx.Client) -> dict:
    # a year's file comes out one to two years later, and until then the answer is an error code
    this_year = datetime.now(UTC).year
    for year in range(this_year - 1, this_year - 4, -1):
        with client.stream("GET", URL.format(year=year)) as response:
            if response.status_code in (401, 403, 404):
                continue
            response.raise_for_status()
            rows = csv.DictReader(response.iter_lines(), delimiter="|")
            return {"year": year, "rows": [r for r in rows if r["GEO_ID"].startswith(ZIPS)]}
    raise ValueError(f"no file for any of the 3 years before {this_year}")


def parse(raw: dict) -> list[Metric]:
    return [
        Metric(metric=metric, zip=row["GEO_ID"][-5:], period=f"{raw['year']}-12-31", value=value)
        for row in raw["rows"]
        for metric, column in COLUMNS.items()
        if (value := float(row[column])) >= 0  # below zero is a code for "no number"
    ]
