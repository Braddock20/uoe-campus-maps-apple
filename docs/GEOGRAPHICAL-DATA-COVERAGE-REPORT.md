# Geographical Data Coverage Report  
## University of Eldoret (Chepkoilel) & Surroundings

**Date:** 2026-12-17  
**Study area:** approx. 8 km × 8 km centred on main campus  
**Bbox (WGS84):** `35.270, 0.538 → 35.343, 0.610`  
**Campus core (approx.):** `35.301–35.311 E, 0.572–0.583 N`

This report is the required first deliverable of the High-Precision University Geospatial Mapping System. Implementation of MapLibre Native / vector tiles follows after this assessment.

---

## 1. Executive summary

| Theme | Best available open coverage | Gap severity | Notes |
|-------|------------------------------|--------------|--------|
| **Building footprints** | **Excellent** (Google Open Buildings + Microsoft + OSM via Overture) | Low for geometry | ~29k polygons in 8 km box; almost none named |
| **Building names / use** | Poor | **High** | Manual / survey layer required |
| **Roads** | Moderate (OSM) | Medium | 909 ways in current extract; classifications incomplete |
| **Footpaths** | Poor–moderate | **High** on campus | OSM sparse; we digitized 62 campus paths |
| **POIs / facilities** | Poor | **High** | 35 curated campus places; official units lack coordinates |
| **Satellite / aerial** | Good (Esri World Imagery) | Low | Suitable for visual reference; not a substitute for vectors |
| **Terrain / DEM** | Available (e.g. Copernicus) | Low priority | Optional terrain basemap |

**Conclusion:** Geometry for buildings is strong enough to approach Google Maps–level structure density. Names, campus semantics, footpaths, and entrances are the main gaps and must be filled with a **campus-specific verified layer**.

---

## 2. Building datasets inspected

### 2.1 OpenStreetMap (direct harvest)

| Metric | Value |
|--------|--------|
| Buildings in current campus extract | **80** |
| Named | ~0 |
| Height / levels | Mostly absent |
| Licence | ODbL |

**Assessment:** Severely incomplete for Eldoret. Not usable alone for building-level detail.

### 2.2 Microsoft Global / Kenya ML Building Footprints

| Metric | Value |
|--------|--------|
| Kenya total (legacy release) | ~14.7 million |
| In expanded campus bbox (our clip) | **615** |
| In core campus (approx.) | **~169** |
| Attributes | height (often −1), confidence |
| Licence | ODbL (Kenya/Nigeria release) / CDLA for global |

**Assessment:** Good density for institutional campus and nearby housing. Already integrated into the web prototype.

### 2.3 Google Open Buildings (v3)

| Metric | Value |
|--------|--------|
| Global | ~1.8 billion detections |
| Kenya | Available (HDX + S2 tiles); VOSMA notes ~25M+ retained polygons after filtering |
| In 8 km box (via Overture) | **~26,379** (as Google source in Overture) |
| Attributes | polygon, confidence, area; **no names** |
| Licence | CC BY 4.0 |

**Assessment:** Dominant source for small residential and outbuildings around Chepkoilel, Kimumu, Sogomo, Marura. Critical for “every structure” goal.

### 2.4 Overture Maps Buildings (release 2026-12-16)

Downloaded for the 8 km bbox with official CLI:

| Metric | Value |
|--------|--------|
| **Total buildings** | **29,085** |
| Source: Google Open Buildings | 26,379 |
| Source: Microsoft ML | 2,630 |
| Source: OpenStreetMap | 76 |
| With height / floors | 0 in this extract |
| With primary name | 0 in this extract |
| Inside campus core bbox | **~258** |

**Assessment:** Best single open conflated layer. Prefer Overture as the **base building geometry** for tiles; retain per-feature `sources` for provenance. Do **not** treat ML footprints as “verified” campus buildings.

### 2.5 Cross-source comparison (campus core)

| Source | Approx. count (core) | Role |
|--------|----------------------|------|
| OSM only | ~80 (wider campus extract) | Sparse; names rare |
| Microsoft only (our clip) | ~169 | Solid institutional massing |
| Overture (all sources) | **~258** | Best geometry coverage |
| Google (dominant in Overture) | majority of small structures | Residential / outbuildings |

Satellite visual inspection (Google Maps aerial) shows continuous small-building fabric matching Google OB density better than OSM.

---

## 3. Roads, paths, and infrastructure

| Layer | Current count | Source | Gap |
|-------|---------------|--------|-----|
| Roads (all classes) | 909 | OSM harvest | Missing minor tracks; limited names |
| Campus footpaths | 62 | OSM + satellite digitizing | Many informal paths still missing |
| Gates | 3 curated | Manual | Need fence/entrance geometry |
| Parking | Minimal | OSM | Incomplete |
| Fences / barriers | Not extracted | — | Needed for campus boundary fidelity |

**Assessment:** Road *connectivity* is usable for driving. **Pedestrian graph is incomplete** without further digitizing or field survey. Campus A* router already uses the 62-path network as a first step.

