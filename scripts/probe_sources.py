import json, re, urllib.request, urllib.parse, math, sys
def get(url, n=None, method="GET", timeout=60):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": "uoe-campus-maps/1.0"})
    r = urllib.request.urlopen(req, timeout=timeout)
    return r.status, dict(r.headers), (r.read(n) if (n and method == "GET") else (r.read() if method == "GET" else b""))
def note(m): print("::notice::" + m[:900], flush=True)
W,S,E,N = 35.28,0.55,35.331,0.605
# a) OpenAerialMap
try:
    st,h,b = get(f"https://api.openaerialmap.org/meta?bbox={W},{S},{E},{N}&limit=40")
    j = json.loads(b); res = j.get("results", [])
    note(f"OAM imagery results: {len(res)}")
    for r in res[:12]:
        note("OAM " + json.dumps({k: r.get(k) for k in ("title","gsd","acquisition_start","provider","license","uuid")}) + " tms=" + str((r.get("properties") or {}).get("tms")))
except Exception as e: note("OAM failed " + str(e)[:150])
# b) Meta/WRI canopy height
def quadkey(lon, lat, z):
    x = int((lon + 180) / 360 * 2**z); y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**z)
    q = ""
    for i in range(z, 0, -1):
        d = 0; m = 1 << (i - 1)
        if x & m: d += 1
        if y & m: d += 2
        q += str(d)
    return q
for z in (9,):
    q = quadkey((W+E)/2, (S+N)/2, z)
    for base in ("https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/",
                 "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/"):
        try:
            st,h,_ = get(base + q + ".tif", method="HEAD"); note(f"canopy {q} HEAD {st} len={h.get('Content-Length')} at {base[-30:]}")
        except Exception as e: note(f"canopy {q} {base[-24:]}: {str(e)[:80]}")
# c) Microsoft RoadDetections
try:
    st,h,b = get("https://raw.githubusercontent.com/microsoft/RoadDetections/main/README.md")
    t = b.decode("utf8","ignore")
    links = set(re.findall(r"https?://[^\s)\"'>]+", t))
    note("RoadDetections links: " + " | ".join(sorted(l for l in links if any(k in l for k in ("blob","azure","parquet","csv","data","kenya","africa"))) )[:700])
except Exception as e: note("RoadDetections failed " + str(e)[:150])
# d) Copernicus DEM
try:
    u = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N00_00_E035_00_DEM/Copernicus_DSM_COG_10_N00_00_E035_00_DEM.tif"
    st,h,_ = get(u, method="HEAD"); note(f"DEM HEAD {st} len={h.get('Content-Length')}")
except Exception as e: note("DEM failed " + str(e)[:120])
# e) Sentinel-2 STAC (10 m, latest low cloud)
try:
    body = json.dumps({"collections":["sentinel-2-l2a"],"bbox":[W,S,E,N],"limit":3,"query":{"eo:cloud_cover":{"lt":10}},"sortby":[{"field":"properties.datetime","direction":"desc"}]}).encode()
    req = urllib.request.Request("https://earth-search.aws.element84.com/v1/search", data=body, headers={"Content-Type":"application/json"})
    j = json.load(urllib.request.urlopen(req, timeout=60))
    for f in j["features"]: note("S2 " + f["id"] + " cloud=" + str(f["properties"].get("eo:cloud_cover")))
except Exception as e: note("S2 failed " + str(e)[:120])
