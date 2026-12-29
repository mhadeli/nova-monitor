"""Dagster: for each source, fetch -> dbt build and test -> publish, on its own schedule.

If a step fails, the later steps don't run, so the last good file stays published.
"""

import dagster as dg
from dagster_dbt import DbtCliResource, DbtProject, build_dbt_asset_selection, dbt_assets

from pipelines import publisher, runner
from pipelines.records import ROOT, SOURCES

project = DbtProject(project_dir=ROOT / "dbt")
project.prepare_if_dev()

retry = dg.RetryPolicy(max_retries=3, delay=5, backoff=dg.Backoff.EXPONENTIAL)


@dbt_assets(manifest=project.manifest_path)
def dbt_models(context: dg.AssetExecutionContext, dbt: DbtCliResource):
    yield from dbt.cli(["build"], context=context).stream()


def source_definitions(source: str) -> dg.Definitions:
    config = SOURCES[source]

    @dg.multi_asset(
        name=f"fetch_{source}",
        group_name=source,
        specs=[dg.AssetSpec([source, table]) for table in config.tables],
        retry_policy=retry,
    )
    def fetch(context: dg.AssetExecutionContext):
        context.log.info("stored %s records", runner.run(source))
        for table in config.tables:
            yield dg.MaterializeResult(asset_key=[source, table])

    @dg.asset(name=config.layer, key_prefix="published", group_name=source, deps=[config.model])
    def publish() -> dg.MaterializeResult:
        return dg.MaterializeResult(metadata={"features": publisher.publish(source)})

    job = dg.define_asset_job(
        f"update_{source}",
        selection=dg.AssetSelection.assets(fetch, publish)
        | build_dbt_asset_selection([dbt_models], dbt_select=config.model),
        executor_def=dg.in_process_executor,
        tags={"source": source},
    )
    schedule = dg.ScheduleDefinition(
        job=job, cron_schedule=config.cron, default_status=dg.DefaultScheduleStatus.RUNNING
    )
    return dg.Definitions(assets=[fetch, publish], jobs=[job], schedules=[schedule])


defs = dg.Definitions.merge(
    dg.Definitions(assets=[dbt_models], resources={"dbt": DbtCliResource(project_dir=project)}),
    *(source_definitions(source) for source in SOURCES),
)
