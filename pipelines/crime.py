"""What the police connectors share. They all return counts by category, ZIP code and day."""

import json
from zoneinfo import ZoneInfo

from pipelines.records import Metric
from pipelines.runner import ZIPS_FILE

VIRGINIA_TIME = ZoneInfo("America/New_York")


def by_offense(categories: dict[str, list[str]]) -> dict[str, str]:
    """{"Theft": ["Larceny", "Shoplifting"]} -> {"Larceny": "Theft", "Shoplifting": "Theft"}"""
    return {offense: category for category, offenses in categories.items() for offense in offenses}


def zip_codes() -> list[dict]:
    """The region's ZIP codes, as GeoJSON features."""
    return json.loads(ZIPS_FILE.read_text())["features"]


def metrics(counts: dict[tuple, int]) -> list[Metric]:
    return [
        Metric(metric=category, zip=zip_code, period=day, value=count)
        for (category, zip_code, day), count in counts.items()
    ]
