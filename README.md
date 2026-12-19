# UoE Campus Maps

 An interactive, Apple Maps-style map for the **University of Eldoret** and the
town around it. Its detailed campus coverage is centered on
`0.577198 N, 35.305560 E` (the clinic/dispensary anchor), with an expanded
neighborhood camera envelope covering all bundled walking paths. Building
footprints and verified campus layers are densest within the inner 2 km; map
detail outside that area depends on available neighborhood data.

| | |
|---|---|
| **App** | https://uoe-campus-maps-apple.pages.dev |
| **API** | https://uoe-campus-api.talesapi.workers.dev |
| **Repository** | https://github.com/Braddock20/uoe-campus-maps-apple |
| **Stack** | React 19 + MapLibre GL JS 5 + TypeScript + Vite, Rust path-data compiler, Cloudflare Pages, Cloudflare Worker, Cloudflare D1 |

## What it does

- **Apple-style map** - floating search bar, category chips, place cards,
  blue accuracy circle, turn-by-turn routes, and a bottom sheet on mobile.
- **Three zoom levels of detail** - neighbourhoods, settlements and major roads
  when zoomed out; individual roads, accommodation, shops and services at
  medium zoom; campus buildings, footpaths and labels when zoomed in.
- **Category browsing** - Food, Drinks, Nightlife, Accommodation, Attraction,
  Nature, Shopping, Healthcare, Education, Transport and Services, each with a
  Google-style coloured pin and a live count.
- **Search that prioritises the university** - official Schools and
  Departments first, then campus points of interest, then the wider gazetteer.
- **Working GPS** - a robust geolocation controller (see below).
- **Real navigation** - walking, cycling and driving routes with
  turn-by-turn steps, distance and time, from your live GPS position.
- **Grounded 3D campus view** - solid white building extrusions, visible
  ground-level paths and a route thread that is occluded by buildings rather
  than drawn across roofs.
- **Data collection workflow** - "Add a missing place" writes into the app
  database; a field-survey worksheet lists everything still unmapped.

### 3D view and data limits

The 3D view uses all 5,559 bundled building footprints and walkable lines
compiled from the campus, OSM, transport, and roads datasets by
`rust/path-data`. Paths and the live route are ordered at ground level; extruded
buildings occlude them where a building lies between the camera and the ground.
Footprints do not include surveyed heights, so buildings use a consistent
3.4 m single-storey estimate unless a height or storey attribute is present.
The project does not include a digital elevation model, so the ground itself
is flat rather than terrain-conforming. Only paths present in downloaded data
can render; unsurveyed footpaths must be collected from open map sources or by
field survey. Use the **3D**, **Walk**, **Top**, and rotate controls to change
the camera; drag/touch rotation remains available.

The migration to Rust is underway, not yet complete: path-dataset compilation
and its CI tests are Rust; the interactive UI, API worker, Android shell, and
remaining survey/data scripts are still on their existing stacks so they can be
migrated without dropping working app capabilities.

## Architecture

```
  Cloudflare Pages  ── static React app (MapLibre)  ──┐
  Cloudflare Worker  ── REST API over D1               ├─── same OpenStreetMap data
  Cloudflare D1      ── poi / unit / submission tables ─┘
```

The app never hard-fails: if the Worker is unreachable it falls back to the
bundled `public/data/*.json` dataset, and if GPS is blocked you can pick your
starting point directly on the map.

## GPS: why "it could not find my place" happened, and what changed

The previous build asked the browser for one high-accuracy fix and gave up if
it timed out. On a phone that is the *normal* case - a GPS fix can take 20-40
seconds indoors or from a cold start - so the button looked broken.

`src/gps.ts` now:

1. checks the browser's permission state first and explains exactly what to do
   when location is blocked;
2. asks for the accurate fix with a 30 s budget;
3. **falls back to a coarse network fix** when the accurate one times out, and
   keeps tracking at network accuracy;
4. draws an accuracy circle and a pulsing position dot;
5. offers "Set start point on the map" so routing works even with no GPS at all.

## Data sources - and what is honestly missing

| Layer | Source | Status |
|---|---|---|
| Roads, buildings, footpaths, boundaries, POIs | OpenStreetMap (ODbL), plus separately attributed open footprint layers | Camera includes the bundled path extents; building coverage remains densest around campus |
| Neighbourhood labels | OpenStreetMap | Chepkoilel, Kimumu, Hawaii, Califonia, Marura, Kiplombe, Soy |
| Official Schools and Departments | uoeld.ac.ke | 8 Schools + 31 Departments, **authoritative names, no published positions** |
| Basemap tiles | OpenStreetMap / CyclOSM / OpenTopoMap | Free, no key, no account |
| Geocoding | Nominatim | Convenience geocoder for places outside the dataset |
| Walking / cycling / driving routes | Valhalla, fallback OSRM | Public community servers, no SLA |
| Location database | Cloudflare D1 via the Worker API | 37 POIs + 39 official units, plus community submissions |

**The honest limitation:** OpenStreetMap does not provide verified names or
entrance coordinates for every individual campus building. Footprint names
must not be inferred from building-detection datasets. Candidate facility
labels are shown at curated point locations where available; names and exact
positions still require an official plan or on-site survey. The map extent,
source counts, and unresolved Gate C path validation are recorded in
`docs/MAP-DATA-AUDIT-2026-12-18.md`.

