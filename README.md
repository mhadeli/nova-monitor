# NoVA Monitor

A dashboard of Northern Virginia built from public data: a map with layers you can switch on and off, and a live panel for each source. Click anything, on the map or in a panel, for details and where it came from.

**Status:** in development, not deployed yet. The full plan is in [docs/plan.md](docs/plan.md).

> Not an emergency service. For official warnings see [weather.gov](https://www.weather.gov/lwx/). In an emergency call 911.

## Layers

| Layer | Source | Updates |
|---|---|---|
| Local news headlines | Local outlets, found through the [GDELT Project](https://www.gdeltproject.org/) | Hourly |
| Police and county news | Fairfax County Police, Loudoun County | Hourly |
| Weather and flood alerts | National Weather Service | Hourly |
| Rain radar | National Weather Service, loaded live by the visitor's browser | 5 min |
| Creek and river levels | U.S. Geological Survey | Hourly |
| Crime reports | Fairfax County Police, Prince William County Police, Loudoun County Sheriff | Daily |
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

To keep the data updating on your machine, run `make pipeline` in a second terminal. It updates more often than the live site. Its screen is at http://localhost:3000.

After you pull new code, run `make setup` again and restart `make pipeline`.

`make check` runs everything CI runs.

## Deploy

GitHub fetches the data on a schedule ([update.yml](.github/workflows/update.yml)) and uploads it to a Cloudflare R2 bucket. Cloudflare builds the site when `main` changes, and [worker.js](web/worker.js) serves the files from the bucket. The bucket also keeps the database between runs, which is never served.

1. **Test the sources.** In GitHub, open Actions, then "Update data", then "Run workflow". Without the settings below it only fetches and checks.
2. **Create the bucket.** In Cloudflare R2, create a bucket named `nova-monitor`, and an API token with "Object Read & Write" for that bucket only.
3. **Connect GitHub to it.** Under Settings, then "Secrets and variables", then Actions, add:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
   | Secret | `R2_ACCESS_KEY_ID` | from the token |
   | Secret | `R2_SECRET_ACCESS_KEY` | from the token |
   | Variable | `R2_BUCKET` | `nova-monitor` (this also turns the schedule on) |

4. **Fill it.** Run "Update data" again with "Also refresh the background map" ticked. Repeat that every few months.
5. **Publish the site.** In Cloudflare Workers, import this repository with the name `nova-monitor`, root directory `web`, build command `npm run build` and deploy command `npx wrangler deploy`.

GitHub turns the schedule off after 60 days without activity in the repository. Turn it back on from the Actions page.

## How it works

```mermaid
flowchart LR
    A[Public sources] --> B[Dagster: fetch and check]
    B --> C[(PostgreSQL + PostGIS)]
    C --> D[dbt: views and data tests]
    D --> E[Publish small files]
    E --> F[Static site and map]
```

The site only reads files and never talks to the database. The one exception to files is the rain radar, whose pictures come straight from the National Weather Service. If a fetch or a data test fails, nothing is published, so the last good file stays up and the site shows its age.

| Folder | Holds |
|---|---|
| `pipelines/` | Dagster jobs, one connector per source, the publisher |
| `sql/`, `dbt/` | Tables, then the views and data tests on top |
| `web/` | The SvelteKit site |
| `tests/` | Pipeline tests, run on saved real responses |

## Add a source

1. Add `pipelines/connectors/<name>.py` with `fetch(client)` and `parse(raw)`.
2. Add an entry to `pipelines/sources.yaml`, and its name to `SOURCES` in the `Makefile`. The job and schedule are created from the entry.
3. Add a dbt model with tests in `dbt/models/`. If it should update hourly or daily on the live site, add its name to `.github/workflows/update.yml`; otherwise it runs weekly.
4. Save a small real response in `tests/fixtures/` and test `parse` on it.
5. In `web/src/lib/`, add the layer to `layers.ts` (its panel is built from there), its colors to `Map.svelte` and its pop-up to `Details.svelte`. Its legend goes in `web/src/routes/+page.svelte`.

## Limits

- The live site updates hourly at best, and GitHub can start a run late or skip it. A flood warning can be more than an hour late, so check weather.gov.
- Creek trends start when the pipeline first runs and cover up to 24 hours.
- Creek and river levels are provisional USGS data. They are feet above each gauge's own zero mark, so they can't be compared between gauges.
- Alerts issued by county are drawn as the whole county.
- Marine alerts for the Potomac are not included.
- News is headlines with a link, from a fixed list of outlets in `pipelines/connectors/gdelt.py`. GDELT does not catch every story, and it often turns requests away for a while. ARLnow, FFXnow, ALXnow, Potomac Local and Loudoun Now are left out because their terms don't allow it without permission.
- A story is placed on the map by the town or county its headline names. If it names none, the whole region is outlined, or the county for county news.
- Crime covers Fairfax, Prince William and Loudoun counties. Arlington's open data stops in 2022, and Alexandria offers only a search form. No usable data was found for the smaller cities.
- Cities and towns with their own police are missing from the county numbers: Fairfax City, Falls Church, Herndon, Vienna, Manassas, Manassas Park, Leesburg, Middleburg, Purcellville and others.
- The three counties can't be compared. Fairfax and Prince William publish a row per offense (Prince William repeats many rows, and those count once). Loudoun publishes a written daily report that doesn't list everything and often names only the town, so its reports are shown by town.
- Warrants, service calls, drunk driving, trespassing and similar minor offenses are left out for all three. Names and addresses are never stored. The dots are packed around the middle of each ZIP code or town, not where something happened.
- Home values and rents are Zillow's estimates.

## Data

Weather alerts: National Weather Service. Stream levels: U.S. Geological Survey. Boundaries: U.S. Census Bureau. All public domain. Headlines: found through the [GDELT Project](https://www.gdeltproject.org/), and owned by their publishers. County news: Fairfax County Police and Loudoun County. Crime reports: Fairfax County Police, Prince William County Police and Loudoun County Sheriff's Office. Home values and rents: [Zillow Research](https://www.zillow.com/research/data/), free for public use with attribution. Background map: [Protomaps](https://protomaps.com) © [OpenStreetMap](https://openstreetmap.org/copyright) contributors.