---

## 4. Points of interest & campus semantics

| Layer | Count | Notes |
|-------|-------|--------|
| Gazetteer POIs (8 km) | 72 | Mix of OSM + curated |
| Curated campus places | 35 | Hostels A–G, schools, library, clinic, mess, gates, sports |
| Official Schools / Departments | 39 units | **No coordinates** in published lists |

**Assessment:** Semantic completeness depends on a **manual/verified campus database** (names, departments, entrances). Geometry alone is not enough.

---

## 5. Imagery

| Product | Resolution / use | Licence / access |
|---------|------------------|------------------|
| Esri World Imagery | High-res aerial/satellite tiles | Attribution required; suitable as basemap |
| Google Maps satellite | Visual reference only | **Not** for redistribution as tiles |
| Sentinel-2 | ~10 m | Too coarse for individual buildings |
| OpenAerialMap | Variable | Check local AOI availability |

**Recommendation:** Esri World Imagery (and hybrid) for in-app satellite/hybrid modes. Do not use Sentinel-2 as a stand-in for building-level detail.

---

## 6. Recommended data architecture

```
┌─────────────────────────────────────────────────────────────┐
│  BASE GEOMETRY (read-only, versioned)                       │
│  • Overture buildings (8 km+) → PMTiles / MBTiles           │
│  • OSM roads + water + landuse → same tile set              │
│  • Microsoft/Google provenance kept in feature properties   │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  CAMPUS VERIFIED LAYER (editable)                           │
│  • Named buildings, hostels, labs, halls                    │
│  • Entrances, gates, paths, parking                         │
│  • Departments / units with coordinates                     │
│  • Stored in PostGIS or GeoPackage; served as vector tiles  │
│    or GeoJSON overlays at high zoom                         │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  IMAGERY                                                    │
│  • Esri World Imagery raster tiles                          │
│  • Optional offline raster pack for Android                 │
└─────────────────────────────────────────────────────────────┘
```

**Merge rules (buildings):**
1. Prefer OSM geometry when present and valid (community edits).
2. Else prefer higher-confidence Google/Microsoft polygon.
3. Deduplicate by spatial overlap (IoU), not by name.
4. Always store `source`, `confidence`, `area_m2`.
5. Never auto-promote ML footprints to “official” campus names.

---

## 7. Coverage gaps (priority order)

1. **Named campus buildings** — assign verified names to Overture/MS polygons (library, hostels A–G, schools, admin, labs).
2. **Footpaths & entrances** — complete pedestrian network from aerial + survey.
3. **Official unit coordinates** — geocode Schools/Departments.
4. **Surrounding settlements** — ensure Google OB fully included for Kimumu, Sogomo, Marura, Chepkoilel residential.
5. **Parking, fences, gates** as linear/polygon features.
6. **Height** — mostly missing; 3D extrusion will be limited until better heights exist.

---

## 8. Tooling for next phase

| Task | Tool |
|------|------|
| Building extract / conflation | Overture CLI, DuckDB Spatial, GeoPandas, Shapely |
| OSM roads / landuse | Geofabrik Kenya extract or Overpass / Planetiler |
| Vector tiles | **Planetiler** → **PMTiles** |
| Tile serving | Static PMTiles on CDN, or Martin if PostGIS needed |
| Android map | **MapLibre Native (Android)** |
| Campus edits | GeoPackage / PostGIS + small admin UI or QGIS |
| QA vs imagery | QGIS + Esri/Google satellite basemap |

---

## 9. What “complete” means for this campus

Before calling the map complete:

- [ ] Overture (+ provenance) buildings loaded for full AOI in vector tiles  
- [ ] High-zoom tiles retain **individual** building polygons (no over-simplification)  
- [ ] Campus verified layer covers all major named facilities  
- [ ] Footpath network supports on-campus walking directions  
- [ ] Satellite + hybrid basemaps work offline or cached on Android  
- [ ] Performance acceptable on mid-range Android (viewport loading, PMTiles)  
- [ ] Licence attribution for Overture/OSM/Microsoft/Google OB/Esri documented in-app  

---

## 10. Immediate next steps

1. Clip & normalize **Overture buildings** (29k) + OSM roads into a Planetiler build for the AOI.  
2. Generate **PMTiles** with zoom-dependent building visibility (show polygons from z15–z16+).  
3. Scaffold **MapLibre Native Android** app consuming those PMTiles + Esri imagery.  
4. Expand **campus verified layer** (names, hostels A–G, paths) linked by spatial join to building IDs.  
5. Publish this report and the tile build pipeline in the repo under `docs/` and `tiles/`.

---

*Sources: Overture Maps 2026-12-16 extract for bbox; Microsoft Kenya footprints; Google Open Buildings via Overture; OSM campus harvest; Esri World Imagery; UoE public hostel/unit lists; satellite visual inspection (Google Maps aerial, Dec 2026).*
