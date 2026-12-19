#!/usr/bin/env python3
"""Trace vector layers straight from the satellite raster (Esri World Imagery).

The Hybrid basemap in this app is "satellite + vector overlays". Those overlays
were incomplete because the vector data came from OpenStreetMap / Overture, which
barely covers Eldoret. This script closes the gap by tracing the same satellite
tiles the map renders: it downloads the imagery, segments it, and vectorises the
result into GeoJSON layers that are mounted on the Hybrid basemap.

Traced classes: buildings, roads, footpaths, vegetation, bare, water.

Only numpy + opencv are required (no GDAL, no scikit-image, no shapely).

Usage:
  python3 scripts/trace_satellite.py --scope campus --zoom 19
  python3 scripts/trace_satellite.py --scope town   --zoom 18
  python3 scripts/trace_satellite.py --scope all
"""
import argparse
import concurrent.futures as cf
import json
import math
import os
import time
import urllib.request

import cv2
import numpy as np

TILE_URL = ("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery"
            "/MapServer/tile/{z}/{y}/{x}")
TILE = 256
CACHE = os.environ.get("UOE_TILE_CACHE", "/workspace/.tmp/tiles")
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       "public", "data", "traced")

SCOPES = {
    # Main campus + immediate surroundings, traced at 0.3 m/px.
    "campus": (35.2995, 0.5705, 35.3115, 0.5840),
    # Expanded camera envelope, traced at 0.6 m/px.
    "town": (35.270637, 0.517831, 35.342777, 0.610191),
}

CLASSES = ("buildings", "roads", "footpaths", "vegetation", "bare", "water")


def note(msg):
    print("::notice::" + str(msg)[:600], flush=True)


def warn(msg):
    print("::warning::" + str(msg)[:600], flush=True)


def deg2tile(lon, lat, z):
    n = 2.0 ** z
    x = int((lon + 180.0) / 360.0 * n)
    r = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(r)) / math.pi) / 2.0 * n)
    return x, y


def tile2deg(x, y, z):
    n = 2.0 ** z
    lon = x / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    return lon, lat


def fetch_tile(z, x, y, retries=3):
    """Returns a decoded BGR tile or None. Cached on disk under CACHE."""
    path = os.path.join(CACHE, "%d_%d_%d.jpg" % (z, x, y))
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        img = cv2.imread(path)
        if img is not None:
            return img
    url = TILE_URL.format(z=z, x=x, y=y)
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "uoe-tracer/1.0"})
            data = urllib.request.urlopen(req, timeout=30).read()
            if len(data) < 1000:
                break
            os.makedirs(CACHE, exist_ok=True)
            with open(path, "wb") as fh:
                fh.write(data)
            img = cv2.imread(path)
            if img is not None:
                return img
            break
        except Exception:
            time.sleep(0.6 * (attempt + 1))
    return None


class Grid:
    """Tile grid for a bbox at a zoom, plus the pixel -> lonlat transform."""

    def __init__(self, bbox, z):
        w, s, e, n = bbox
        self.z = z
        self.x0, self.y0 = deg2tile(w, n, z)
        self.x1, self.y1 = deg2tile(e, s, z)
        self.cols = self.x1 - self.x0 + 1
        self.rows = self.y1 - self.y0 + 1
        lon0, lat0 = tile2deg(self.x0, self.y0, z)
        lon1, lat1 = tile2deg(self.x1 + 1, self.y1 + 1, z)
        self.bbox = (lon0, lat0, lon1, lat1)

    def tiles(self):
        for x in range(self.x0, self.x1 + 1):
            for y in range(self.y0, self.y1 + 1):
                yield x, y

    def px_to_lonlat(self, px, py):
        lon = self.bbox[0] + px * (self.bbox[2] - self.bbox[0]) / (self.cols * TILE)
        lat = self.bbox[1] + py * (self.bbox[3] - self.bbox[1]) / (self.rows * TILE)
        return lon, lat


def mpp_for(bbox, z):
    lat = (bbox[1] + bbox[3]) / 2.0
    return 156543.03392 * math.cos(math.radians(lat)) / (2.0 ** z)


