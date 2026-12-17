# UoE Campus Maps — Android (MapLibre Native)

High-precision University of Eldoret map client.

## Features

- **MapLibre Native** vector rendering
- Basemaps: OpenStreetMap streets, **Esri World Imagery** satellite, hybrid
- Building footprints (GeoJSON now; PMTiles when published)
- **Campus verified** named facilities layer
- Footpaths overlay
- GPS location

## Requirements

- Android Studio Ladybug+ / JDK 17
- minSdk 26

## Open & run

1. Open the `android/` folder in Android Studio
2. Sync Gradle
3. Run on device or emulator

## Tiles

After running `scripts/build_tiles.sh` from the repo root:

1. Upload `tiles/uoe.pmtiles` to Cloudflare Pages/R2
2. Set `pmtilesUrl` in `MainActivity.kt`
3. Rebuild

## Attribution

- OpenStreetMap contributors (ODbL)
- Overture Maps / Google Open Buildings / Microsoft ML Buildings
- Esri World Imagery