The highest-leverage fix is upstream: naming buildings and adding entrance
nodes **in OpenStreetMap** improves this app and every other map. The harvest
script picks those changes up automatically.

## Traced satellite layers - the Hybrid basemap is now complete

The **Hybrid** basemap is *satellite + vector overlays*, and those overlays used
to be thin: OSM has almost nothing mapped for Eldoret, so the campus was
missing its footpaths, the town was missing most of its roads and the building
outlines were guesses.

The map now **traces the very tiles it already renders**. `scripts/trace_satellite.py`
downloads the Esri World Imagery tiles, segments them and vectorises the result
into real geometry:

| Layer | Source of truth | File |
|---|---|---|
| Buildings | roof pixels, watershed-refined | `public/data/traced/buildings.geojson` |
| Roads | laterite/tarmac surfaces, width-classified | `public/data/traced/roads.geojson` + `roads-lines.geojson` |
| Footpaths | walking-width tracks | `public/data/traced/footpaths.geojson` + `footpaths-lines.geojson` |
| Vegetation | green cover and tree canopies | `public/data/traced/vegetation.geojson` |
| Bare earth | ploughed fields, yards, car parks | `public/data/traced/bare.geojson` |
| Water | water bodies | `public/data/traced/water.geojson` |

The main campus is traced at **z19 (0.30 m/px)** and surrounding town data at
**z18 (0.60 m/px)**; the detailed campus tracing wins where they overlap.
Only numpy + OpenCV are needed - no GDAL, no scikit-image, no shapely.

```bash
python3 scripts/trace_satellite.py --scope all   # vectorise the imagery
python3 scripts/merge_traced.py                  # merge scopes + centreline
python3 scripts/verify_traced.py                 # headless render check
```

See `docs/TRACING.md` for how each class is found. The layers are mounted in
`src/components/MapView.tsx` and are shown on the Hybrid basemap only, so the
imagery stays readable underneath.

## Data pipeline

```bash
python3 scripts/harvest_osm.py          # OSM API -> data-cache/chunks/*.osm (expanded neighborhood grid)
python3 scripts/build_dataset.py        # chunks -> public/data/*.geojson + *.json
python3 scripts/build_survey_worksheet.py   # datasets -> public/data/survey-worksheet.csv
cd worker && node seed.mjs              # public/data -> D1 via the Worker API
```

`harvest_osm.py` tiles the box into a 6x6 grid so no single request exceeds
the OSM API's 50,000-node limit, and subdivides automatically if a tile is
still too big.

## API

Base URL: `https://uoe-campus-api.talesapi.workers.dev`

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | `{ok, counts:{poi, unit, submission}}` |
| GET | `/api/pois?bbox=w,s,e,n&categories=&q=` | points of interest in a box |
| GET | `/api/search?q=&lat=&lon=&limit=` | ranked search with distances |
| GET | `/api/units` | official Schools and Departments |
| POST | `/api/submissions` | community location report -> `pending` |
| GET | `/api/submissions?status=pending` | reports awaiting verification |
| POST | `/api/seed` | bulk load; requires the `X-Seed-Key` header |

See `worker/README.md` for the full request and response shapes.

## Optional Google Maps enrichment

OpenStreetMap cannot supply Eldoret's business layer, so the app can optionally
call the **official Google Places API (New)** for real business names, ratings,
opening hours and photos. It is off unless the build carries a key:

```bash
echo "VITE_GOOGLE_MAPS_API_KEY=your_key" > .env.local   # git-ignored
npm run build
```

Results from Google are labelled "Google Places" in the place card, and never
replace the open data. No key is needed for anything else in the app.

## Development

```bash
npm install
npm run dev          # http://localhost:5173
npm run build
python3 scripts/e2e_browser_test.py http://localhost:4173   # headless browser checks
```

The end-to-end script drives Chromium with a mocked GPS position inside the
campus and verifies the map render, the GPS fix, search, routing, the category
filter and the console log.

## Deployment

The Pages project uses direct uploads, so the deploy is a build plus an upload:

```bash
npm run build
npx wrangler pages deploy dist --project-name uoe-campus-maps --branch main
```

## Known limitations

- `tile.openstreetmap.org` is the heaviest dependency and OSMF's tile policy
  forbids bulk use. Fine at student scale; switch to a licensed source to scale.
- **OSM's own tiles are blank above z17 around the campus** - there is not
  enough mapped data there for the renderer. Past that zoom the app's own
  OSM-derived layers (buildings, footpaths, labels) carry the detail.
- `nominatim.openstreetmap.org` answers 403 to a bare `Mozilla/5.0` agent and
  allows 1 request/second. A real browser agent works.
- `valhalla1.openstreetmap.de` and the OSRM instances are community servers
  with no SLA. Routes follow public OSM footpaths, not a surveyed campus graph.
- Campus building names, entrances and classroom-level navigation are not
  available yet - that is what the survey workflow is for.

## Licence

Map data © OpenStreetMap contributors, ODbL. Basemap tiles by OpenStreetMap,
CyclOSM and OpenTopoMap. Routing by Valhalla and OSRM.
