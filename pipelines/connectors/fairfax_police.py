"""Fairfax County Police: crime reports from the last week, counted by ZIP code and day.

The file lists each report with its block and time. Only the counts leave this module.
"""

import csv
import re
from collections import Counter

import httpx

from pipelines.records import Metric

URL = "https://www.fairfaxcounty.gov/apps/pfsu/api/file/crimereportsfromsp"

# FBI offense codes, by their first characters. Codes that start with 90 (warrants, trespassing)
# and rows without a code (welfare checks, lost property) are not counted as crimes.
CATEGORIES = {
    "23": "Theft",
    "240": "Vehicle theft",
    "220": "Burglary",
    "120": "Robbery",
    "13": "Assault and threats",
    "290": "Vandalism",
    "250": "Fraud and forgery",
    "26": "Fraud and forgery",
    "270": "Fraud and forgery",
    "35": "Drugs",
    "520": "Weapons",
}


def fetch(client: httpx.Client) -> str:
    response = client.get(URL, timeout=120)  # it can take a minute to build the file
    response.raise_for_status()
    return response.content.decode("utf-8-sig")


def parse(raw: str) -> list[Metric]:
    # Columns: count, code, offense, date, time, address (sometimes in two parts), city, state, ZIP.
    # The meaning of the count is not documented, so each row counts once.
    rows = [row for row in csv.reader(raw.splitlines()) if row]
    oldest = min(row[3] for row in rows)
    counts = Counter(
        (category(code[1]), row[-1], row[3])
        for row in rows
        # the oldest day is already partly gone from this rolling file
        if row[3] > oldest
        and (code := re.search(r"\((\d\d\w)\)$", row[2]))
        and not code[1].startswith("90")
    )
    return [
        Metric(metric=name, zip=zip_code, period=day, value=count)
        for (name, zip_code, day), count in counts.items()
    ]


def category(code: str) -> str:
    return CATEGORIES.get(code) or CATEGORIES.get(code[:2]) or "Other"
