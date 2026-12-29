"""Loudoun County Sheriff: crimes from the daily incident reports, counted by town and day.

Each report is a PDF with a story per incident, often with names. Only the counts leave this module.
"""

import io
import json
import re
import time
from collections import Counter
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from pypdf import PdfReader

from pipelines.records import Metric
from pipelines.runner import ZIPS_FILE

URL = "https://www.loudoun.gov/Archive.aspx"
PAUSE = 10  # seconds between requests, as the county's robots.txt asks
# Ten weekday reports always reach back past ten days.
REPORTS = 10
DAYS = 10

# The first words of an offense, under the same headings as Fairfax's codes.
# shortcut: an offense that is not here is not counted, add it when the Sheriff uses a new name.
# Driving, drunkenness, trespassing and court order offenses are left out, as for Fairfax.
CATEGORIES = {
    "Theft": ["Grand Larceny", "Larceny", "Mail Theft", "Petit Larceny", "Shoplifting"],
    "Vehicle theft": ["Stolen Vehicle", "Unauthorized Use of a Vehicle"],
    "Burglary": ["Burglary"],
    "Robbery": ["Robbery"],
    "Assault and threats": [
        "Aggravated Assault",
        "Assault",
        "Bomb Threat",
        "Harassment",
        "Malicious Wounding",
        "Stalking",
        "Strangulation",
        "Threatening",
    ],
    "Vandalism": ["Destruction of Property", "Vandalism", "Vehicle Tampering"],
    "Fraud and forgery": [
        "Bank Impersonation Scam",
        "Credit Card Fraud",
        "Embezzlement",
        "Forgery",
        "Fraud",
        "Identity Theft",
        "Investment/Cryptocurrency Scam",
        "Law Enforcement Scam",
        "Online Purchase Scam",
        "Tech Support Scam",
    ],
    "Drugs": ["Drug", "Marijuana", "Possession With Intent"],
    "Weapons": ["Brandishing", "Reckless Handling", "Shooting", "Unlawful Discharge", "Weapon"],
    "Other": ["Abduction", "Abuse or Neglect", "Arson", "Extortion", "Homicide", "Sexual"],
}
CATEGORY = {words: category for category, starts in CATEGORIES.items() for words in starts}
# A town can have several ZIP codes. Its reports are filed under one of them, and the dbt model
# spreads them over the whole town.
TOWNS = {
    feature["properties"]["NAME"][6:]: feature["properties"]["GEOID"]
    for feature in json.loads(ZIPS_FILE.read_text())["features"]
    if feature["properties"]["NAME"][6:]
}
# "12/19/2026 1:42 a.m. 100 block Example St., Sterling Assault: Complainant reported..."
DATE_OR_OFFENSE = re.compile(rf"(\d\d/\d\d/\d{{4}})|\b({'|'.join(TOWNS)})\s+({'|'.join(CATEGORY)})")


def fetch(client: httpx.Client) -> list[str]:
    reports = client.get(URL, params={"AMID": 43}).raise_for_status().text
    newest_first = list(dict.fromkeys(re.findall(r"ADID=(\d+)", reports)))
    texts = []
    for report in newest_first[:REPORTS]:
        time.sleep(PAUSE)
        pdf = client.get(URL, params={"ADID": report}).raise_for_status().content
        texts.append(" ".join(page.extract_text() for page in PdfReader(io.BytesIO(pdf)).pages))
    return texts


def parse(raw: list[str]) -> list[Metric]:
    today = datetime.now(ZoneInfo("America/New_York")).date()
    counts = Counter()
    for text in raw:
        day = None
        for date, town, offense in DATE_OR_OFFENSE.findall(" ".join(text.split())):
            if date:
                day = datetime.strptime(date, "%m/%d/%Y").date()  # noqa: DTZ007
            elif day and day <= today:  # they are typed by hand
                counts[CATEGORY[offense], TOWNS[town], day] += 1
    # Older days are incomplete: these reports only hold what was reported late.
    oldest = max(day for _, _, day in counts) - timedelta(days=DAYS)
    return [
        Metric(metric=category, zip=zip_code, period=day, value=count)
        for (category, zip_code, day), count in counts.items()
        if day > oldest
    ]
