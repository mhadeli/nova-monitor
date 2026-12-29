"""Fetch one source and store it: the database work that all connectors share."""

import json
import os
from datetime import UTC, datetime
from importlib import import_module

import httpx
import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from pipelines.records import ROOT, SOURCES, Event, Metric, Place, Reading, Record

# Maryland and DC own the Potomac, so its gauges sit just outside Virginia's boundary.
NEAR_METERS = 1000
AREAS_FILE = ROOT / "data/areas.geojson"
ZIPS_FILE = ROOT / "data/zips.geojson"


def connect() -> psycopg.Connection:
    return psycopg.connect()  # reads the PG* environment variables


def setup() -> None:
    """Create the tables and load the boundaries. Safe to run again."""
    with connect() as conn:
        conn.execute((ROOT / "sql/schema.sql").read_text())
        for table, key, file in (("areas", "area_id", AREAS_FILE), ("zips", "zip", ZIPS_FILE)):
            conn.execute(
                sql.SQL(
                    """
                    insert into raw.{table} ({key}, name, geom)
                    select f->'properties'->>'GEOID', f->'properties'->>'NAME',
                           st_multi(st_makevalid(st_geomfromgeojson(f->'geometry')))
                    from jsonb_array_elements(%s->'features') f
                    on conflict ({key}) do update set name = excluded.name, geom = excluded.geom
                    """
                ).format(table=sql.Identifier(table), key=sql.Identifier(key)),
                [Jsonb(json.loads(file.read_text()))],
            )


def run(source: str) -> int:
    """Fetch, check and store one source. Any failure is logged and leaves stored data alone."""
    started_at = datetime.now(UTC)
    connector = import_module(f"pipelines.connectors.{source}")
    try:
        with httpx.Client(
            timeout=30,
            follow_redirects=True,
            headers={"User-Agent": os.environ["HTTP_USER_AGENT"]},
        ) as client:
            records = connector.parse(connector.fetch(client))
        if len(records) < (minimum := SOURCES[source].min_rows):
            raise ValueError(f"got {len(records)} records, expected at least {minimum}")
        with connect() as conn:
            store(conn, source, records, started_at)
            log_run(conn, source, started_at, row_count=len(records))
    except Exception as error:
        with connect() as conn:
            log_run(conn, source, started_at, error=repr(error))
        raise
    return len(records)


def log_run(conn, source, started_at, row_count=None, error=None) -> None:
    conn.execute(
        "insert into raw.runs (source, started_at, ok, row_count, error) values (%s,%s,%s,%s,%s)",
        [source, started_at, error is None, row_count, error],
    )


def last_updates(conn: psycopg.Connection) -> dict[str, datetime]:
    """When each source last succeeded."""
    query = "select source, max(finished_at) from raw.runs where ok group by source"
    return dict(conn.execute(query).fetchall())


def store(
    conn: psycopg.Connection, source: str, records: list[Record], fetched_at: datetime
) -> None:
    def rows(kind: type[Record]) -> list[dict]:
        return [
            {**r.model_dump(mode="json"), "source": source, "fetched_at": fetched_at}
            for r in records
            if isinstance(r, kind)
        ]

    with conn.cursor() as cur:
        if "events" in SOURCES[source].tables:  # even with no events: all of them may be over
            store_events(cur, source, rows(Event), fetched_at)
        store_places(cur, rows(Place))
        store_readings(cur, rows(Reading))
        store_metrics(cur, source, rows(Metric))


def store_events(cur: psycopg.Cursor, source: str, events: list[dict], now: datetime) -> None:
    cur.executemany(
        """
        insert into raw.events (id, source, source_url, category, title, severity, geom, area_ids,
                                observed_at, expires_at, fetched_at, raw)
        select %(id)s, %(source)s, %(source_url)s, %(category)s, %(title)s, %(severity)s,
               st_makevalid(st_geomfromgeojson(%(geometry)s::jsonb)), array_agg(area_id),
               %(observed_at)s, %(expires_at)s, %(fetched_at)s, %(raw)s
        from raw.areas where area_id = any(%(area_ids)s)
        having count(*) > 0
        on conflict (id) do update set
            title = excluded.title, severity = excluded.severity, geom = excluded.geom,
            area_ids = excluded.area_ids, expires_at = excluded.expires_at, ended_at = null,
            fetched_at = excluded.fetched_at, raw = excluded.raw
        """,
        [
            {**e, "raw": Jsonb(e["raw"]), "geometry": e["geometry"] and Jsonb(e["geometry"])}
            for e in events
        ],
    )
    # The source lists everything active, so an event it no longer lists is over.
    cur.execute(
        "update raw.events set ended_at = %s "
        "where source = %s and ended_at is null and id != all(%s)",
        [now, source, [e["id"] for e in events]],
    )


def store_places(cur: psycopg.Cursor, places: list[dict]) -> None:
    # Anything too far from Northern Virginia is dropped by the join to areas.
    cur.executemany(
        """
        insert into raw.places (id, source, source_url, kind, name, geom, area_id, fetched_at)
        select %(id)s, %(source)s, %(source_url)s, %(kind)s, %(name)s, p.geom, a.area_id,
               %(fetched_at)s
        from (select st_setsrid(st_point(%(lon)s, %(lat)s), 4326) as geom) p
        join raw.areas a on st_dwithin(a.geom::geography, p.geom::geography, %(near)s)
        order by st_distance(a.geom::geography, p.geom::geography)
        limit 1
        on conflict (id) do update set
            source_url = excluded.source_url, name = excluded.name, geom = excluded.geom,
            area_id = excluded.area_id, fetched_at = excluded.fetched_at
        """,
        [{**place, "near": NEAR_METERS} for place in places],
    )


def store_readings(cur: psycopg.Cursor, readings: list[dict]) -> None:
    cur.executemany(
        """
        insert into raw.readings (place_id, metric, observed_at, value, unit, fetched_at)
        select id, %(metric)s, %(observed_at)s, %(value)s, %(unit)s, %(fetched_at)s
        from raw.places where id = %(place_id)s
        on conflict (place_id, metric, observed_at) do update set
            value = excluded.value, unit = excluded.unit, fetched_at = excluded.fetched_at
        """,
        readings,
    )


def store_metrics(cur: psycopg.Cursor, source: str, metrics: list[dict]) -> None:
    # Replace everything the fetch covers, so a report the source has withdrawn goes away.
    if periods := [row["period"] for row in metrics]:
        cur.execute(
            "delete from raw.metrics where source = %s and period between %s and %s",
            [source, min(periods), max(periods)],
        )
    cur.executemany(
        """
        insert into raw.metrics (source, metric, zip, period, value, fetched_at)
        select %(source)s, %(metric)s, zip, %(period)s, %(value)s, %(fetched_at)s
        from raw.zips where zip = %(zip)s
        """,
        metrics,
    )


if __name__ == "__main__":
    setup()
