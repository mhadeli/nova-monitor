"""Realtor.com: homes for sale by ZIP code, for the latest month."""

import csv

import httpx

from pipelines.records import Metric

URL = "https://econdata.s3-us-west-2.amazonaws.com/Reports/Core/RDC_Inventory_Core_Metrics_Zip.csv"
COLUMNS = {
    "for_sale": "active_listing_count",
    "asking_price": "median_listing_price",
    "days_on_market": "median_days_on_market",
}


def fetch(client: httpx.Client) -> list[dict]:
    # the file covers the whole country, so read it line by line
    with client.stream("GET", URL) as response:
        response.raise_for_status()
        rows = csv.DictReader(response.iter_lines())
        return [row for row in rows if (row["zip_name"] or "").endswith(", va")]


def parse(raw: list[dict]) -> list[Metric]:
    return [
        Metric(
            metric=metric,
            zip=row["postal_code"],
            period=f"{row['month_date_yyyymm'][:4]}-{row['month_date_yyyymm'][4:]}-01",
            value=row[column],
        )
        for row in raw
        for metric, column in COLUMNS.items()
        if row[column]
    ]
