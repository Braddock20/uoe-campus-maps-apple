#!/usr/bin/env python3
"""Merge the traced satellite layers, simplify them and derive road centrelines.

The tracer writes one file per scope (campus = z19, town = z18). This script
merges them into the final layer files the map loads:

  public/data/traced/<class>.geojson       polygons (simplified)
  public/data/traced/<class>-lines.geojson centreline polylines (roads/paths)

Campus features win over town features inside the campus box, so the detailed
z19 tracing is not double-drawn.
"""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "traced")
CAMPUS_BBOX = (35.2995, 0.5705, 35.3115, 0.5840)
CLASSES = ("buildings", "roads", "footpaths", "vegetation", "bare", "water")
# Douglas-Peucker tolerance in metres, per class
SIMPLIFY_M = {
    "buildings": 0.8,
    "roads": 1.2,
    "footpaths": 1.0,
    "vegetation": 14.0,
    "bare": 3.0,
    "water": 2.0,
}

M_PER_DEG_LAT = 111320.0
# minimum polygon area in m2, per class (keeps the payload small)
MIN_AREA_M2 = {
    "vegetation": 1500.0,
    "bare": 900.0,
}


def load(name):
    path = os.path.join(OUT, name + ".geojson")
    if not os.path.exists(path):
        return []
    with open(path) as fh:
        return json.load(fh).get("features", [])


def inside_campus(feat):
    g = feat.get("geometry") or {}
    pts = []
    if g.get("type") == "Polygon":
        for ring in g.get("coordinates", []):
            pts.extend(ring)
    elif g.get("type") == "LineString":
        pts.extend(g.get("coordinates", []))
    if not pts:
        return False
    w, s, e, n = CAMPUS_BBOX
    return any(w <= p[0] <= e and s <= p[1] <= n for p in pts)


def perp_dist(p, a, b):
    (px, py), (ax, ay), (bx, by) = p, a, b
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def douglas_peucker(pts, eps):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        best, best_k = -1.0, -1
        for k in range(i + 1, j):
            d = perp_dist(pts[k], pts[i], pts[j])
            if d > best:
                best, best_k = d, k
        if best > eps:
            keep[best_k] = True
            stack.append((i, best_k))
            stack.append((best_k, j))
    return [p for p, k in zip(pts, keep) if k]


def simplify_feature(feat, cls):
    g = feat.get("geometry") or {}
    if g.get("type") != "Polygon":
        return feat
    lat0 = sum(p[1] for p in g["coordinates"][0]) / max(1, len(g["coordinates"][0]))
    sx = math.cos(math.radians(lat0)) * M_PER_DEG_LAT
    sy = M_PER_DEG_LAT
    eps = SIMPLIFY_M.get(cls, 1.0)
    rings = []
    for ri, ring in enumerate(g["coordinates"]):
        pts = [(p[0] * sx, p[1] * sy) for p in ring[:-1]]
        if ri > 0:
            # interior rings: drop speckle holes, keep real ones
            a = 0.0
            for i in range(len(pts)):
                x1, y1 = pts[i]
                x2, y2 = pts[(i + 1) % len(pts)]
                a += x1 * y2 - x2 * y1
            if abs(a) / 2.0 < 220.0:
                continue
        if len(pts) < 4:
            rings.append(ring)
            continue
        simp = douglas_peucker(pts, eps)
        out = [[round(x / sx, 6), round(y / sy, 6)] for x, y in simp]
        if out[0] != out[-1]:
            out.append(out[0])
        rings.append(out)
    feat = dict(feat)
    feat["geometry"] = {"type": "Polygon", "coordinates": rings}
    return feat


def ring_points(feat):
    g = feat.get("geometry") or {}
    if g.get("type") != "Polygon":
        return None
    ring = g["coordinates"][0]
    if len(ring) < 4:
        return None
    lat0 = sum(p[1] for p in ring) / len(ring)
    sx = math.cos(math.radians(lat0)) * M_PER_DEG_LAT
    sy = M_PER_DEG_LAT
    return [(p[0] * sx, p[1] * sy) for p in ring[:-1]], sx, sy


