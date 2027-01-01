"""Announcements that local police and governments publish as RSS feeds."""

import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

import httpx

from pipelines.records import Event

FEEDS = {
    "https://fcpdnews.org/feed/": ("Fairfax County Police", "51059"),
    "https://www.loudoun.gov/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml": (
        "Loudoun County",
        "51107",
    ),
    "https://www.fallschurchva.gov/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml": (
        "City of Falls Church",
        "51610",
    ),
}


def fetch(client: httpx.Client) -> dict[str, str]:
    return {url: client.get(url).raise_for_status().text for url in FEEDS}


def parse(raw: dict[str, str]) -> list[Event]:
    return [
        Event(
            id=f"county_news:{item.findtext('link')}",
            source_url=item.findtext("link"),
            category="news",
            title=item.findtext("title").strip(),
            severity="unknown",
            geometry=None,
            area_ids=[area_id],
            observed_at=parsedate_to_datetime(item.findtext("pubDate")),
            expires_at=None,
            raw={"outlet": outlet},
        )
        for url, (outlet, area_id) in FEEDS.items()
        # current versions of expat, the parser behind this, refuse entity bombs
        for item in ET.fromstring(raw[url]).iter("item")  # noqa: S314
    ]
