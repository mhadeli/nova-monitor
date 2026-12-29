"""GDELT: an open index of news. Headlines and links from local newsrooms, never article text."""

import re
from datetime import UTC, datetime

import httpx

from pipelines.records import Event

URL = "https://api.gdeltproject.org/api/v2/doc/doc"
# Names that mean Northern Virginia wherever they appear. The query has a length limit.
PLACES = [
    "northern virginia",
    "fairfax county",
    "arlington county",
    "prince william county",
    "alexandria virginia",
    "loudoun",
    "manassas",
    "reston",
    "tysons",
    "dulles",
]
# The index holds thousands of sites, many of them copies or spam, so only these are shown.
# Left out because their terms forbid showing their headlines without permission: arlnow.com,
# ffxnow.com, alxnow.com, potomaclocal.com, loudounnow.com. insidenova.com turns away automated
# requests. Add one here once it agrees.
OUTLETS = {
    "axios.com": "Axios",
    "cardinalnews.org": "Cardinal News",
    "connectionnewspapers.com": "Connection Newspapers",
    "dcmilitary.com": "DC Military",
    "dcnewsnow.com": "DC News Now",
    "fauquier.com": "Fauquier Times",
    "fcnp.com": "Falls Church News-Press",
    "fox5dc.com": "FOX 5 DC",
    "georgetowner.com": "The Georgetowner",
    "nbcwashington.com": "NBC4 Washington",
    "northernvirginiamag.com": "Northern Virginia Magazine",
    "nvdaily.com": "Northern Virginia Daily",
    "patch.com": "Patch",
    "princewilliamtimes.com": "Prince William Times",
    "richmondbizsense.com": "Richmond BizSense",
    "technical.ly": "Technical.ly",
    "thezebra.org": "The Zebra",
    "virginiabusiness.com": "Virginia Business",
    "virginiamercury.com": "Virginia Mercury",
    "washingtonian.com": "Washingtonian",
    "washingtonpost.com": "The Washington Post",
    "wfmd.com": "WFMD",
    "wjla.com": "7News",
    "wtop.com": "WTOP News",
    "wusa9.com": "WUSA9",
}
REGION = ["51013", "51059", "51107", "51153", "51510", "51600", "51610", "51683", "51685"]


def fetch(client: httpx.Client) -> dict:
    places = " OR ".join(f'"{place}"' if " " in place else place for place in PLACES)
    response = client.get(
        URL,
        params={
            "query": f"({places}) sourcelang:english",
            "mode": "artlist",
            "format": "json",
            "maxrecords": 250,
            "timespan": "7d",
            "sort": "datedesc",
        },
    )
    if not response.raise_for_status().text.startswith(
        "{"
    ):  # it reports its rate limit as plain text
        raise ValueError(response.text[:200])
    return response.json()


def parse(raw: dict) -> list[Event]:
    return [
        Event(
            id=f"gdelt:{article['url']}",
            source_url=article["url"],
            category="news",
            title=tidy_title(article["title"]),
            severity="unknown",
            geometry=None,
            area_ids=REGION,
            observed_at=datetime.strptime(article["seendate"], "%Y%m%dT%H%M%SZ").replace(
                tzinfo=UTC
            ),
            expires_at=None,
            raw={"outlet": OUTLETS[article["domain"]]},
        )
        for article in raw.get("articles", [])
        if article["domain"] in OUTLETS
    ]


def tidy_title(title: str) -> str:
    """Up 1 . 5 % , says county – WTOP News -> Up 1.5%, says county"""
    title = re.sub(r"\s+[–|]\s+[A-Z0-9][^–|]{1,39}$", "", title)  # the site's own name
    title = re.sub(r"(\d) ([.,]) (\d)", r"\1\2\3", title)
    title = re.sub(r"(\w) - ([a-z0-9])", r"\1-\2", title)
    title = re.sub(r"\s+([,.:;!?%)])", r"\1", title)
    title = re.sub(r"([($#])\s+", r"\1", title)
    return re.sub(r"\s+", " ", title).strip()
