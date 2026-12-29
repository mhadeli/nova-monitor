"""Zillow Research: typical home value and rent by ZIP code, for the last 13 months."""

import csv

import httpx

from pipelines.records import Metric

URL = "https://files.zillowstatic.com/research/public_csvs"
FILES = {
    "home_value": f"{URL}/zhvi/Zip_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv",
    "rent": f"{URL}/zori/Zip_zori_uc_sfrcondomfr_sm_month.csv",
}
MONTHS = 13


def fetch(client: httpx.Client) -> dict[str, list[dict]]:
    raw = {}
    for metric, url in FILES.items():
        # the files cover the whole country (over 100 MB), so read them line by line
        with client.stream("GET", url) as response:
            response.raise_for_status()
            rows = csv.DictReader(response.iter_lines())
            raw[metric] = [row for row in rows if row["State"] == "VA"]
    return raw


def parse(raw: dict[str, list[dict]]) -> list[Metric]:
    return [
        Metric(metric=metric, zip=row["RegionName"], period=month, value=row[month])
        for metric, rows in raw.items()
        for row in rows
        for month in sorted(column for column in row if column[:2] == "20")[-MONTHS:]
        if row[month]
    ]
