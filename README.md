# NoVA Monitor

Public information about Northern Virginia on one screen: a map with layers you can switch on and off, and a panel for each source. Click anything for details and where it came from.

**Live site: [mhadeli.github.io/nova-monitor](https://mhadeli.github.io/nova-monitor/)**


<img width="1843" height="1313" alt="NoVA_map" src="https://github.com/user-attachments/assets/39ea4482-65f9-4c71-8eff-955b30449456" />

> Not an emergency service.

## What it shows

| Layer | Source | Updates |
|---|---|---|
| Local news | Local outlets, found through the [GDELT Project](https://www.gdeltproject.org/) | Hourly |
| Police and county news | Fairfax County Police, Loudoun County, City of Falls Church | Hourly |
| Crime reports | Fairfax County Police, Prince William County Police, Loudoun County Sheriff | Daily |
| Homes: values, rents and homes for sale | Zillow Research, Realtor.com | Monthly, checked weekly |
| Population by ZIP code | U.S. Census Bureau | Yearly, checked weekly |
| New development: larger zoning cases and planned data centers | Fairfax County, Loudoun County | Daily |
| Federal offices open or closed | U.S. Office of Personnel Management | Each visit |

## How it works

```mermaid
flowchart LR
    A[Public sources] --> B[Fetch and check<br/>Python, Dagster]
    B --> C[(Store<br/>PostgreSQL, PostGIS)]
    C --> D[Shape and test<br/>dbt]
    D --> E[Publish<br/>GeoJSON files]
    E --> F[Show<br/>Svelte, MapLibre]
```

1. **Fetch.** Every hour, GitHub Actions fetches the sources that are due. Each source has one connector that downloads the data and turns it into checked records.
2. **Store.** The records go into a database that knows the shape of every county and ZIP code, so each one gets its place.
3. **Shape and test.** dbt builds one view per layer and tests it.
4. **Publish.** Each view becomes a small file with its source, license and update time.
5. **Show.** The site is static. It reads those files and never talks to the database. Only the status of federal offices comes straight from its source.

If a step fails, nothing is published: the last good file stays up and the site shows how old it is.

## Tech stack

| Part | Tools |
|---|---|
| Pipeline | <img src="https://cdn.simpleicons.org/python" width="16" height="16" alt=""> Python 3.12, [Dagster](https://dagster.io) for jobs, retries and schedules, httpx, pydantic, pypdf |
| Database | <img src="https://cdn.simpleicons.org/postgresql" width="16" height="16" alt=""> PostgreSQL 17 with PostGIS, in Docker |
| Transformations and data tests | <img src="https://github.com/dbt-labs.png?size=48" width="16" height="16" alt=""> [dbt](https://www.getdbt.com) |
| Site | <img src="https://cdn.simpleicons.org/svelte" width="16" height="16" alt=""> [SvelteKit](https://svelte.dev) 3 (Svelte 5, static build), TypeScript, Vite |
| Map | <img src="https://cdn.simpleicons.org/maplibre" width="16" height="16" alt=""> [MapLibre GL](https://maplibre.org), with a [Protomaps](https://protomaps.com) base map in one file |
| Tests | <img src="https://cdn.simpleicons.org/pytest" width="16" height="16" alt=""> pytest, Node's test runner, Playwright, ruff, svelte-check |
| Automation and hosting | <img src="https://cdn.simpleicons.org/githubactions" width="16" height="16" alt=""> GitHub Actions and GitHub Pages: no server, no keys |

## Project layout

| Path | Holds |
|---|---|
| `pipelines/sources.yaml` | The list of sources: name, license, how often to fetch, when it counts as old |
| `pipelines/connectors/` | One file per source |
| `pipelines/` | Shared steps: `runner.py` stores, `publisher.py` writes the files, `definitions.py` makes the Dagster jobs, `due.py` picks what to fetch |
| `sql/`, `dbt/` | Tables, then the views and data tests on top |
| `web/src/lib/` | The site: `layers.ts` defines the layers, `mapStyle.ts` draws them, `describe.ts` words them |
| `tests/`, `web/e2e/` | Pipeline tests on saved real responses, and browser tests |
| `docs/plan.md` | The full plan and what comes next |

## Run it

You need [Docker](https://docs.docker.com/get-docker/), [uv](https://docs.astral.sh/uv/) and Node 24 or later.

```
cp .env.example .env
make setup       # install, start the database, load boundaries
make basemap     # download the background map, about 125 MB
make update      # fetch and publish every source once
make web         # http://localhost:5173
```

- `make update SOURCES="gdelt zillow"` fetches only some sources.
- `make pipeline` keeps the data updating, with the Dagster screen at http://localhost:3000.
- `make check` runs everything CI runs.
- After you pull new code, run `make setup` again.

## Deploy

[update.yml](.github/workflows/update.yml) runs every hour and on each merge to `main`. To turn it on in your own copy, set the source to "GitHub Actions" under Settings, Pages. Then run "Update the site" from the Actions tab.

- The database is kept in GitHub's cache between runs. After 7 days without a run GitHub deletes it, and the next run fetches everything again. Only the history is lost.
- A source that fails shows as a warning on the run and is tried again an hour later.
- GitHub pauses the schedule after 60 days without activity in the repository. Turn it back on from the Actions tab.
- GitHub Pages is for non-commercial sites, with a soft limit of 100 GB of traffic a month.

## Add a source

1. Write `pipelines/connectors/<name>.py` with `fetch(client)` and `parse(raw)`.
2. Describe it in `pipelines/sources.yaml`. Its job and schedule are made from that entry.
3. Add it to `dbt/models/sources.yml`, and add a model with tests in `dbt/models/`.
4. Save a small real response in `tests/fixtures/` and test `parse` on it.
5. In `web/src/lib/`, add the layer to `layers.ts`, its line to `describe.ts` and its pop-up to `Details.svelte`. If it goes on the map, draw it in `mapStyle.ts` and give it a legend in `LayerList.svelte`.

## Limits

**Timing**
- GitHub can start an hourly run late or skip it. Every layer shows its age.

**Crime**
- It covers Fairfax, Prince William and Loudoun counties. Arlington's open data stops in 2022, Alexandria offers only a search form, and no usable data was found for the smaller cities.
- Cities and towns with their own police are not in the county numbers, such as Fairfax City, Herndon, Vienna, Manassas and Leesburg.
- The counties can't be compared. Fairfax and Prince William publish a row per offense. Loudoun publishes a written daily report that doesn't list everything and often names only the town.
- Warrants, drunk driving, trespassing and similar minor offenses are left out.
- Names and addresses are never stored. The police don't publish exact places, so the map colors each whole ZIP code or town and writes its number of reports on it. When homes or population color the same places, the number sits on a badge instead. A 0 means the department published nothing for that place. Places with more people get more reports, so a stronger color doesn't mean less safe.

**News**
- Only headlines with a link, from the outlets listed in `pipelines/connectors/gdelt.py`. GDELT misses some stories and often turns requests away for a while.
- ARLnow, FFXnow, ALXnow, Potomac Local and Loudoun Now are left out because their terms require permission.
- A story is placed by the town or county in its headline. If there is none, the whole region or county is outlined.

**Homes**
- Home values and rents are Zillow's estimates.
- Homes for sale are last month's numbers from Realtor.com, by ZIP code. They are not listings.

**Population**
- These are survey estimates averaged over five years, such as 2020–2024, so they run behind the newest buildings. Each one shows how far off it can be. In the smallest ZIP codes that is more than 20%.
- The Census Bureau publishes new numbers about once a year, and the site picks them up by itself.
- Homes and population color the same ZIP codes, so the map shows one of them at a time.

**New development**
- Fairfax County: rezonings and special exceptions from the last year. Smaller cases and withdrawn ones are left out.
- Loudoun County: data center sites with proposed buildings. Other projects there, and the other counties, are not covered.

## Data credits

- **Public domain:** U.S. Census Bureau (boundaries, population), U.S. Office of Personnel Management (federal office status)
- **Crime reports, county news and development:** Fairfax County, Fairfax County Police, Prince William County Police, Loudoun County Sheriff's Office, Loudoun County, City of Falls Church
- **Headlines:** found through the [GDELT Project](https://www.gdeltproject.org/), owned by their publishers
- **Home values and rents:** [Zillow Research](https://www.zillow.com/research/data/)
- **Homes for sale:** [Realtor.com Economic Research](https://www.realtor.com/research/data/)
- **Background map:** [Protomaps](https://protomaps.com) © [OpenStreetMap](https://openstreetmap.org/copyright) contributors
