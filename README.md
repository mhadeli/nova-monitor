# NoVA Monitor

A dashboard of Northern Virginia built from public data: a map with layers you can switch on and off, and a live panel for each source. Click anything, on the map or in a panel, for details and where it came from.

**Status:** in development, not deployed yet. The full plan is in [docs/plan.md](docs/plan.md).

> Not an emergency service. For official warnings see [weather.gov](https://www.weather.gov/lwx/). In an emergency call 911.

## Layers

| Layer | Source | Updates |
|---|---|---|
| Weather and flood alerts | National Weather Service | 5 min |
| Creek and river levels | U.S. Geological Survey | 15 min |
| School results | Virginia School Quality Profiles, NCES | Yearly, checked monthly |
| Crime reports | Fairfax County Police | Daily |
| Home values and rents | Zillow Research | Monthly, checked weekly |

## Run it

You need [Docker](https://docs.docker.com/get-docker/), [uv](https://docs.astral.sh/uv/) and Node 24 or later. No API keys.

```
cp .env.example .env
make setup       # install, start the database, load boundaries
make basemap     # download the background map, about 65 MB
make update      # fetch and publish every source once
make web         # http://localhost:5173
```

To keep the data updating, run `make pipeline` in a second terminal. Its screen is at http://localhost:3000.

`make check` runs everything CI runs.

## How it works

```mermaid
flowchart LR
    A[Public sources] --> B[Dagster: fetch and check]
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
5. In `web/src/lib/`, add the layer to `layers.ts` (its panel is built from there), its colors to `Map.svelte` and its pop-up to `Details.svelte`. Its legend goes in `web/src/routes/+page.svelte`.

## Limits

- Creek trends start when the pipeline first runs and cover up to 24 hours.
- Creek and river levels are provisional USGS data. They are feet above each gauge's own zero mark, so they can't be compared between gauges.
- Alerts issued by county are drawn as the whole county.
- Marine alerts for the Potomac are not included.
- School results compare reading and math with the state's own targets. They are not the state's overall school rating, which is published on a site that blocks automated downloads.
- Crime covers the county police only: Fairfax City, Falls Church, Herndon and Vienna have their own. Each row of the police file counts as one report, and warrants and service calls are left out. Reports are counted by ZIP code, and addresses are never stored.
- Home values and rents are Zillow's estimates.

## Data

Weather alerts: National Weather Service. Stream levels: U.S. Geological Survey. Boundaries: U.S. Census Bureau. School locations: NCES. All public domain. School results: Virginia Department of Education. Crime reports: Fairfax County Police. Home values and rents: [Zillow Research](https://www.zillow.com/research/data/), free for public use with attribution. Background map: [Protomaps](https://protomaps.com) © [OpenStreetMap](https://openstreetmap.org/copyright) contributors.
