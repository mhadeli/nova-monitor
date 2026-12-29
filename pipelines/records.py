"""What connectors return, and the source registry. Validation happens here, before the database."""

from datetime import date
from pathlib import Path
from typing import Literal

import yaml
from pydantic import AwareDatetime, BaseModel, ConfigDict, FiniteFloat, HttpUrl

ROOT = Path(__file__).parent.parent


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Event(Record):
    """Something happening now. A connector returns every event that is currently active."""

    id: str
    source_url: HttpUrl
    category: str
    title: str
    severity: Literal["extreme", "severe", "moderate", "minor", "unknown"]
    geometry: dict | None
    area_ids: list[str]
    observed_at: AwareDatetime
    expires_at: AwareDatetime | None
    raw: dict


class Place(Record):
    """Something that stays put, such as a stream gauge."""

    id: str
    source_url: HttpUrl
    kind: str
    name: str
    lon: FiniteFloat
    lat: FiniteFloat
    details: dict = {}


class Reading(Record):
    """One measurement at a place."""

    place_id: str
    metric: str
    observed_at: AwareDatetime
    value: FiniteFloat
    unit: str


class Metric(Record):
    """One number for a ZIP code and period. A fetch replaces the range of periods it returns."""

    metric: str
    zip: str
    period: date
    value: FiniteFloat


class Source(Record):
    name: str
    url: str
    license: str
    tables: list[str]
    model: str
    layer: str
    cron: str
    stale_after_minutes: int
    min_rows: int


SOURCES = {
    key: Source(**value)
    for key, value in yaml.safe_load((ROOT / "pipelines/sources.yaml").read_text()).items()
}