def segment(img):
    """Colour segmentation of the satellite crop.

    Returns boolean masks: veg, roof, grey, tan, bare, redbrown, water, shadow.
    """
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    _, s, v = cv2.split(hsv)
    b, g, r = cv2.split(img)
    ri, gi, bi, si, vi = (r.astype(np.int16), g.astype(np.int16), b.astype(np.int16),
                          s.astype(np.int16), v.astype(np.int16))

    veg = (gi > ri + 4) & (gi > bi + 4) & (vi > 28)
    water = (bi > ri + 18) & (bi > gi + 8) & (vi < 190) & (~veg)
    redbrown = (ri > gi + 14) & (ri > bi + 22) & (vi > 45) & (~veg) & (~water)
    tan = (vi > 105) & (ri > bi + 12) & (ri > gi + 4) & (~veg) & (~water) & (~redbrown)
    grey = (si < 55) & (vi > 48) & (vi < 205) & (abs(ri - gi) < 22) & (abs(gi - bi) < 22) & (~veg)
    shadow = (vi <= 48) & (~veg) & (~water)

    bare = (redbrown | tan | grey) & (~shadow)
    roof = (redbrown & (vi > 62)) | (grey & (vi > 58) & (vi < 200) & (ri > bi - 6))
    return dict(veg=veg, roof=roof, grey=grey, tan=tan, bare=bare,
                redbrown=redbrown, water=water, shadow=shadow, value=vi)


def erode(mask, r):
    if r <= 0:
        return mask
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    return cv2.erode(mask.astype(np.uint8), k) > 0


def dilate(mask, r):
    if r <= 0:
        return mask
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    return cv2.dilate(mask.astype(np.uint8), k) > 0

def thin(mask):
    """Zhang-Suen skeletonisation (vectorised numpy)."""
    img = (mask.astype(np.uint8)).copy()
    changed = True
    it = 0
    while changed and it < 60:
        changed = False
        for step in (0, 1):
            p = np.pad(img, 1)
            p2 = p[:-2, 1:-1]; p3 = p[:-2, 2:]; p4 = p[1:-1, 2:]
            p5 = p[2:, 2:]; p6 = p[2:, 1:-1]; p7 = p[2:, :-2]
            p8 = p[1:-1, :-2]; p9 = p[:-2, :-2]
            b = (p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9)
            seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            a = np.zeros_like(b)
            for i in range(8):
                a += ((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8)
            if step == 0:
                cond = (img == 1) & (b >= 2) & (b <= 6) & (a == 1) & \
                       ((p2 * p4 * p6) == 0) & ((p4 * p6 * p8) == 0)
            else:
                cond = (img == 1) & (b >= 2) & (b <= 6) & (a == 1) & \
                       ((p2 * p4 * p8) == 0) & ((p2 * p6 * p8) == 0)
            if cond.any():
                img[cond] = 0
                changed = True
        it += 1
    return img > 0


def skeleton_to_lines(skel):
    """Traces a 1-px skeleton into polylines (pixel coordinate lists)."""
    pts = np.argwhere(skel)
    if len(pts) == 0:
        return []
    index = {}
    for i, (y, x) in enumerate(pts):
        index[(int(y), int(x))] = i
    nbrs = {}
    for (y, x), i in index.items():
        nb = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                j = index.get((y + dy, x + dx))
                if j is not None:
                    nb.append(j)
        nbrs[i] = nb
    degree = {i: len(v) for i, v in nbrs.items()}
    used = set()
    lines = []

    def walk(start, first):
        path = [start, first]
        used.add((start, first))
        used.add((first, start))
        prev, cur = start, first
        while True:
            if degree[cur] != 2:
                break
            nxt = None
            for c in nbrs[cur]:
                if c != prev and (cur, c) not in used:
                    nxt = c
                    break
            if nxt is None:
                break
            used.add((cur, nxt))
            used.add((nxt, cur))
            path.append(nxt)
            prev, cur = cur, nxt
            if len(path) > 40000:
                break
        return path

    for e in [i for i in degree if degree[i] == 1]:
        for n in nbrs[e]:
            if (e, n) not in used:
                path = walk(e, n)
                if len(path) >= 2:
                    lines.append(path)
    for r in [i for i in degree if nbrs.get(i)]:
        if all((i, n) in used for n in nbrs[i]):
            continue
        n = nbrs[r][0]
        if (r, n) not in used:
            path = walk(r, n)
            if len(path) >= 2:
                lines.append(path)
    return [np.array([[pts[p][1], pts[p][0]] for p in path], np.float32) for path in lines]


def simplify(points, eps):
    if len(points) < 3:
        return points
    out = cv2.approxPolyDP(points.reshape(-1, 1, 2), eps, False)
    return out.reshape(-1, 2).astype(np.float32)


def ring_from(pts, grid, mpp):
    ring = []
    for px, py in pts:
        lon, lat = grid.px_to_lonlat(float(px), float(py))
        ring.append([round(lon, 6), round(lat, 6)])
    if len(ring) >= 3 and ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def clean_mask(mask, mpp):
    """Close pinholes, drop speckle, remove tiny blobs."""
    m = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE,
                         cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN,
                         cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    num, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    min_px = max(6, int(45.0 / (mpp * mpp)))
    keep = np.zeros_like(m)
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] >= min_px:
            keep[lab == i] = 1
    return keep > 0


