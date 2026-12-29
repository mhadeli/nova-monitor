# NoVA Monitor

A live map of Northern Virginia, built from public data. Every item links to its source and shows how old it is.

**Status:** in development, not deployed yet. Two layers work: weather alerts and stream levels. The full plan is in [docs/plan.md](docs/plan.md).

> Not an emergency service. For official warnings see [weather.gov](https://www.weather.gov/lwx/). In an emergency call 911.

## Run it

You need [Docker](https://docs.docker.com/get-docker/), [uv](https://docs.astral.sh/uv/) and Node 24 or later. No API keys.

```
cp .env.example .env
make setup       # install, start the database, load county boundaries
make basemap     # download the background map, about 65 MB
make update      # fetch and publish every source once
make web         # http://localhost:5173
```

To keep the data updating, run `make pipeline` in a second terminal. Its screen is at http://localhost:3000.

`make check` runs everything CI runs.

## How it works

```mermaid
flowchart LR
    A[Weather service, USGS] --> B[Dagster: fetch and check]
    B --> C[(PostgreSQL + PostGIS)]
    C --> D[dbt: views and data tests]
    D --> E[Publish small files]
    E --> F[Static site and map]
```

The site only reads files and never talks to the database. If a fetch or a data test fails, nothing is published, so the last good file stays up and the site shows its age.

| Folder | Holds |
|---|---|
| `pipelines/` | Dagster jobs, one connector per source, the publisher |
| `sql/`, `dbt/` | Tables, then the views and data tests on top |
| `web/` | The SvelteKit site |
| `tests/` | Pipeline tests, run on saved real responses |

## Add a source

1. Add `pipelines/connectors/<name>.py` with `fetch(client)` and `parse(raw)`.
2. Add an entry to `pipelines/sources.yaml`. The job and schedule are created from it.
3. Add a dbt model with tests in `dbt/models/`.
4. Save a small real response in `tests/fixtures/` and test `parse` on it.
5. Show the layer in `web/src/lib/Map.svelte` and `web/src/routes/+page.svelte`.

## Limits

- Stream levels are provisional USGS data. They are feet above each gauge's own zero mark, so they can't be compared between gauges.
- Alerts issued by county are drawn as the whole county.
- Marine alerts for the Potomac are not included.

## Data

Weather alerts: National Weather Service. Stream levels: U.S. Geological Survey. Boundaries: U.S. Census Bureau. All public domain. Background map: [Protomaps](https://protomaps.com) © [OpenStreetMap](https://openstreetmap.org/copyright) contributors.
