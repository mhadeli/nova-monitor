"""National Weather Service: active alerts in Virginia."""

import httpx

from pipelines.records import Event

URL = "https://api.weather.gov/alerts/active"


def fetch(client: httpx.Client) -> dict:
    response = client.get(URL, params={"area": "VA", "status": "actual"})
    response.raise_for_status()
    return response.json()


def parse(raw: dict) -> list[Event]:
    return [
        Event(
            id=f"nws:{p['id']}",
            source_url=p["@id"],
            category="weather",
            title=p["event"],
            severity=p["severity"].lower(),
            geometry=feature["geometry"],
            # SAME codes are county FIPS codes with a leading digit. They are always present,
            # while the geometry is missing for alerts issued by county or zone.
            area_ids=[code[1:] for code in p["geocode"]["SAME"]],
            observed_at=p["sent"],
            expires_at=p["ends"] or p["expires"],
            raw=p,
        )
        for feature in raw["features"]
        if (p := feature["properties"])["messageType"] != "Cancel"
    ]
