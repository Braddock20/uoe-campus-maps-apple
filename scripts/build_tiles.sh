#!/usr/bin/env bash
# Build UoE AOI vector tiles (MBTiles + PMTiles) from prepared GeoJSON in tiles/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p tiles
command -v tippecanoe >/dev/null || { echo "Install tippecanoe first"; exit 1; }

tippecanoe -o tiles/buildings.mbtiles -Z13 -z19 --drop-densest-as-needed -l buildings \
  -n "UoE Buildings" -A "Overture/Google/Microsoft/OSM" tiles/buildings.geojson
tippecanoe -o tiles/roads.mbtiles -Z10 -z19 -l roads -n "UoE Roads" tiles/roads.geojson
tippecanoe -o tiles/paths.mbtiles -Z13 -z19 -l paths -n "UoE Paths" tiles/paths.geojson
tippecanoe -o tiles/campus-verified.mbtiles -Z14 -z19 -l campus_verified \
  -n "UoE Campus Verified" tiles/campus-verified.geojson

tile-join -o tiles/uoe.mbtiles \
  tiles/buildings.mbtiles tiles/roads.mbtiles tiles/paths.mbtiles tiles/campus-verified.mbtiles
tile-join -o tiles/uoe.pmtiles tiles/uoe.mbtiles

echo "Built:"
ls -lh tiles/uoe.mbtiles tiles/uoe.pmtiles
