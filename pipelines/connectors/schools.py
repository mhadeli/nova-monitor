"""Public schools: locations from NCES, results and state targets from Virginia's School Quality
Profiles. The two are matched by school division and name.
"""

import csv
import html
import re

import httpx

from pipelines.records import Place

LOCATIONS = (
    "https://nces.ed.gov/opengis/rest/services/K12_School_Locations"
    "/EDGE_ADMINDATA_PUBLICSCH_2425/MapServer/1/query"
)
STATE = "https://schoolquality.virginia.gov"
COUNTIES = "'51013','51059','51107','51153','51510','51600','51610','51683','51685'"
DIVISIONS = {
    "101": "alexandria-city",
    "7": "arlington-county",
    "29": "fairfax-county",
    "109": "falls-church-city",
    "53": "loudoun-county",
    "143": "manassas-city",
    "144": "manassas-park-city",
    "75": "prince-william-county",
}
MEASURES = {
    "English Reading Performance": "reading",
    "Mathematics Performance": "math",
    "Chronic Absenteeism": "absent",
}


def fetch(client: httpx.Client) -> dict:
    locations = client.get(
        LOCATIONS,
        params={
            "where": f"CNTY IN ({COUNTIES})",
            "outFields": "NCESSCH,LEA_NAME,SCH_NAME,LSTREET1,LCITY,LZIP,GSLO,GSHI,SCHOOL_LEVEL,"
            "SCHOOL_TYPE_TEXT,MEMBER",
            "outSR": 4326,
            "f": "geojson",
        },
    )
    results = client.post(
        f"{STATE}/download-data",
        data={
            "level": "schools",
            "divisions[]": list(DIVISIONS),
            "schools[]": "any",
            "type": "essa",
            "indicators[]": ["3", "4", "5"],
            "year": "current",
        },
        timeout=120,
    )
    pages = [
        client.get(f"{STATE}/divisions/{name}-public-schools", timeout=120)
        for name in DIVISIONS.values()
    ]
    for response in (locations, results, *pages):
        response.raise_for_status()
    return {
        "locations": locations.json()["features"],
        "results": results.text,
        "pages": {
            f"{name.replace('-', ' ').title()} Public Schools": page.text
            for name, page in zip(DIVISIONS.values(), pages, strict=True)
        },
    }


def parse(raw: dict) -> list[Place]:
    links = {
        (division, key(html.unescape(name))): url
        for division, page in raw["pages"].items()
        for url, name in re.findall(rf'href="({STATE}/schools/[^"]+)"[^>]*>([^<]+)', page)
    }
    results: dict[tuple, dict] = {}
    table = raw["results"][raw["results"].index("Year,") :]  # skip the title and date lines
    for row in csv.DictReader(table.splitlines()):
        if row["Subgroup"] == "All Students" and (name := MEASURES.get(row["Indicator"])):
            school = results.setdefault((row["Division"], key(row["School"])), {})
            school["year"] = int(row["Year"])
            school[name] = int(row["Current Year"])
            school[f"{name}_target"] = int(row["Annual Target"])

    places, matched = [], set()
    for feature in raw["locations"]:
        p = feature["properties"]
        school = (p["LEA_NAME"], key(p["SCH_NAME"]))
        if school in results:
            matched.add(school)
        elif p["SCHOOL_TYPE_TEXT"] != "Regular School":
            continue  # programs and centers that the state does not report on
        places.append(
            Place(
                id=f"schools:{p['NCESSCH']}",
                source_url=links.get(school, f"{STATE}/"),
                kind="school",
                name=p["SCH_NAME"],
                lon=feature["geometry"]["coordinates"][0],
                lat=feature["geometry"]["coordinates"][1],
                details={
                    "division": p["LEA_NAME"],
                    "address": f"{p['LSTREET1']}, {p['LCITY']} {p['LZIP']}",
                    "level": p["SCHOOL_LEVEL"],
                    "grades": f"{grade(p['GSLO'])} to {grade(p['GSHI'])}",
                    "students": p["MEMBER"] if p["MEMBER"] > 0 else None,
                    **results.get(school, {}),
                },
            )
        )
    if len(matched) < 0.9 * len(results):
        raise ValueError(f"only {len(matched)} of {len(results)} school results have a location")
    return places


def grade(code: str) -> str:
    return "K" if code == "KG" else code.lstrip("0")


def key(name: str) -> str:
    return re.sub(r"\bschool\b|[^a-z0-9]", "", name.lower())
