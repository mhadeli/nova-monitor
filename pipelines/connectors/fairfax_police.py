"""Fairfax County Police: crime reports from the last week, counted by ZIP code and day.

The file lists each report with its block and time. Only the counts leave this module.
"""

import csv
import re
from collections import Counter

import httpx

from pipelines import crime
from pipelines.records import Metric

URL = "https://www.fairfaxcounty.gov/apps/pfsu/api/file/crimereportsfromsp"

# FBI offense codes, by their first characters. Codes that start with 90 (warrants, trespassing)
# and rows without a code (welfare checks, lost property) are not counted as crimes.
CATEGORY = crime.by_offense(
    {
        "Theft": ["23"],
        "Vehicle theft": ["240"],
        "Burglary": ["220"],
        "Robbery": ["120"],
        "Assault and threats": ["13"],
        "Vandalism": ["290"],
        "Fraud and forgery": ["250", "26", "270"],
        "Drugs": ["35"],
        "Weapons": ["520"],
    }
)


def fetch(client: httpx.Client) -> str:
    response = client.get(URL, timeout=120)  # it can take a minute to build the file
    return response.raise_for_status().content.decode("utf-8-sig")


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
    return crime.metrics(counts)


def category(code: str) -> str:
    return CATEGORY.get(code) or CATEGORY.get(code[:2]) or "Other"
