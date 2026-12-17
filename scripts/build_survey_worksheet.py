#!/usr/bin/env python3
"""
Build the field-survey worksheet from the datasets in public/data/.

The worksheet is the data-collection workflow for the parts of the map that
OpenStreetMap does not have yet. Every row is a real element that exists in
the data with a real coordinate - nothing is invented. The surveyor fills in
the columns that OpenStreetMap is missing.

Usage:
    python3 scripts/build_survey_worksheet.py
"""
from __future__ import annotations

import csv
import json
import os

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "data")
OUT = os.path.join(DATA, "survey-worksheet.csv")

HEADER = [
    "row", "kind", "osm_id", "current_label", "category", "latitude", "longitude",
    "name_to_record", "address_to_record", "phone_to_record", "opening_hours_to_record",
    "entrance_lat", "entrance_lon", "notes"
]


def read_json(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as fh:
        return json.load(fh)


def read_geojson(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as fh:
        return json.load(fh)


def main():
    pois = read_json("pois.json").get("pois", [])
    units = read_json("campus-units.json").get("units", [])
    buildings = read_geojson("campus-buildings.geojson").get("features", [])
    paths = read_geojson("campus-paths.geojson").get("features", [])

    rows = []
    n = 0

    def add(**kw):
        nonlocal n
        n += 1
        row = {h: "" for h in HEADER}
        row["row"] = str(n)
        row.update(kw)
        rows.append(row)

    # 1. campus buildings: geometry is known, the name and the entrance are not
    for f in buildings:
        p = f.get("properties", {})
        if not p.get("campus"):
            continue
        coords = f["geometry"]["coordinates"][0]
        lon = sum(c[0] for c in coords) / len(coords)
        lat = sum(c[1] for c in coords) / len(coords)
        add(kind="campus_building", osm_id=f"{p.get('osm_type','way')}/{p.get('osm_id','')}",
            current_label=p.get("building", "yes"), category="Campus",
            latitude=f"{lat:.6f}", longitude=f"{lon:.6f}",
            name_to_record="", notes="Building footprint already mapped in OSM. Record the official name and the main entrance coordinate.")

    # 2. points of interest with no name in OSM
    for p in pois:
        if p.get("name"):
            continue
        add(kind="unnamed_poi", osm_id=f"{p.get('osm_type','node')}/{p.get('osm_id','')}",
            current_label=p.get("label", ""), category=p.get("category", ""),
            latitude=f"{p['lat']:.6f}", longitude=f"{p['lon']:.6f}",
            name_to_record="", notes="Classified in OSM but unnamed. Record the real name and the street address.")

    # 3. named points of interest that still need contact details and hours
    for p in pois:
        if not p.get("name"):
            continue
        if p.get("address") and p.get("opening_hours"):
            continue
        add(kind="poi_details", osm_id=f"{p.get('osm_type','node')}/{p.get('osm_id','')}",
            current_label=p.get("name", ""), category=p.get("category", ""),
            latitude=f"{p['lat']:.6f}", longitude=f"{p['lon']:.6f}",
            address_to_record=p.get("address", ""),
            phone_to_record=p.get("phone", ""),
            opening_hours_to_record=p.get("opening_hours", ""),
            notes="Name and position are known. Fill in the address, phone and opening hours.")

    # 4. pedestrian ways on campus: confirm they are actually walkable
    for f in paths:
        p = f.get("properties", {})
        if not p.get("campus"):
            continue
        coords = f["geometry"]["coordinates"]
        lon = sum(c[0] for c in coords) / len(coords)
        lat = sum(c[1] for c in coords) / len(coords)
        add(kind="footpath", osm_id=f"way/{p.get('osm_id','')}",
            current_label=p.get("highway", "") + (" " + p.get("name", "") if p.get("name") else ""),
            category="Campus", latitude=f"{lat:.6f}", longitude=f"{lon:.6f}",
            notes="Mapped footway. Confirm it is open to students and note any gate or step-free access issues.")

    # 5. official academic units: the name is authoritative, the position is not
    for u in units:
        loc = u.get("location")
        add(kind="academic_unit", osm_id=u.get("id", ""),
            current_label=u.get("name", ""),
            category=u.get("level", ""),
            latitude=f"{loc[1]:.6f}" if loc else "",
            longitude=f"{loc[0]:.6f}" if loc else "",
            name_to_record="", notes="Official unit published by the University of Eldoret. Record which building houses it.")

    with open(OUT, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=HEADER)
        w.writeheader()
        for r in rows:
            w.writerow(r)

    counts = {}
    for r in rows:
        counts[r["kind"]] = counts.get(r["kind"], 0) + 1
    print(f"wrote {OUT} with {len(rows)} rows")
    for k, v in sorted(counts.items()):
        print(f"  {k:16s} {v}")


if __name__ == "__main__":
    main()
