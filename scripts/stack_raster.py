"""Raster-derived layers for the UoE area: 1 m tree canopy (Meta/WRI), terrain contours (Copernicus DEM),
and OSM multipolygon relations. Output: public/data/stack/*.geojson"""
import json, os, math, time, urllib.request, urllib.parse
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds, transform_geom
from rasterio.features import shapes
from scipy import ndimage
from skimage import measure
from shapely.geometry import shape, mapping, LineString, box
from shapely.ops import unary_union, polygonize
import shapely

W, S, E, N = 35.280, 0.550, 35.331, 0.605
OUT = "public/data/stack"; os.makedirs(OUT, exist_ok=True)
def note(m): print("::notice::" + m[:600], flush=True)
def warn(m): print("::warning::" + m[:600], flush=True)
def write(name, feats):
    p = f"{OUT}/{name}.geojson"
    json.dump({"type": "FeatureCollection", "features": feats}, open(p, "w"), separators=(",", ":"))
    note(f"{name}: {len(feats)} features, {os.path.getsize(p)//1024} KB")

def quadkey(lon, lat, z):
    x = int((lon + 180) / 360 * 2**z); y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**z)
    q = ""
    for i in range(z, 0, -1):
        d = 0; m = 1 << (i - 1)
        if x & m: d += 1
        if y & m: d += 2
        q += str(d)
    return q

GDALENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2")

# ---------- 1 m canopy height ----------
try:
    q = quadkey((W + E) / 2, (S + N) / 2, 9)
    url = f"/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{q}.tif"
    with rasterio.Env(**GDALENV):
        with rasterio.open(url) as ds:
            note(f"canopy tile {q} crs={ds.crs} res={ds.res} size={ds.width}x{ds.height} nodata={ds.nodata}")
            b = transform_bounds("EPSG:4326", ds.crs, W, S, E, N)
            win = from_bounds(*b, transform=ds.transform).round_offsets().round_lengths()
            arr = ds.read(1, window=win).astype("float32"); tr = ds.window_transform(win); crs = ds.crs
    valid = np.isfinite(arr) & (arr >= 0) & (arr < 90)
    note(f"canopy window {arr.shape}, valid {valid.mean():.2f}, p50={np.nanpercentile(arr[valid],50):.1f} p95={np.nanpercentile(arr[valid],95):.1f} max={arr[valid].max():.1f}")
    cls = np.zeros(arr.shape, "uint8")
    cls[valid & (arr >= 2)] = 1; cls[valid & (arr >= 5)] = 2; cls[valid & (arr >= 10)] = 3
    cls = ndimage.median_filter(cls, size=3)
    feats = []
    for min_area in (25, 50, 100, 200, 400):
        feats = []
        for geom, val in shapes(cls, mask=cls > 0, transform=tr, connectivity=8):
            g = shape(geom)
            if g.area < min_area: continue
            g = g.simplify(0.9, preserve_topology=True)
            if g.is_empty: continue
            feats.append({"type": "Feature", "properties": {"h": int(val)}, "geometry": transform_geom(crs, "EPSG:4326", mapping(g), precision=6)})
        size = len(json.dumps(feats, separators=(",", ":")))
        note(f"canopy min_area={min_area}: {len(feats)} polys, {size//1024} KB")
        if size < 5_000_000: break
    write("canopy", feats)
except Exception as e:
    warn("canopy failed: " + repr(e)[:300])

# ---------- terrain contours ----------
try:
    dem = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N00_00_E035_00_DEM/Copernicus_DSM_COG_10_N00_00_E035_00_DEM.tif"
    with rasterio.Env(**GDALENV):
        with rasterio.open(dem) as ds:
            win = from_bounds(W, S, E, N, transform=ds.transform).round_offsets().round_lengths()
            z = ds.read(1, window=win).astype("float32"); tr = ds.window_transform(win)
    zf = 4
    zs = ndimage.zoom(ndimage.gaussian_filter(z, 1.0), zf, order=3)
    lo, hi = float(z.min()), float(z.max())
    note(f"DEM window {z.shape} elev {lo:.0f}-{hi:.0f} m")
    feats = []
    for lev in np.arange(math.floor(lo / 5) * 5, hi + 5, 5):
        for c in measure.find_contours(zs, lev):
            if len(c) < 8: continue
            pts = [tr * ((cc + 0.5) / zf, (rr + 0.5) / zf) for rr, cc in c]
            ls = LineString(pts).simplify(0.00001)
            if ls.is_empty: continue
            ls = shapely.set_precision(ls, 1e-6)
            feats.append({"type": "Feature", "properties": {"elev": int(lev), "major": int(lev % 25 == 0)}, "geometry": mapping(ls)})
    write("contours", feats)
except Exception as e:
    warn("contours failed: " + repr(e)[:300])

# ---------- OSM multipolygon relations ----------
try:
    bb = f"{S},{W},{N},{E}"
    Q = f'[out:json][timeout:120];(relation["landuse"]({bb});relation["natural"]({bb});relation["leisure"]({bb});relation["amenity"="parking"]({bb}););out geom;'
    els = None
    for url in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": Q}).encode(), headers={"User-Agent": "uoe-campus-maps/1.0"})
            els = json.load(urllib.request.urlopen(req, timeout=180))["elements"]; break
        except Exception as e: warn(f"overpass rel {url}: {str(e)[:80]}"); time.sleep(6)
    feats = []
    for el in els or []:
        t = el.get("tags", {})
        outers = [LineString([(p["lon"], p["lat"]) for p in m["geometry"]]) for m in el.get("members", []) if m.get("role") == "outer" and len(m.get("geometry", [])) > 1]
        if not outers: continue
        polys = list(polygonize(unary_union(outers)))
        if not polys: continue
        g = shapely.set_precision(unary_union(polys).simplify(0.000008), 1e-6)
        props = {k: t[k] for k in ("landuse", "natural", "leisure", "amenity", "name") if k in t}
        feats.append({"type": "Feature", "properties": props, "geometry": mapping(g)})
    write("osm-relations", feats)
except Exception as e:
    warn("osm relations failed: " + repr(e)[:300])

# ---------- Microsoft RoadDetections location ----------
try:
    req = urllib.request.Request("https://api.github.com/repos/microsoft/RoadDetections/contents", headers={"User-Agent": "x"})
    names = [f["name"] for f in json.load(urllib.request.urlopen(req, timeout=30))]
    note("RoadDetections repo files: " + ", ".join(names)[:300])
except Exception as e: warn("roaddetections listing failed " + str(e)[:100])