def centreline(feat, samples=14, max_len_m=400.0, min_elong=2.5):
    """Median cross-section midline of a ribbon polygon, in lon/lat.

    Only ribbon-like polygons get a centreline: a blob or a field-texture
    patch would otherwise turn into a long straight line across the map.
    """
    r = ring_points(feat)
    if not r:
        return None
    pts, sx, sy = r
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cy = sum(p[1] for p in pts) / n
    sxx = sum((p[0] - cx) ** 2 for p in pts)
    syy = sum((p[1] - cy) ** 2 for p in pts)
    sxy = sum((p[0] - cx) * (p[1] - cy) for p in pts)
    theta = 0.5 * math.atan2(2 * sxy, sxx - syy)
    ax = (math.cos(theta), math.sin(theta))
    proj = []
    for p in pts:
        dx, dy = p[0] - cx, p[1] - cy
        proj.append(dx * ax[0] + dy * ax[1])
    lo, hi = min(proj), max(proj)
    if hi - lo < 1e-6:
        return None
    cross = []
    for p in pts:
        dx, dy = p[0] - cx, p[1] - cy
        cross.append(-dx * ax[1] + dy * ax[0])
    elong = (hi - lo) / max(1e-6, (max(cross) - min(cross)))
    if elong < min_elong:
        return None
    out = []
    step = (hi - lo) / samples
    for k in range(samples + 1):
        a = lo + k * step
        b = a + step
        sel = []
        for p, t in zip(pts, proj):
            if a <= t <= b or (k == samples and t >= hi - 1e-9):
                sel.append(p)
        if not sel:
            continue
        vals = []
        for p in sel:
            dx, dy = p[0] - cx, p[1] - cy
            vals.append(-dx * ax[1] + dy * ax[0])
        vals.sort()
        mid = vals[len(vals) // 2]
        mx = cx + ax[0] * (a + step / 2.0) - ax[1] * mid
        my = cy + ax[1] * (a + step / 2.0) + ax[0] * mid
        out.append([round(mx / sx, 6), round(my / sy, 6)])
    if len(out) < 2:
        return None
    length = 0.0
    for i in range(1, len(out)):
        dx = (out[i][0] - out[i - 1][0]) * sx
        dy = (out[i][1] - out[i - 1][1]) * sy
        length += math.hypot(dx, dy)
    if length < 4.0 or length > max_len_m:
        return None
    return out


def main():
    campus = {c: load("campus-" + c) for c in CLASSES}
    town = {c: load("town-" + c) for c in CLASSES}
    for c in CLASSES:
        min_area = MIN_AREA_M2.get(c, 0.0)
        feats = [simplify_feature(f, c) for f in campus[c]
                 if (f.get("properties") or {}).get("area_m2", 0) >= min_area]
        kept = 0
        for f in town[c]:
            if inside_campus(f):
                continue
            if (f.get("properties") or {}).get("area_m2", 0) < min_area:
                continue
            feats.append(simplify_feature(f, c))
            kept += 1
        path = os.path.join(OUT, c + ".geojson")
        with open(path, "w") as fh:
            json.dump({"type": "FeatureCollection", "features": feats}, fh,
                      separators=(",", ":"))
        print("%-10s %5d features (%d campus + %d town)  %d KB" % (
            c, len(feats), len(campus[c]), kept, os.path.getsize(path) // 1024))
        if c in ("roads", "footpaths"):
            lines = []
            max_len = 400.0 if c == "roads" else 200.0
            for f in feats:
                if c == "footpaths" and not (15.0 <= (f.get("properties") or {}).get("area_m2", 0) <= 400.0):
                    continue
                cl = centreline(f, max_len_m=max_len)
                if not cl:
                    continue
                lines.append({"type": "Feature",
                              "properties": dict(f.get("properties") or {}),
                              "geometry": {"type": "LineString", "coordinates": cl}})
            lpath = os.path.join(OUT, c + "-lines.geojson")
            with open(lpath, "w") as fh:
                json.dump({"type": "FeatureCollection", "features": lines}, fh,
                          separators=(",", ":"))
            print("%-10s %5d centrelines  %d KB" % (
                c + "-lines", len(lines), os.path.getsize(lpath) // 1024))


if __name__ == "__main__":
    main()
