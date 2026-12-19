#!/usr/bin/env python3
"""Harvest OpenStreetMap data for the expanded neighborhood bounds around UoE main campus.
Uses the official OSM API (api.openstreetmap.org/api/0.6/map) in a tiled grid so no
single request exceeds the 50k-node limit. Handles 400 "too many nodes" by subdividing.
Output: chunks/*.osm  (raw XML per chunk)
"""
import os, sys, time, urllib.request, urllib.error, json

LAT0, LON0 = 0.517831, 35.270637   # SW corner of the camera/data bounds
LAT1, LON1 = 0.610191, 35.342777   # NE corner
NX = NY = 6
UA = "uoe-campus-maps/2.0 (campus data harvest; contact via github Braddock20/uoe-campus-maps)"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data-cache", "chunks")

def bbox_of(i, j):
    lon_a = LON0 + (LON1-LON0)*i/NX
    lon_b = LON0 + (LON1-LON0)*(i+1)/NX
    lat_a = LAT0 + (LAT1-LAT0)*j/NY
    lat_b = LAT0 + (LAT1-LAT0)*(j+1)/NY
    return (lat_a, lon_a, lat_b, lon_b)

def fetch(bbox, out):
    s, w, n, e = bbox
    url = f"https://api.openstreetmap.org/api/0.6/map?bbox={w:.6f},{s:.6f},{e:.6f},{n:.6f}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    open(out, "wb").write(data)
    return len(data)

def fetch_recursive(bbox, out, depth=0):
    try:
        n = fetch(bbox, out)
        return n
    except urllib.error.HTTPError as e:
        if e.code == 400 and depth < 3:
            s, w, n_, e_ = bbox
            mlat, mlon = (s+n_)/2, (w+e_)/2
            total = 0
            for q in [(s, w, mlat, mlon), (s, mlon, mlat, e_), (mlat, w, n_, mlon), (mlat, mlon, n_, e_)]:
                total += fetch_recursive(q, out.replace(".osm", f"_s{depth}{hash(q)%9999}.osm"), depth+1)
            return total
        raise

os.makedirs(OUT, exist_ok=True)
manifest = {}
for j in range(NY):
    for i in range(NX):
        bb = bbox_of(i, j)
        name = f"{OUT}/c_{i}_{j}.osm"
        if os.path.exists(name) and os.path.getsize(name) > 500:
            manifest[f"{i}_{j}"] = os.path.getsize(name)
            continue
        try:
            size = fetch_recursive(bb, name)
            manifest[f"{i}_{j}"] = size
            print(f"chunk {i},{j} ok {size} bytes", flush=True)
        except Exception as e:
            print(f"chunk {i},{j} FAILED {e}", flush=True)
        time.sleep(0.35)
json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)
print("DONE chunks:", len(manifest), flush=True)
