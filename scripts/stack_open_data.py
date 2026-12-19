"""Stack open map data for the UoE area into public/data/stack/*.geojson.

Sources: Overture Maps (land_cover, land_use, land, water, infrastructure, segment, place)
         and OpenStreetMap via Overpass (trees, fences, parking, pitches, landuse, waterways).
Runs in GitHub Actions (open internet). Geometry is kept as published, only simplified to ~1.5 m.
"""
import json, os, subprocess, sys, time, urllib.request, urllib.parse
from shapely.geometry import shape, mapping, box
import shapely

# Match the expanded camera envelope so new data refreshes cover existing paths.
W, S, E, N = 35.270637, 0.517831, 35.342777, 0.610191
BBOX = f"{W},{S},{E},{N}"
OUT = "public/data/stack"
TMP = "/tmp/stack"
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)
CLIP = box(W, S, E, N)
summary = []

def note(msg): print(f"::notice::{msg}", flush=True); summary.append(msg)
def warn(msg): print(f"::warning::{msg}", flush=True); summary.append("WARN " + msg)

def pick(props, *keys):
    out = {}
    for k in keys:
        v = props.get(k)
        if isinstance(v, dict): v = v.get("primary")
        if v not in (None, "", []): out[k] = v
    return out

def write(name, feats):
    path = f"{OUT}/{name}.geojson"
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    note(f"{name}: {len(feats)} features, {os.path.getsize(path)//1024} KB")

def clean(geom, tol):
    g = shape(geom).intersection(CLIP)
    if g.is_empty: return None
    if tol: g = g.simplify(tol, preserve_topology=True)
    g = shapely.set_precision(g, 1e-6)
    return None if g.is_empty else mapping(g)

# ---------------- Overture ----------------
OV = {
    "land_cover": ("landcover", ("subtype",), 0.000015),
    "land_use":   ("landuse",   ("subtype", "class"), 0.000012),
    "land":       ("land",      ("subtype", "class"), 0.000012),
    "water":      ("water",     ("subtype", "class"), 0.000010),
    "infrastructure": ("infrastructure", ("subtype", "class"), 0.000005),
    "segment":    ("transport", ("subtype", "class", "subclass", "names"), 0.000004),
    "place":      ("places",    ("names", "categories"), 0),
}
for typ, (name, keys, tol) in OV.items():
    try:
        dst = f"{TMP}/{typ}.geojson"
        subprocess.run(["overturemaps", "download", f"--bbox={BBOX}", "-f", "geojson", f"--type={typ}", "-o", dst],
                       check=True, timeout=900)
        data = json.load(open(dst))
        feats = []
        for ft in data.get("features", []):
            g = clean(ft["geometry"], tol)
            if not g: continue
            p = pick(ft.get("properties", {}), *keys)
            if typ == "place":
                c = ft["properties"].get("categories") or {}
                p = {"name": (ft["properties"].get("names") or {}).get("primary", ""), "category": c.get("primary", "")}
            if typ == "segment":
                p = {"subtype": p.get("subtype"), "class": p.get("class"), "subclass": p.get("subclass"),
                     "name": (ft["properties"].get("names") or {}).get("primary", "")}
            feats.append({"type": "Feature", "properties": p, "geometry": g})
        write(name, feats)
        if feats:
            cnt = {}
            for f in feats:
                k = f["properties"].get("subtype") or f["properties"].get("class") or f["properties"].get("category") or "?"
                cnt[k] = cnt.get(k, 0) + 1
            note(f"{name} classes: " + ", ".join(f"{k}={v}" for k, v in sorted(cnt.items(), key=lambda x: -x[1])[:12]))
    except Exception as e:
        warn(f"overture {typ} failed: {str(e)[:160]}")

# ---------------- OSM via Overpass ----------------
bb = f"{S},{W},{N},{E}"
Q = f"""[out:json][timeout:120];
(
 node["natural"="tree"]({bb});
 way["natural"="tree_row"]({bb});
 way["barrier"~"fence|wall|hedge|retaining_wall|gate"]({bb});
 way["amenity"="parking"]({bb});
 way["leisure"]({bb});
 way["landuse"]({bb});
 way["natural"~"wood|scrub|water|wetland|grassland|bare_rock|sand"]({bb});
 way["waterway"]({bb});
 way["man_made"~"pier|bridge|embankment|wastewater_plant|water_tower|tower"]({bb});
 way["highway"~"track|path|footway|steps|cycleway|pedestrian|service|living_street|residential|unclassified|tertiary|secondary"]({bb});
);
out geom;"""
elems = None
for url in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://lz4.overpass-api.de/api/interpreter"):
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": Q}).encode(),
                                         headers={"User-Agent": "uoe-campus-maps/1.0"})
            elems = json.load(urllib.request.urlopen(req, timeout=180))["elements"]; break
        except Exception as e:
            warn(f"overpass {url} attempt {attempt}: {str(e)[:100]}"); time.sleep(8)
    if elems is not None: break

if elems is not None:
    trees, areas, lines, paths = [], [], [], []
    AREA_KEYS = ("landuse", "leisure", "amenity")
    for el in elems:
        t = el.get("tags", {})
        if el["type"] == "node":
            trees.append({"type": "Feature", "properties": {"kind": "tree"}, "geometry": {"type": "Point", "coordinates": [round(el["lon"], 6), round(el["lat"], 6)]}}); continue
        pts = [[round(p["lon"], 6), round(p["lat"], 6)] for p in el.get("geometry", [])]
        if len(pts) < 2: continue
        closed = pts[0] == pts[-1] and len(pts) >= 4
        is_area = closed and (any(k in t for k in AREA_KEYS) or t.get("natural") in ("wood", "scrub", "water", "wetland", "grassland", "bare_rock", "sand")) and "highway" not in t and "barrier" not in t
        props = {k: t[k] for k in ("landuse", "leisure", "amenity", "natural", "waterway", "barrier", "highway", "sport", "surface", "man_made", "name") if k in t}
        if is_area:
            g = clean({"type": "Polygon", "coordinates": [pts]}, 0.000008)
            if g: areas.append({"type": "Feature", "properties": props, "geometry": g})
        else:
            g = clean({"type": "LineString", "coordinates": pts}, 0.000004)
            if not g: continue
            (paths if "highway" in t else lines).append({"type": "Feature", "properties": props, "geometry": g})
    write("osm-trees", trees); write("osm-areas", areas); write("osm-lines", lines); write("osm-paths", paths)
else:
    warn("overpass unavailable: no OSM stack written")

open(os.environ.get("GITHUB_STEP_SUMMARY", "/dev/null"), "a").write("\n".join("- " + s for s in summary))
