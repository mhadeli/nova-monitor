"""Write database views to small files that the website reads."""

import json
import os
from pathlib import Path

from psycopg import sql

from pipelines.records import ROOT, SOURCES
from pipelines.runner import AREAS_FILE, connect


def publish(source: str) -> int:
    """Publish one source's layer. Each file carries its own age, so the site can call it stale.

    When sources share a layer, its age is that of the source that has waited longest."""
    config = SOURCES[source]
    sharing = {key: other for key, other in SOURCES.items() if other.layer == config.layer}
    with connect() as conn:
        features = conn.execute(
            sql.SQL(
                """
                select coalesce(jsonb_agg(jsonb_build_object(
                    'type', 'Feature',
                    'id', id,
                    'geometry', st_asgeojson(geom, 5)::jsonb,
                    'properties', to_jsonb(t) - 'geom'
                ) order by id), '[]') from marts.{} t
                """
            ).format(sql.Identifier(config.model))
        ).fetchone()[0]
        updated = dict(
            conn.execute(
                "select source, max(finished_at) from raw.runs "
                "where source = any(%s) and ok group by source",
                [list(sharing)],
            ).fetchall()
        )
    write(
        f"live/{config.layer}.geojson",
        {
            "type": "FeatureCollection",
            "sources": {
                key: other.model_dump(include={"name", "url", "license"})
                for key, other in sharing.items()
                if key in updated
            },
            "updated_at": min(updated.values()).isoformat(),
            "stale_after_minutes": config.stale_after_minutes,
            "features": features,
        },
    )
    write("areas.geojson", json.loads(AREAS_FILE.read_text()))
    return len(features)


def write(name: str, content: dict) -> None:
    path = ROOT / os.environ["PUBLISH_DIR"] / name
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = Path(f"{path}.partial")
    partial.write_text(json.dumps(content, separators=(",", ":")))
    partial.replace(path)  # atomic: a visitor never reads a half-written file