def directional_open(mask, length):
    """Keeps only elongated structures (a ribbon survives a straight opening;
    rings and blobs do not)."""
    L = max(3, int(length))
    if L % 2 == 0:
        L += 1
    m = mask.astype(np.uint8)
    out = np.zeros_like(m)
    base = cv2.getStructuringElement(cv2.MORPH_RECT, (L, 1))
    for ang in (0, 45, 90, 135):
        k = base
        if ang:
            M = cv2.getRotationMatrix2D((L / 2.0, L / 2.0), ang, 1.0)
            k = cv2.warpAffine(base, M, (L, L), flags=cv2.INTER_NEAREST)
            k = (k > 0).astype(np.uint8)
        out |= cv2.morphologyEx(m, cv2.MORPH_OPEN, k)
    return out > 0


def bare_centerlines(mask, grid, mpp, min_len_m=12.0, max_w_m=26.0,
                     road_w_m=3.6):
    """Centreline extraction for roads and footpaths.

    1. The bare-earth surface (dirt roads, sand tracks, yards, ploughed fields)
       is cleaned of speckle.
    2. Only corridors narrower than ~10 m are candidates; fat areas (fields,
       car parks) are dropped by the distance transform.
    3. A directional morphological opening keeps the elongated ribbons and
       discards rings and blobs.
    4. The survivors are skeletonised into centrelines, split where the
       surface widens past max_w_m, and measured for width.
    """
    mask = clean_mask(mask, mpp)
    if not mask.any():
        return []
    dist = cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, 3)
    narrow = ((dist < (5.0 / mpp)) & mask).astype(np.uint8)
    narrow = cv2.morphologyEx(narrow, cv2.MORPH_CLOSE,
                              cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    narrow = directional_open(narrow, max(7, int(round(4.0 / mpp))))
    num, lab, stats, _ = cv2.connectedComponentsWithStats(narrow, 8)
    keep = np.zeros_like(narrow)
    min_px = max(6, int(55.0 / (mpp * mpp)))
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] >= min_px:
            keep[lab == i] = 1
    if not keep.any():
        return []
    skel = thin(keep > 0)
    paths = skeleton_to_lines(skel)
    out = []
    for path in paths:
        ys = np.clip(path[:, 1].astype(int), 0, dist.shape[0] - 1)
        xs = np.clip(path[:, 0].astype(int), 0, dist.shape[1] - 1)
        widths = 2.0 * dist[ys, xs] * mpp
        keep_run = (widths >= 0.9) & (widths <= max_w_m)
        runs = []
        cur = []
        for i, ok in enumerate(keep_run):
            if ok:
                cur.append(path[i])
            elif cur:
                runs.append(np.array(cur, np.float32))
                cur = []
        if cur:
            runs.append(np.array(cur, np.float32))
        for run in runs:
            if len(run) < 2:
                continue
            d = np.diff(run, axis=0)
            length_m = float(np.sum(np.hypot(d[:, 0], d[:, 1]))) * mpp
            if length_m < min_len_m:
                continue
            gap = float(np.hypot(*(run[-1] - run[0]))) * mpp
            if gap < 25.0 and length_m > 2.0 * gap:
                continue
            s = simplify(run, max(0.8, mpp * 1.1))
            if len(s) < 2:
                continue
            ys = np.clip(s[:, 1].astype(int), 0, dist.shape[0] - 1)
            xs = np.clip(s[:, 0].astype(int), 0, dist.shape[1] - 1)
            w_m = float(np.median(2.0 * dist[ys, xs]) * mpp)
            coords = []
            for px, py in s:
                lon, lat = grid.px_to_lonlat(float(px), float(py))
                coords.append([round(lon, 6), round(lat, 6)])
            cls = "road" if w_m >= road_w_m else "footpath"
            out.append({"type": "Feature",
                        "properties": {"class": cls, "length_m": round(length_m, 1),
                                       "width_m": round(w_m, 2),
                                       "source": "satellite-trace"},
                        "geometry": {"type": "LineString", "coordinates": coords}})
    return out

