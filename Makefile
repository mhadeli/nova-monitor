-include .env
export

.PHONY: setup basemap pipeline update save load web check

# every key in the registry
SOURCES := $(shell sed -n 's/^\([a-z_]*\):$$/\1/p' pipelines/sources.yaml)

setup: .env ## Install everything, start the database, load boundaries
	uv sync
	docker compose up -d --wait
	uv run python -m pipelines.runner
	uv run dbt parse --project-dir dbt --profiles-dir dbt
	npm --prefix web ci

.env:
	cp .env.example .env
	@echo "Created .env. Run make again." && exit 1

# All of Maryland, DC and Delaware, and the parts of Virginia and West Virginia around us.
# BOUNDS in web/src/lib/Map.svelte matches the box.
basemap: ## Download the background map (about 125 MB). Repeat every few months.
	mkdir -p $(PUBLISH_DIR)
	docker run --rm -v "$(CURDIR)/$(PUBLISH_DIR):/out" protomaps/go-pmtiles extract \
		https://build.protomaps.com/$$(date -u -v-1d +%Y%m%d 2>/dev/null || date -u -d yesterday +%Y%m%d).pmtiles \
		/out/basemap.partial --bbox=-79.6,37.8,-75.0,40.0 --maxzoom=13
	mv -f $(PUBLISH_DIR)/basemap.partial $(PUBLISH_DIR)/basemap.pmtiles

pipeline: ## Run the schedules, with the Dagster screen at localhost:3000
	uv run dagster dev

update: ## Fetch and publish every source once, or only some: make update SOURCES="gdelt zillow"
	@failed=; for source in $(SOURCES); do \
		uv run dagster job execute -m pipelines.definitions -j update_$$source || failed="$$failed $$source"; \
	done; \
	if [ -n "$$failed" ]; then echo "Failed, so their last good data stays up:$$failed"; exit 1; fi

save: ## Write the database to standard output
	@docker compose exec -T db pg_dump -U $(PGUSER) -d $(PGDATABASE) -n raw -Fc

load: ## Fill a new, empty database from standard input
	@docker compose exec -T db pg_restore -U $(PGUSER) -d $(PGDATABASE) --exit-on-error

web: ## Run the site at localhost:5173
	npm --prefix web run dev

check: ## Everything CI checks
	uv run ruff check .
	uv run ruff format --check .
	uv run pytest
	npm --prefix web run check
	npm --prefix web test
