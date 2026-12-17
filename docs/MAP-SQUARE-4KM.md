# UoE 4 km × 4 km Map Territory

## Anchor building
- **Name:** UoE Clinic / Dispensary
- **Coordinates:** 0.577198°N, 35.305560°E
- **Why:** Closest named institutional building to the geographic centre of the campus boundary polygon. Administration Block is ~200 m north and was **not** assumed to be the centre.

## Square
- Side length: **4000.00 m** (validated geodesically; measured sides ≈ 3999.9998–4000.0000 m)
- Area: **16 km²**
- Centre = anchor centroid
- Boundary GeoJSON: `/data/map-square-boundary.geojson`
- Full config (admin-editable): `/data/map-grid-config.json`

## Camera
- Initial zoom fits the full square
- `minZoom` 12.5 prevents county/world view
- `maxBounds` locks pan inside the square
- "Reset to campus centre" returns to the anchor

## Data
Datasets are clipped to the square + 150 m processing buffer so roads crossing the edge remain intact. Visible territory stays 4 km × 4 km.

## Changing the anchor
1. Edit `public/data/map-grid-config.json` (or regenerate with the grid script).
2. Re-run data clip / tile build.
3. Deploy deliberately — do not silently swap production tiles.