def shape_stats(comp, contour):
    """Solidity / elongation / rectangularity of a component."""
    area = float(comp.sum())
    hull = cv2.convexHull(contour)
    hull_area = float(cv2.contourArea(hull))
    _rect = cv2.minAreaRect(contour)
    w, h = float(_rect[1][0]), float(_rect[1][1])
    rect_area = max(1e-6, w * h)
    solidity = area / hull_area if hull_area > 0 else 0.0
    aspect = (max(w, h) / max(1e-6, min(w, h))) if min(w, h) > 0 else 99.0
    rect = area / rect_area
    return solidity, aspect, rect


def mask_to_polygons(mask, grid, mpp, min_area_m2, max_area_m2=None, props=None,
                      min_solidity=0.0, max_aspect=99.0, min_rect=0.0):
    """Connected components -> simplified polygons (with holes)."""
    num, lab, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    feats = []
    min_px = max(4, int(min_area_m2 / (mpp * mpp)))
    max_px = 10 ** 9 if max_area_m2 is None else int(max_area_m2 / (mpp * mpp))
    for i in range(1, num):
        area = stats[i, cv2.CC_STAT_AREA]
        if area < min_px or area > max_px:
            continue
        comp = (lab == i).astype(np.uint8)
        contours, hier = cv2.findContours(comp, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
        if not contours or hier is None:
            continue
        hier = hier[0]
        for ci, cnt in enumerate(contours):
            if hier[ci][3] != -1 or len(cnt) < 3:
                continue
            approx = cv2.approxPolyDP(cnt, max(0.6, mpp * 0.9), True)
            if len(approx) < 3:
                continue
            if abs(cv2.contourArea(approx)) * (mpp * mpp) < min_area_m2:
                continue
            solidity, aspect, rect = shape_stats(comp, cnt)
            if solidity < min_solidity or aspect > max_aspect or rect < min_rect:
                continue
            ring = ring_from(approx.reshape(-1, 2), grid, mpp)
            if len(ring) < 4:
                continue
            holes = []
            child = hier[ci][2]
            while child != -1:
                hc = contours[child]
                if len(hc) >= 3:
                    hp = cv2.approxPolyDP(hc, max(0.6, mpp * 0.9), True).reshape(-1, 2)
                    if len(hp) >= 3:
                        hr = ring_from(hp, grid, mpp)
                        if len(hr) >= 4:
                            holes.append(hr)
                child = hier[child][0]
            p = dict(props or {})
            p["area_m2"] = round(float(area) * mpp * mpp, 1)
            feats.append({"type": "Feature", "properties": p,
                          "geometry": {"type": "Polygon",
                                       "coordinates": [ring] + holes}})
    return feats


def trace_block(img, grid, mpp):
    """Traces one block of pixels into per-class feature lists.

    Buildings  - roof colour mask refined by watershed, filtered by shape.
    Roads      - mid-value (V 85-155) non-green surfaces that are narrow and
                 elongated; width decides road vs footpath.
    Bare earth - remaining soil (fields, yards, car parks).
    Vegetation - green.
    """
    h, w = img.shape[:2]
    masks = segment(img)
    veg = masks["veg"]
    water = masks["water"]
    roof = masks["roof"] & (~veg) & (~water)
    vch = masks["value"]

    # ---- buildings: seed with an erosion, refine with watershed ----------
    seed_r = max(2, int(round(2.2 / mpp)))
    core = erode(roof, seed_r)
    num, lab, stats, _ = cv2.connectedComponentsWithStats(core.astype(np.uint8), 8)
    markers = np.zeros((h, w), np.int32)
    markers[(~veg) & (~water) & (~roof)] = 1
    markers[veg] = 2
    markers[water] = 3
    nid = 4
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] < 4:
            continue
        markers[lab == i] = nid
        nid += 1
    if nid > 4:
        cv2.watershed(img, markers)
    bmask = np.zeros((h, w), np.uint8)
    for i in range(4, nid):
        bmask[markers == i] = 1
    bmask = (bmask > 0) & roof
    bmask = cv2.morphologyEx(bmask.astype(np.uint8), cv2.MORPH_OPEN,
                              cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))) > 0
    buildings = mask_to_polygons(bmask, grid, mpp, 15.0, 6000.0,
                                  {"class": "building", "source": "satellite-trace"},
                                  min_solidity=0.42, max_aspect=9.0, min_rect=0.32)

    # halo around every building so the soil mask keeps no roof fringe
    halo = cv2.dilate(bmask.astype(np.uint8),
                      cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) > 0

    def poly_of(cnt, area_m2, props):
        approx = cv2.approxPolyDP(cnt, max(0.6, mpp * 0.9), True)
        ring = ring_from(approx.reshape(-1, 2), grid, mpp)
        if len(ring) < 4:
            return None
        p = dict(props)
        p["area_m2"] = round(area_m2, 1)
        return {"type": "Feature", "properties": p,
                "geometry": {"type": "Polygon", "coordinates": [ring]}}

    # ---- roads and footpaths ---------------------------------------------
    surf = ((~veg) & (~water) & (vch >= 95) & (vch <= 160)).astype(np.uint8)
    surf = cv2.morphologyEx(surf, cv2.MORPH_CLOSE,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    surf = cv2.morphologyEx(surf, cv2.MORPH_OPEN,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    surf = (surf > 0) & (~halo)
    sdist = cv2.distanceTransform(surf.astype(np.uint8), cv2.DIST_L2, 3)
    num, lab, stats, _ = cv2.connectedComponentsWithStats(surf.astype(np.uint8), 8)
    roads, footpaths = [], []
    linear_mask = np.zeros((h, w), np.uint8)
    ring_px = max(5, int(round(12.0 / mpp)))
    ring_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ring_px + 1,) * 2)
    min_comp_px = max(6, int(30.0 / (mpp * mpp)))
    for i in range(1, num):
        area_px = stats[i, cv2.CC_STAT_AREA]
        if area_px < min_comp_px:
            continue
        comp = (lab == i).astype(np.uint8)
        cont, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cont:
            continue
        cnt = max(cont, key=cv2.contourArea)
        if len(cnt) < 3:
            continue
        area_m2 = area_px * mpp * mpp
        width_m = 2.0 * float(sdist[lab == i].max()) * mpp
        rect = cv2.minAreaRect(cnt)
        rw, rh = float(rect[1][0]), float(rect[1][1])
        elong = max(rw, rh) / max(1e-6, min(rw, rh))
        long_m = max(rw, rh) * mpp
        solidity = area_px / max(1.0, cv2.contourArea(cv2.convexHull(cnt)))
        if not (width_m <= 30.0 and elong >= 2.0 and solidity >= 0.32
                and long_m >= 14.0 and area_m2 <= 20000.0):
            continue
        # ploughed fields and crop texture sit inside big non-green areas:
        # a real road or track is normally surrounded by vegetation
        ring = (cv2.dilate(comp, ring_k) > 0) & (comp == 0)
        veg_frac = float(veg[ring].mean()) if ring.any() else 1.0
        if veg_frac < 0.22:
            continue
        cls = "road" if width_m >= 3.5 else "footpath"
        feat = poly_of(cnt, area_m2, {"class": cls, "source": "satellite-trace",
                                     "width_m": round(width_m, 2)})
        if feat:
            (roads if cls == "road" else footpaths).append(feat)
            linear_mask[lab == i] = 1

    # ---- bare earth: the remaining soil (fields, yards, car parks) --------
    soil = ((masks["redbrown"] | masks["tan"] | masks["grey"])
            & (~veg) & (~water)).astype(np.uint8)
    soil = cv2.morphologyEx(soil, cv2.MORPH_CLOSE,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)))
    soil = cv2.morphologyEx(soil, cv2.MORPH_OPEN,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    soil = (soil > 0) & (~halo) & (linear_mask == 0)
    num, lab, stats, _ = cv2.connectedComponentsWithStats(soil.astype(np.uint8), 8)
    bare_feats = []
    for i in range(1, num):
        area_m2 = stats[i, cv2.CC_STAT_AREA] * mpp * mpp
        if area_m2 < 200.0:
            continue
        comp = (lab == i).astype(np.uint8)
        cont, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cont:
            continue
        cnt = max(cont, key=cv2.contourArea)
        if len(cnt) < 3:
            continue
        feat = poly_of(cnt, area_m2, {"class": "bare", "source": "satellite-trace"})
        if feat:
            bare_feats.append(feat)

    # ---- vegetation and water ---------------------------------------------
    veg_feats = mask_to_polygons(veg, grid, mpp, 60.0, None,
                                 {"class": "vegetation", "source": "satellite-trace"})
    water_feats = mask_to_polygons(water, grid, mpp, 60.0, None,
                                   {"class": "water", "source": "satellite-trace"})

    return dict(buildings=buildings, roads=roads, footpaths=footpaths,
                vegetation=veg_feats, bare=bare_feats, water=water_feats)


class SubGrid:
    """Pixel-space grid for a block: px -> lonlat via the parent grid."""

    def __init__(self, parent, ox, oy):
        self.parent = parent
        self.ox = ox
        self.oy = oy

    def px_to_lonlat(self, px, py):
        return self.parent.px_to_lonlat(px + self.ox, py + self.oy)


def run_scope(name, zoom, jobs=10, block=4):
    bbox = SCOPES[name]
    grid = Grid(bbox, zoom)
    mpp = mpp_for(bbox, zoom)
    note("%s: z%d %dx%d tiles, %.2f m/px, bbox %s" % (
        name, zoom, grid.cols, grid.rows, mpp, [round(v, 4) for v in grid.bbox]))

    tiles = list(grid.tiles())
    got = {}

    def job(xy):
        x, y = xy
        return (x, y), fetch_tile(zoom, x, y)

    t0 = time.time()
    with cf.ThreadPoolExecutor(jobs) as ex:
        for xy, img in ex.map(job, tiles):
            got[xy] = img
    have = sum(1 for v in got.values() if v is not None)
    note("tiles: %d/%d fetched in %.1fs" % (have, len(tiles), time.time() - t0))

    out = {c: [] for c in CLASSES}
    blocks = []
    for bx in range(grid.cols, 0, -block):
        for by in range(grid.rows, 0, -block):
            blocks.append((bx, by))
    done = 0
    for bx, by in blocks:
        x0 = bx - 1
        y0 = by - 1
        x1 = min(bx + block - 1, grid.cols - 1)
        y1 = min(by + block - 1, grid.rows - 1)
        cols = x1 - x0 + 1
        rws = y1 - y0 + 1
        if cols <= 0 or rws <= 0:
            continue
        mosaic = np.zeros((rws * TILE, cols * TILE, 3), np.uint8)
        for cx in range(x0, x1 + 1):
            for cy in range(y0, y1 + 1):
                t = got.get((grid.x0 + cx, grid.y0 + cy))
                if t is None:
                    continue
                mosaic[(cy - y0) * TILE:(cy - y0 + 1) * TILE,
                       (cx - x0) * TILE:(cx - x0 + 1) * TILE] = t
        sub = SubGrid(grid, x0 * TILE, y0 * TILE)
        feats = trace_block(mosaic, sub, mpp)
        for c in CLASSES:
            out[c].extend(feats[c])
        done += 1
        note("  block %d/%d (%d,%d) -> %d features" % (
            done, len(blocks), x0, y0, sum(len(v) for v in feats.values())))
    return out


def write_scope(name, out):
    os.makedirs(OUT_DIR, exist_ok=True)
    for cls in CLASSES:
        feats = out[cls]
        path = os.path.join(OUT_DIR, "%s-%s.geojson" % (name, cls))
        with open(path, "w") as fh:
            json.dump({"type": "FeatureCollection", "features": feats}, fh,
                      separators=(",", ":"))
        note("%s-%s: %d features, %d KB" % (name, cls, len(feats),
                                             os.path.getsize(path) // 1024))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scope", default="all", choices=["all", "campus", "town"])
    ap.add_argument("--campus-zoom", type=int, default=19)
    ap.add_argument("--town-zoom", type=int, default=18)
    ap.add_argument("--jobs", type=int, default=10)
    args = ap.parse_args()
    if args.scope == "all":
        scopes = [("campus", args.campus_zoom), ("town", args.town_zoom)]
    else:
        scopes = [(args.scope, args.campus_zoom if args.scope == "campus" else args.town_zoom)]
    for name, zoom in scopes:
        out = run_scope(name, zoom, jobs=args.jobs)
        write_scope(name, out)


if __name__ == "__main__":
    main()
