# UoE Campus Maps — geographic data audit

**Audit date:** 18 December 2026  
**Target:** `Braddock20/uoe-campus-maps-apple` (`main`)  
**Location:** University of Eldoret main campus, Chepkoilel, Kenya  
**Purpose:** Resolve scope/name/path discrepancies without inventing facility positions or copying proprietary map data.

## 1. Exact configured coverage

The map's source of truth is `src/geo.ts` and `public/data/map-grid-config.json`:

- **Anchor:** `0.577198 N, 35.305560 E` (labelled UoE Clinic / Dispensary in the project; an app anchor, not an official surveyed point).
- **Inner full-detail radius:** 2,000 m.
- **Outer map radius:** 2,300 m.
- **Outer camera-envelope bounds (WGS84):** west `35.2848977000`, south `0.5565367485`, east `35.3262223000`, north `0.5978592515`.
- **Envelope size:** approximately 4.6 km × 4.6 km. The actual intended boundary is circular (2.3 km radius); the rectangular coordinates are the camera's maximum bounding envelope, not a claim that every corner is inside the circle.
- **Inner full-detail envelope:** west `35.2875927826`, south `0.5592316943`, east `35.3235272174`, north `0.5951643057`.
- **Map zoom:** 12.8–20. The viewport may display less than the full envelope at any given time.

Several older README/status strings called this an **8 km × 8 km** map. That describes neither the current visible envelope nor its active inner/outer circles. Those user-facing claims were corrected. Some source harvests and data files extend beyond the visible envelope; a wider source extract does not expand the configured map coverage.

For context, OpenStreetMap's campus-area object is way `171569878`; current map-derived bounds are broader than the university's mapped campus perimeter, so the campus polygon should not be confused with the app's 2.3 km-radius neighborhood coverage.

## 2. Bundled data snapshot

Counts are from the checked-out project files, not claims of ground-truth completeness:

| Layer | Bundled count | Important limitation |
|---|---:|---|
| Building polygons (`campus-buildings.geojson`) | 5,559 | Mixed detected/OSM footprints; detection sources do not supply real building names. |
| Campus path features (`campus-paths.geojson`) | 38 | Several OSM and hand-digitized line segments; not a fully surveyed walkability network. |
| Road features (`roads.geojson`) | 178 | Separate stacked transport overlay contains 1,089 features. |
| Static POIs (`pois.json`) | 56 | Includes OSM-derived, curated, and Google Maps comparison records with different confidence levels. |
| Official campus units | 39 | Names are known; building assignments/coordinates are not published in the project sources. |
| Candidate name-bearing building features | 29 before this correction | Name-to-footprint placement is not equivalent to an official or surveyed building-name record. |

The app's local pedestrian graph is fragmented: the current path data produced 15 disconnected components in a connectivity audit. A Gate C start can be close to a mapped path yet still fail to connect to some facility paths; the routing code falls back to a public OSM routing service when the campus graph cannot produce a route. The audit does **not** justify drawing a guessed bridge between segments.

## 3. Corrections made

1. **Duplicate/misplaced name tags:** when a facility has a curated POI, its point label now takes priority over same-name polygon labels from candidate building geometries. This avoids rendering the same name at both a point and a footprint centroid, which can look like a displaced or mismatched tag.
2. **Gate C footprint misuse:** the name `Gate C` was attached to a polygon whose source is Google Open Buildings (a footprint-detection dataset, not a naming source) and whose centroid was about 55 m from the project's Gate C POI. The footprint remains, but its unsupported `Gate C` name/label was removed. The separate Gate C POI remains.
3. **Gate C confidence:** the Gate C point remains visible at its existing candidate location, but is now marked unverified in the static data and forced unverified if the Worker API returns it as verified.
4. **False verification defaults:** bundled POIs lacking a `verified: true` value are no longer silently promoted to verified.
5. **Stale scope wording:** the README and in-app data-status text now state the configured 2.0/2.3 km radii and the 4.6 km-wide outer envelope, and distinguish map extent from source-data harvest extent.

## 4. Build and browser QA

`npm ci` completed without reported dependency vulnerabilities, and `npm run build` passed. The existing browser test was stale: it expected a CyclOSM option that this project does not provide, and expected raster tiles on the vector-first Apple-style default. The test now checks the actual UoE Apple, Satellite and Hybrid styles and writes screenshots to a temporary directory.

The updated Chromium run passed **29/29 checks** against the local production preview. It exercised map rendering, the Gate C candidate and footprint data, GPS, search, place cards, walking directions, category filtering, style switching and a 414 px mobile viewport. Screenshots sampled the wide default, campus zoom 17.5 and mobile zoom 13.5. This does not replace the planned review at every listed zoom or a Gate C field survey.

