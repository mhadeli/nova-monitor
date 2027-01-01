"""Fairfax County: requests to rezone land or build something special, from the last year."""

from datetime import UTC, datetime, timedelta

import httpx

from pipelines.records import Event

URL = (
    "https://services1.arcgis.com/ioennV6PpG5Xodq0/arcgis/rest/services"
    "/PLUS_Zoning_Applications/FeatureServer/0/query"
)
# Left out: special permits and variances, which are mostly porches and fences.
KINDS = {
    "Rezoning": "Rezoning",
    "Special Exception and Special Exception Amendment": "Special exception",
}
STATUSES = {
    "In Review": "In review",
    "PC Action": "At the Planning Commission",
    "BOS Action": "At the Board of Supervisors",
}
# No applicants: some of them are private people.
FIELDS = "RECORDID,APPTYPEALIAS,ACCEPTED_DATE,LINK_URL,RECORD_STATUS,WORK_DESCRIPTION"


def fetch(client: httpx.Client) -> dict:
    kinds = ",".join(f"'{kind}'" for kind in KINDS)
    since = datetime.now(UTC).date() - timedelta(days=365)
    params = {
        "where": f"APPTYPEALIAS IN ({kinds}) AND ACCEPTED_DATE > DATE '{since}'",
        "outFields": FIELDS,
        "outSR": 4326,
        "geometryPrecision": 5,
        "f": "geojson",
    }
    return client.get(URL, params=params).raise_for_status().json()


def parse(raw: dict) -> list[Event]:
    return [
        Event(
            id=f"fairfax_zoning:{p['RECORDID']}",
            source_url=p["LINK_URL"],
            category="development",
            title=" ".join((p["WORK_DESCRIPTION"] or KINDS[p["APPTYPEALIAS"]]).split()),
            severity="unknown",
            geometry=feature["geometry"],
            area_ids=["51059"],
            observed_at=datetime.fromtimestamp(p["ACCEPTED_DATE"] / 1000, UTC),
            expires_at=None,
            raw={
                "kind": KINDS[p["APPTYPEALIAS"]],
                "status": STATUSES.get(p["RECORD_STATUS"], p["RECORD_STATUS"]),
            },
        )
        for feature in raw["features"]
        if (p := feature["properties"])["RECORD_STATUS"] != "Withdrawn" and feature["geometry"]
    ]
