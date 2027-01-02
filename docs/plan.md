# NoVA Monitor: Project Plan

One place for public information about Northern Virginia: live, sourced, and good to look at.

**Two questions it answers:**

1. What's different in Northern Virginia today? (map and daily brief)
2. What's true about my place? (one page per county, city and ZIP)

## Goals

- Show transit, housing and crime on one map, next to local news
- Give every county, city and ZIP its own page with the same data
- Publish a short daily brief with a source for every statement
- Show how fresh each source is, and say so when one fails
- Make adding a new source a one-file job
- Get 10 local residents to try it and give feedback

"All public information" is the direction, not version 1. Version 1 ships these layers on a design that makes source number 30 cheap to add. The full list of candidate sources is in the [source catalog](#source-catalog).

**Not in version 1:** user accounts, mobile app, address search, live police calls, power outages, neighborhood "safety scores", a public API

## Region

- **Counties:** Arlington, Fairfax, Loudoun, Prince William
- **Cities:** Alexandria, Fairfax, Falls Church, Manassas, Manassas Park
- Boundaries come from Census TIGER files, loaded once into an `areas` table (county, city, ZIP)
- Every record is matched to an area when it is stored, so every screen can filter by place

## Screens

| Screen | Shows | Answers |
|---|---|---|
| Dashboard (home) | Map with a layer picker, a live panel per source, and later the daily brief and what's unusual | What's different today, and where? |
| Place (`/place/22030`) | Current alerts, trends and charts for one area | What's true about my place? |
| Sources | Every source, its license, freshness and last failure | Can I trust this? |

Search in version 1 matches ZIPs and place names from a list shipped with the site. No address is sent anywhere.

## Design

The look: a live dashboard. A status bar on top, a map as the main piece with its layer list on it, and a grid of panels beside it. Choosing a line in a panel shows it on the map.

- **Layers:** each has a checkbox, legend, age and source. Crime, homes and population color the same areas. Homes and population take turns, and when one of them is on, crime becomes numbered badges. Areas without data are striped, so they don't look like zero
- **Panels:** one per source, each with its age, totals, and every item with its trend. News leads with the newest; places are listed by name, never ranked
- **Pop-ups:** details, plain-language limits and the source. When things overlap, page through them
- **Basemap:** all of Maryland, DC and Delaware with the near parts of Virginia and West Virginia, and no panning past it. Its roads can be switched off; nearly white or nearly black so the layers stand out, no points of interest clutter. The map and panels follow the visitor's light or dark theme, with a switch to change it
- **Color:** each layer has its own; categories stay apart for colorblind readers, and amounts use one hue from light to dark. Choosing a color in a legend makes it stand out on the map
- **Type:** one family (Inter), tabular numerals for all numbers
- **Numbers:** always with unit, date and source link; a sparkline beside every metric
- **Layout:** 8px spacing grid; the sidebar of panels can be resized up to half the window, or closed to a labeled tab; on phones the map comes first and the panels follow under it
- **States:** every layer has loading, empty, stale and failed states designed up front
- **Motion:** only to show change (a new alert fades in); respects reduced-motion
- **Access:** WCAG AA contrast, keyboard use for everything outside the map canvas, a text list alternative for each map layer
- **Speed:** first screen under 2 seconds on a mid-range phone; the map loads after the panels

All tokens (colors, spacing, type sizes) live in one CSS file. A one-page mockup of the three screens comes before any frontend code.

## Data sources

### Tier 1: version 1

| Layer | Source | Refresh | Access |
|---|---|---|---|
| Metro delays | WMATA API | 2 min | Free key |
| Home values and rents | Zillow Research CSV | Monthly | Download |
| Homes for sale | Realtor.com Economic Research CSV | Monthly | Download, credit with a link |
| Population | Census Bureau, American Community Survey, 5-year estimates | Yearly | Download |
| New development | Fairfax County zoning cases, Loudoun County data centers | Daily | County ArcGIS |
| Federal office status | OPM | Each visit | No key, read by the browser |
| Crime | Fairfax and Prince William county police, Loudoun Sheriff | Daily | Counted differently, don't compare |
| Local news | GDELT, an open index of headlines | Hourly | No key, often busy |
| Police and county news | Fairfax County Police, Loudoun County and Falls Church feeds | Hourly | RSS |

School results were built and then dropped in December 2026: they change once a year and don't fit a live dashboard. The code is in the Git history (branch `dashboard`).

Weather alerts, rain radar and stream levels were also built and then dropped in December 2026, to keep the dashboard to news, crime and homes. The code is in the Git history (commit `46bccbe`).

### Tier 2: after launch, through shared connectors

Most county data sits on ArcGIS open data hubs, most transit agencies publish GTFS, and most federal statistics come as a CSV or simple API. One connector per platform covers many layers.

| Topic | Layers | Connector |
|---|---|---|
| Land | Permits, zoning, assessments, parks, school boundaries | ArcGIS (generic) |
| Transport | Local buses, VRE, road incidents, crashes, airport delays, bikeshare, EV chargers | GTFS (generic) and custom |
| Environment | Air quality, tidal flooding, flood zones, drought | Custom |
| People and economy | Population, income, jobs, federal spending | CSV/API (generic) |
| Housing | Rent benchmarks, price index, units permitted | CSV/API (generic) |
| Safety | Other NoVA police agencies, state and FBI yearly totals | Custom |
| Health | Tract-level health estimates, state health data | CSV/API (generic) |

Order within tier 2: whatever the 10 residents ask for first.

### Tier 3: civic records

Board and school board meetings, zoning cases, data center proposals, election results, budgets, state bills. These are documents more than data, and need their own work.

Every tier 2 and 3 source needs the same week 1 check as tier 1 (format, update time, terms) before any code. The source-by-source list, and what is left out on purpose, is in the [source catalog](#source-catalog).

## Architecture

```mermaid
flowchart LR
    A[Public sources] --> B[Dagster and connectors]
    B --> R[(Raw files)]
    B --> C[(PostgreSQL + PostGIS)]
    C --> D[dbt models and tests]
    D --> G[Change detection]
    G --> H[Daily brief]
    D --> P[Publisher]
    H --> P
    P --> S[Object storage + CDN]
    S --> W[Static site: map, place pages, sources]
```

**The main idea:** the site never talks to the database. A publisher writes small files (GeoJSON, JSON, map tiles) to object storage, and the site reads those files.

Why:

- Traffic peaks on big news days, exactly when a database-backed site is most likely to fall over; files on a CDN don't
- "Keep the last good data" needs no code: the old file stays until a good new one replaces it
- No API server to build, secure, or pay for
- The database can be down for maintenance without the site going down

## System design

### Connector contract

Each source is one file with two functions:

- `fetch()` returns the raw response
- `parse(raw)` returns a list of records in the common format

Everything else is shared and written once: Dagster handles schedules and retries, the runner handles validation, upsert and logging.

`parse` is a pure function, so each connector is tested against the sample file saved in week 1.

### Source registry

One YAML file holds for each source: name, URL, license, refresh interval, stale-after time and the fewest records a good fetch returns. The jobs, schedules and freshness labels are built from it.

### Data model

| Table | Holds | Examples |
|---|---|---|
| `areas` | Boundaries | Counties, cities, ZIPs |
| `runs` | Every fetch attempt | Start, end, status, row count, error |
| `events` | Things that happen | Headlines, delays, incidents, permits |
| `places` (not built) | Things that stay put | Stations |
| `metrics` | Numbers over time by ZIP | Home values, crime counts |
| `briefs` (week 5) | Published briefs and their facts | One row per day |

`events` fields: `id`, `source`, `source_url`, `category`, `title`, `severity`, `geom`, `area_ids`, `observed_at`, `expires_at`, `ended_at`, `fetched_at`, `raw`

`metrics` fields: `source`, `metric`, `zip`, `period`, `value`, `fetched_at`

- `id` is `source:native_id`, so re-running a fetch never creates duplicates
- `area_ids` is a list, because one event can cover several counties
- `ended_at` marks events the source no longer lists; they stay in history
- Raw responses are saved to object storage only when their content changes, so a parser bug can be fixed and replayed

### Publisher

Runs after each successful fetch and writes:

| File | Content | Cache |
|---|---|---|
| `live/{layer}.geojson` | Current events for one layer | Checked on every load |
| `places/{area_id}.json` | Everything for one place page | 1 hour |
| `brief/latest.json` | Today's brief | 1 hour |
| `tiles/*.pmtiles` | Basemap and large static layers | Long |

Each live file carries its own update time, so a layer can't look fresh when its file is old. The site polls `live/` every 5 minutes. Place pages are rebuilt nightly so they work in search results and link previews.

### Failure behaviour

- A failed fetch is retried, then logged in `runs`; the published file is left alone
- When a source passes its stale-after time, its label turns from "updated 3 min ago" to "stale since 2:10 pm" on every screen
- A run that returns fewer rows than the source's minimum is treated as failed, not published
- A failed dbt test stops the run before publishing
- An external ping after each run alerts me when the runner itself stops

### "Is this unusual?"

- Compare each new value with the same area's history for the same weekday and season
- Use median and spread, not averages, so one bad week doesn't move the baseline
- Use count-based limits for small numbers (3 thefts versus 1 is not a 200% rise)
- Output a label, the numbers behind it, and the comparison period

### Daily brief

1. Change detection produces a list of facts, each with an ID, numbers and a source link
2. A plain template turns the facts into a brief with no LLM
3. The LLM rewrites the template version for readability, returning structured output that cites fact IDs
4. A check rejects the rewrite if it has a number or source not in the facts
5. If the check fails, the template version is published

The LLM can only make the brief read better. It cannot make it wrong, and its being down does not stop the brief.

### Privacy

- Crime is published as counts per area and week. The map colors the whole area and writes its number on it, so nothing marks a place
- No names or exact addresses are stored from police data, including in `raw`
- No accounts, no cookies, cookieless page counts only

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Pipelines | Python, Dagster, httpx, pydantic | Schedules, retries and lineage in one place; a portfolio choice |
| Storage | PostgreSQL + PostGIS | Spatial joins to areas, history for baselines |
| Transformations | dbt views and data tests | A failed test blocks publishing |
| Published data | Files on GitHub Pages, next to the site | One place; move to Cloudflare R2 near 100 GB of traffic a month |
| Basemap | Protomaps (one PMTiles file) | Self-hosted, no tile server, fully styleable |
| Map | MapLibre GL JS, TypeScript | Open, fast, works with PMTiles |
| Site | SvelteKit, static build | Three static screens, small pages |
| Charts | Observable Plot | Clean defaults, small API |
| AI brief | Any small LLM with structured output | It only rewrites; a cheap model is enough |
| Hosting | GitHub Pages | Free, no keys |
| Runner | GitHub Actions, every hour, with the database kept in its cache between runs | Free for a public repo. Move to a small server with Docker Compose if news must be faster |
| Delivery | GitHub Actions | Tests, and a merge to `main` deploys |
| Monitoring | Healthchecks-style ping per run, uptime check on the site | Know when it stops |
| Tooling | uv, ruff, pytest | Standard |

**Left out on purpose, and when to add them:**

| Tool | Add when |
|---|---|
| FastAPI | Something needs a query a file can't answer: address search, public API, MCP server |
| Tailwind or a component library | Never needed for three screens; one CSS file of tokens is enough |

## Repo structure

```
nova-monitor/
├── pipelines/
│   ├── connectors/     # one file per source: fetch + parse
│   ├── sources.yaml    # the registry
│   ├── records.py      # what connectors return
│   ├── crime.py        # what the police connectors share
│   ├── runner.py       # fetch, check, store, log
│   ├── publisher.py    # database -> files
│   ├── definitions.py  # Dagster jobs and schedules
│   └── due.py          # what the hourly run should fetch
├── sql/                # tables
├── dbt/                # views and data tests
├── data/               # county and city boundaries
├── brief/              # (week 5) change detection, template, prompt, number check
├── eval/               # (week 5) labeled test cases for the brief
├── web/                # SvelteKit site
│   ├── src/lib/        # layers, map, panels, pop-ups
│   ├── src/tokens.css  # all design tokens
│   └── e2e/            # browser tests
├── tests/
│   └── fixtures/       # saved samples from each source
├── docs/
├── .github/workflows/  # CI, and the hourly update
├── docker-compose.yml
└── README.md
```

## Milestones

### Week 1: Check the data, set the look
- [ ] Download a sample from every version 1 source
- [ ] Record fields, update times and terms of use
- [ ] Replace any source that can't be automated
- [x] Load county and city boundaries
- [x] Load ZIP boundaries
- [ ] Make a one-page mockup of the three screens and the token file

**Done when:** the samples are saved and documented, and the mockup exists

### Week 2: One layer, end to end, in public
- [x] Set up Docker, PostgreSQL, Dagster, dbt and the publisher
- [x] Add weather alerts and stream levels (dropped later)
- [x] Set up CI
- [x] Build the basemap and the map screen with "last updated" labels
- [x] Deploy with hourly updates (GitHub Pages)
- [ ] Move to its own domain

**Done when:** the public map updates without manual work

### Week 3: Complete the layers
- [x] Add housing and crime
- [x] Add local news and county news
- [x] Rain radar over the map (dropped later), crime colored by type, home values or rents
- [ ] Add Metro (needs a WMATA key)
- [x] Layer list with checkboxes, legends and pop-ups
- [x] Dashboard: status bar, map and a panel per source
- [ ] Add checks for missing, stale and duplicate data
- [ ] Build the Sources screen
- [ ] Break one source on purpose and confirm the stale label appears

**Done when:** all layers are loaded and the live ones run for 3 days in a row

### Week 4: Place pages and "is this unusual?"
- [ ] Build the place page for every county, city and ZIP
- [ ] Compare new values with past values for the same area
- [ ] Account for season and small counts
- [ ] Label results: normal, worth watching, unusual

**Done when:** each label shows the numbers behind it

### Week 5: Daily brief
- [ ] Generate up to 5 items from detected changes only
- [ ] Ship the template version first, then the LLM rewrite
- [ ] Reject any rewrite with a number or source not found in the facts
- [ ] Test on 50 labeled examples
- [ ] Add the brief to the dashboard

**Done when:** no unsupported numbers appear in the test set

### Week 6: Polish and launch
- [ ] Test on a phone, with a keyboard, and with a screen reader
- [ ] Meet the speed target
- [ ] Add uptime checks and a nightly database backup
- [ ] Write the README with a demo, results and limitations
- [ ] Get feedback from 10 residents

**Done when:** the site is live and feedback is logged

### Phase 2 (after launch): Many sources
- [ ] Write the generic ArcGIS and GTFS connectors
- [ ] Add tier 2 layers one at a time, each with its week 1 check
- [ ] Add a layer picker grouped by topic

**Done when:** a new ArcGIS layer takes under an hour to add

### Phase 3: Civic records
- [x] Fairfax zoning cases and Loudoun data centers
- [ ] Board meetings, zoning cases elsewhere, votes on data centers
- [ ] Add an API only when a feature needs one

## Success measures

| Measure | Target |
|---|---|
| Successful pipeline runs | 95% or more |
| Brief items with a valid source | 100% |
| Unsupported numbers in the brief | 0 |
| First screen load on a phone | Under 2 seconds |
| Accessibility | WCAG AA |
| Residents who tried it | 10 |
| Residents who returned the next week | 4 |
| Time to add a new ArcGIS layer (phase 2) | Under 1 hour |

## Rules

- Don't rank neighborhoods as "safe" or "unsafe"
- Don't compare crime across counties without explaining differences
- Don't invent a school score or ranking; show the state's rating and the numbers behind it
- Don't publish property owner names, even though assessments include them
- Don't publish names or exact addresses from police data; crime is a color and a number for a whole ZIP code or town
- Don't store addresses that visitors search for
- Link to news stories instead of copying them
- Tell people to call 911 in an emergency
- Show the license and attribution for every source
- Don't scrape a site whose terms forbid it; identify the project in every request

## Risks

| Risk | Response |
|---|---|
| A source changes or breaks | Test each parser on saved samples, keep last good file, show its age |
| Terms limit reuse | Check before any code and document per source |
| The LLM makes a mistake | It only rewrites; check every number; fall back to the template |
| The project grows too big | No new layers until version 1 is live; tiers are in order |
| Hosting costs rise | The site is files on a CDN; set a monthly limit on the LLM |
| The site looks cluttered as layers grow | Few layers on by default, the rest in the picker; one color family per layer |
| GitHub runs are late, skipped or turned off | Every layer shows its age; the site stays up on its last files |

## After launch

1. Data center tracker: proposals, zoning and votes near an address
2. School boundaries and board meeting summaries
3. Weekly email for a chosen ZIP code
4. Arlington and Alexandria crime data
5. Public API and MCP server so AI assistants can query the data, if source terms allow

## Source catalog

Every public source worth considering, grouped by topic. This is the backlog, not a promise: a source moves into the build only after its check (format, update time, terms of use) is recorded here.

**Status:** only the version 1 sources are planned. Everything else is unchecked.

**Shape** says which table a source feeds: `events` (things that happen), `metrics` (numbers over time by area), `places` (things that stay put), `documents` (text records, phase 3).

**Tier:** 1 = version 1, 2 = after launch, 3 = civic records phase.

### Weather and environment

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| NOAA tide gauges (CO-OPS) | Potomac tidal levels, Old Town flooding | 6 min | No key | events | 2 |
| AirNow (EPA) | Air quality index | Hourly | Free key | metrics | 2 |
| FEMA flood hazard layer | Flood zones | Rare | ArcGIS / download | places | 2 |
| OpenFEMA | Disaster declarations | Daily | No key | events | 2 |
| US Drought Monitor | Drought level by county | Weekly | Download | metrics | 2 |
| EPA ECHO / Toxics Release Inventory | Regulated facilities, violations | Varies | API / download | places | 3 |
| Virginia DEQ | Water quality, permits | Varies | Confirm | places | 3 |

### Transport

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| WMATA API | Rail and bus incidents, elevator outages | 2 min | Free key | events | 1 |
| GTFS feeds: Fairfax Connector, ART, DASH, Loudoun Transit, OmniRide, VRE | Routes, stops, live delays where offered | Live / seasonal | Download | events, places | 2 |
| VDOT SmarterRoads | Road closures, work zones, incidents, toll prices | Minutes | Free account, a subscription per dataset | events | 2 |
| Virginia crash data (VDOT / DMV) | Crashes by location and severity | Monthly | ArcGIS, reuse terms unclear: ask first | metrics | 2 |
| VDOT traffic counts | Daily traffic volume by road | Yearly | Download | metrics | 2 |
| FAA airport status | Delays at IAD and DCA | Minutes | No key | events | 2 |
| Capital Bikeshare (GBFS) | Station locations and availability | 1 min | No key | places | 2 |
| Alternative Fuels Data Center (NREL) | EV charger locations | Daily | Free key | places | 2 |
| MWAA statistics | Airport passenger counts | Monthly | PDF / download | metrics | 3 |

### Schools and children

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| VDOE School Quality Profiles | State performance rating, accreditation, test pass rates, absenteeism, graduation | Yearly | Download | metrics | 3 |
| NCES (Common Core of Data, EDGE) | School locations, enrollment, grades served | Yearly | Download | places | 3 |
| VDOE fall membership | Enrollment by school, grade and group | Yearly | Download | metrics | 2 |
| School attendance boundaries | Which school serves which address | Yearly | County ArcGIS hubs | places | 2 |
| School board agendas and minutes | Decisions, boundary changes, budgets | Per meeting | Confirm per district | documents | 3 |
| SCHEV | College enrollment and outcomes (GMU, NOVA CC) | Yearly | Download | metrics | 3 |
| Virginia child care licensing | Licensed child care locations, inspections | Varies | Search portal, confirm | places | 3 |

School ratings come from the state only. GreatSchools and Niche ratings are proprietary and are not used.

### Housing and land

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| Zillow Research | Home values, rents by ZIP | Monthly | Download | metrics | 1 |
| Realtor.com Economic Research | Homes for sale, asking price, days on market by ZIP | Monthly | Download | metrics | 1 |
| County real estate assessments | Assessed values, sales | Yearly / monthly | County ArcGIS hubs | metrics | 2 |
| County building permits | New construction, renovations | Daily / weekly | County ArcGIS hubs | events | 2 |
| Fairfax County zoning cases | Rezonings and special exceptions | Daily | ArcGIS | events | 1 |
| County zoning and land use | Zoning districts, pending cases elsewhere | Varies | County ArcGIS hubs | places, events | 2 |
| HUD Fair Market Rents and income limits | Rent benchmarks | Yearly | Free key | metrics | 2 |
| FHFA House Price Index | Price trend by county and ZIP | Quarterly | Download | metrics | 2 |
| Census Building Permits Survey | Housing units permitted | Monthly | Download | metrics | 2 |
| Redfin Data Center | Sales, inventory, days on market | Monthly | Download, check terms | metrics | 2 |
| Eviction filings (court data) | Filings by area | Varies | Confirm | metrics | 3 |

### Public safety

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| Fairfax County Police | Crime reports of the last week | Daily | CSV | metrics | 1 |
| Prince William County Police | Public crime map | Daily | ArcGIS, repeats rows | metrics | 1 |
| Loudoun County Sheriff | Daily incident report | Weekdays | PDF, not a full list, names removed | metrics | 1 |
| Alexandria Police | Crime search | Daily | Web form only | metrics | 2 |
| Arlington County Police | Incident log | Stopped in June 2022 | Open API | metrics | 2 |
| Virginia State Police, Crime in Virginia | Yearly totals by agency | Yearly | Download | metrics | 2 |
| FBI Crime Data Explorer | Yearly totals, comparable definitions | Yearly | Free key | metrics | 2 |
| County fire and EMS | Station locations, response data | Varies | County ArcGIS hubs | places | 3 |

### People and economy

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| Census ACS: population | Residents by ZIP | Yearly | Download | metrics | 1 |
| Census ACS: the rest | Income, commute, language, housing | Yearly | Download, or an API with a free key | metrics | 2 |
| BLS local unemployment (LAUS) | Unemployment by county | Monthly | Free key | metrics | 2 |
| BLS employment and wages (QCEW) | Jobs and pay by industry | Quarterly | Download | metrics | 2 |
| USAspending | Federal contracts and grants by county | Daily | No key | metrics | 2 |
| BEA | County income and GDP | Yearly | Free key | metrics | 2 |
| Weldon Cooper Center (UVA) | Official Virginia population estimates | Yearly | Download | metrics | 2 |
| Census County Business Patterns | Businesses by type and ZIP | Yearly | Free key | metrics | 3 |
| IRS migration data | Who moves in and out, by county | Yearly | Download | metrics | 3 |

### Health

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| CDC PLACES | Health estimates by census tract | Yearly | No key | metrics | 2 |
| Virginia Department of Health data portal | Disease, overdose, vaccination | Varies | Download | metrics | 2 |
| CMS Care Compare | Hospital and nursing home quality | Quarterly | Download | places, metrics | 3 |
| VDH restaurant inspections | Inspection results | Daily | Portal only, check terms | events | 3 |

### Government and civic

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| Board of supervisors and city council agendas | Meetings, votes, documents | Per meeting | Confirm per locality | documents | 3 |
| Planning commission and zoning cases | Rezonings, data center proposals | Per meeting | Confirm per locality | documents | 3 |
| Virginia Department of Elections | Results, turnout, registration by precinct | Per election | Download | metrics | 3 |
| Virginia Legislative Information System | Bills and votes by NoVA legislators | Daily in session | Confirm | documents | 3 |
| County budgets | Spending by department | Yearly | Download / PDF | metrics | 3 |
| County press releases | Official announcements | Daily | RSS | events | 3 |
| VPAP | Campaign finance | Varies | Link only, check terms | (links) | 3 |

### Utilities and infrastructure

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| FCC National Broadband Map | Internet providers and speeds by location | Twice a year | Download | metrics | 3 |
| EIA | Power plants, substations | Yearly | Free key | places | 3 |
| Loudoun County data centers | Sites with proposed buildings | Daily | ArcGIS | events | 1 |
| Data centers elsewhere | Existing and proposed sites | Per meeting | No official list; built from zoning cases | places | 3 |
| Water utility reports (Fairfax Water, Loudoun Water) | Drinking water quality | Yearly | PDF | documents | 3 |

### Parks and culture

| Source | Gives | Updates | Access | Shape | Tier |
|---|---|---|---|---|---|
| County parks and trails layers | Parks, trails, facilities | Rare | County ArcGIS hubs | places | 2 |
| National Park Service API | Great Falls, Manassas Battlefield, Wolf Trap: alerts, closures | Daily | Free key | places, events | 2 |
| County library systems | Branch locations, hours | Rare | County ArcGIS hubs | places | 2 |
| Virginia Department of Historic Resources | Historic sites and markers | Rare | Download | places | 3 |

### Local news

Link only, never copied: ARLnow, FFXnow, ALXnow, Loudoun Now, InsideNoVa, Prince William Times, county newsrooms. Shown as headlines with a link, if each site's terms allow.

Their own feeds can't be used yet without written permission (terms checked December 2026):

| Site | Feed | Terms |
|---|---|---|
| ARLnow, FFXnow, ALXnow (Local News Now) | RSS | Personal viewing only, no public display. FFXnow and ALXnow checked through ARLnow's terms, same owner |
| Potomac Local | RSS | No copying or publishing without written consent |
| Loudoun Now | RSS | No automated access |
| Prince William Times | RSS | No terms page found, ask |
| InsideNoVa | Blocks automated requests | Not used |

So headlines come from GDELT, an open index that allows any use with a link to it. It covers fewer stories, and the sites above whose terms say no are left out of it too.

Next step: one email to each asking to show headlines with links.

### Not used, on purpose

| Source | Why not |
|---|---|
| GreatSchools, Niche | Proprietary ratings |
| National Weather Service, USGS stream levels | Built, then dropped in December 2026 |
| MLS listings | Licensed data |
| Dominion outage map | No public feed; scraping not permitted |
| Waze, Google traffic | Partner-only or paid |
| Nextdoor, Citizen, social media | Unverified, terms forbid reuse |
| Court records by name, mugshots, offender registries | Public, but about individuals |
| Property owner names | Public in assessments, but dropped before storage |

### Check before building (one entry per source)

- Sample file saved to `tests/fixtures/`
- Fields and units
- How often it really updates
- Terms of use and required attribution
- Smallest area it can be shown at without identifying people