The same browser suite passed against the Cloudflare Pages production alias after direct upload. The live deployment is `https://uoe-campus-maps-apple.pages.dev/` on branch `main`.

## 5. Gate C path and building names: what is and is not verified

The University of Eldoret security page names Gate A, Gate B and Gate C, but publishes no georeferenced gate coordinates or internal path geometry. A 2024 university hostel list describes a location as “Right Next to Gate C (Sogomo),” also without coordinates. A targeted visual check of the public Google Maps view shows the Gate C area and a route/path continuing into the campus, but that visual reference is **not** a license to copy its tiles or digitize proprietary geometry.

The project already has path lines near the current Gate C candidate marker, but the position is not supported by an official coordinate source and the walking graph has disconnected components. Therefore this release removes the misleading Gate C *building-footprint* label but does not claim that the Gate C route is completely surveyed or reliably connected end-to-end. The required next step for exact entrance placement and guaranteed pedestrian directions is an official georeferenced campus plan, a permitted open map edit, or a short field survey.

Likewise, official sources establish campus facility categories and some names (for example, the Library and Administration Block) but do not georeference each name to a particular building footprint. Building-detection geometry cannot supply that semantic identity. The map should keep unconfirmed footprints neutral until a building-by-building survey or official plan ties each name to a footprint.

## 6. Source use and multi-zoom basemaps

- **Google Maps:** used only for targeted visual/place verification. Do not bulk-scrape Places/map layers, copy Google tiles, redistribute screenshots as map data, or trace proprietary building/path geometry into the project.
- **OpenStreetMap:** community-maintained geometry under ODbL; retain attribution and respect database-license obligations. OSM's public raster tile service is for interactive use and prohibits bulk prefetch/scraping; obey its [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- **OpenStreetMap campus feature:** [way 171569878](https://www.openstreetmap.org/way/171569878).
- **University of Eldoret official sources:** [Office of the Principal Security Officer](https://uoeld.ac.ke/administration/office-principal-security-officer), [accredited hostels list (2024)](https://www.uoeld.ac.ke/sites/default/files/updates_downloads/2024-08/UPDATED%20ACCREDITED%20HOSTELS-%202024.pdf), and [University of Eldoret 2025 graduation bulletin](https://uoeld.ac.ke/sites/default/files/updates_downloads/2025-11/BULLETIN%20UOE%202025%20Final_compressed.pdf).
- **Other map styles:** the app has Map, Satellite and Hybrid modes. Satellite imagery is supplied by Esri; OSM standard raster is a separate interactive style. OpenFreeMap is a possible OSM-derived vector basemap alternative, subject to its current attribution/usage terms. These styles are not multiple copies of Google Maps.

## 7. Verification checklist before calling the map complete

- [ ] Walk/field-check the Gate C entrance point and trace the actual open pedestrian route from gate to campus destinations.
- [ ] Connect only path segments whose physical walkability and junctions are confirmed; test routes from Gate C to the Library, Clinic, Student Centre and each hostel cluster.
- [ ] Match every named campus facility to the correct individual footprint using signage, a current official site plan, or an on-site survey. Keep ambiguous footprints unnamed.
- [ ] Review the 56 bundled POIs for current name, position and open/closed status; preserve per-record provenance and confidence.
- [ ] Check surrounding building-name coverage separately from building-footprint coverage; most detection polygons have no authoritative name.
- [ ] Extend browser review to zooms 13, 15, 17, 19 and 20 on a phone-sized viewport; the automated run sampled 13.5, 14 and 17.5 and did not verify every label collision.
- [ ] Confirm all imagery/vector provider attribution and usage limits for production traffic and any offline package.

## Sources

1. University of Eldoret security responsibilities and Gate A/B/C naming: <https://uoeld.ac.ke/administration/office-principal-security-officer>
2. University of Eldoret accredited hostels list, 2024 (“Right Next to Gate C (Sogomo)”): <https://www.uoeld.ac.ke/sites/default/files/updates_downloads/2024-08/UPDATED%20ACCREDITED%20HOSTELS-%202024.pdf>
3. University of Eldoret graduation bulletin (institutional history and campus facilities): <https://uoeld.ac.ke/sites/default/files/updates_downloads/2025-11/BULLETIN%20UOE%202025%20Final_compressed.pdf>
4. OpenStreetMap University of Eldoret mapped area: <https://www.openstreetmap.org/way/171569878>
5. OpenStreetMap copyright and ODbL: <https://www.openstreetmap.org/copyright>
6. OSM tile usage policy: <https://operations.osmfoundation.org/policies/tiles/>
7. OpenFreeMap service/terms overview: <https://openfreemap.org/>
8. Project's current Google visual reference log: `docs/GOOGLE-COMPARISON-2026-12-18.md`.
