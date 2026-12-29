"""Print the sources that are due for an update. The hourly job on GitHub runs these."""

from datetime import UTC, datetime, timedelta

from pipelines.records import SOURCES
from pipelines.runner import connect

EARLY = timedelta(minutes=30)  # runs never start exactly on time


def due(now: datetime) -> list[str]:
    with connect() as conn:
        updated = dict(
            conn.execute(
                "select source, max(finished_at) from raw.runs where ok group by source"
            ).fetchall()
        )
    return [
        source
        for source, config in SOURCES.items()
        if source not in updated
        or now - updated[source] > timedelta(hours=config.every_hours) - EARLY
    ]


if __name__ == "__main__":
    print(*due(datetime.now(UTC)))
