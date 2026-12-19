# Tracing the satellite raster into vector layers

The **Hybrid** basemap is *satellite + vector overlays*. Those overlays used to
be thin: OpenStreetMap has very little of Eldoret mapped, so the campus had
almost no footpaths, the buildings were mostly unlabelled rectangles and the
town roads were missing.

Now the map traces the **same Esri World Imagery tiles it already renders** and
mounts the result as vector layers. Nothing is copied from OSM or Overture -
every line and polygon comes out of the raster.

## What comes out

| Layer | File | What it is |
|---|---|---|
| Buildings | `public/data/traced/buildings.geojson` | roof footprints, watershed-refined |
| Roads | `public/data/traced/roads.geojson` + `roads-lines.geojson` | laterite and tarmac road surfaces + centrelines |
| Footpaths | `public/data/traced/footpaths.geojson` + `footpaths-lines.geojson` | walking-width tracks + centrelines |
| Vegetation | `public/data/traced/vegetation.geojson` | green cover, tree canopies |
| Bare earth | `public/data/traced/bare.geojson` | ploughed fields, yards, car parks |
| Water | `public/data/traced/water.geojson` | water bodies |

Two scopes are traced, and the detailed one wins where they overlap:

* **campus** - `35.2995,0.5705 -> 35.3115,0.5840` at **z19** (0.30 m/px)
* **town** - the expanded neighborhood camera envelope at **z18** (0.60 m/px)

## Pipeline

```bash
python3 scripts/trace_satellite.py --scope all --jobs 12   # vectorise the imagery
python3 scripts/merge_traced.py                            # merge scopes + centrelines
python3 scripts/verify_traced.py http://127.0.0.1:8099      # headless check + screenshot
```

Only `numpy` and `opencv` are needed - no GDAL, no scikit-image, no shapely.
The same run is available as a GitHub Action (**Trace satellite layers**).

### How each class is found

* **Buildings** - roofs are the red-brown / grey surfaces. The mask is eroded to
  seed each roof, the seeds are grown with `cv2.watershed` so the outline
  follows the roof edge, then every region is filtered by area, solidity,
  elongation and rectangularity so fields are not mistaken for houses.
* **Roads and footpaths** - road surfaces in this imagery sit in a mid-brightness
  band (`V` 85-155) and are not green. Non-green pixels in that band are
  segmented; the connected components that are narrow (< 30 m), long and solid
  are the roads, and their measured width decides *road* (>= 3.5 m) or
  *footpath*. Components buried inside large bare areas are rejected, which is
  what keeps ploughed-field texture out of the network.
* **Vegetation** - green-dominant pixels (`g > r`, `g > b`), polygonised.
* **Bare earth** - the remaining laterite, sand and concrete surfaces.
* **Water** - blue-dominant pixels.

### In the app

`src/components/MapView.tsx` mounts the traced layers above the raster and
below the labelled overlays. They are **only visible on the Hybrid basemap**,
which is where the satellite raster needs a vector reference; the pure vector
themes keep their own styling.
