import json
import os
import subprocess
from pathlib import Path

import psycopg
import pytest

from pipelines import runner

FIXTURES = Path(__file__).parent / "fixtures"
TEST_DATABASE = "nova_test"


@pytest.fixture
def sample():
    """A fresh copy of a saved response: sample("nws")"""

    def read(source):
        file = next(FIXTURES.glob(f"{source}.*"))
        return json.loads(file.read_text()) if file.suffix == ".json" else file.read_text()

    return read


@pytest.fixture(scope="session")
def database():
    """A separate database, recreated for each test run, so tests never touch your local data."""
    with psycopg.connect(autocommit=True) as conn:
        conn.execute(f"drop database if exists {TEST_DATABASE} with (force)")
        conn.execute(f"create database {TEST_DATABASE}")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("PGDATABASE", TEST_DATABASE)
        runner.setup()
        dbt = ["dbt", "parse", "--project-dir", "dbt", "--profiles-dir", "dbt"]
        subprocess.run(dbt, check=True)  # noqa: S603
        yield


@pytest.fixture
def db(database, tmp_path, monkeypatch):
    """An open connection to empty tables, with files published to tmp_path."""
    assert os.environ["PGDATABASE"] == TEST_DATABASE
    monkeypatch.setenv("PUBLISH_DIR", str(tmp_path))
    monkeypatch.setenv("HTTP_USER_AGENT", "test")
    with psycopg.connect(autocommit=True) as conn:
        conn.execute("truncate raw.events, raw.readings, raw.places, raw.metrics, raw.runs")
        yield conn
