# Campus detail and neighborhood coverage

## Anchor
UoE Clinic / Dispensary — `0.577198°N, 35.305560°E`  
Anchor for the campus full-detail radius and surrounding neighborhood map.
Configurable in `/data/map-grid-config.json`.

## Boundaries
| Zone | Radius | Role |
|------|--------|------|
| **Inner** | **2000 m** | Full detail: buildings, paths, POIs, search, verified facilities |
| **Outer** | **7700 m** | Camera-center limit includes all currently bundled walkable line geometry |

The map camera envelope is west `35.270637`, south `0.517831`, east
`35.342777`, north `0.610191`. This exposes the currently bundled path
geometry, including features extending beyond the earlier OSM query bounds;
building and verified facility coverage remains denser inside the inner radius.

## Behaviour
- No hard production circle lines (dev overlay: `window.__uoeShowBounds = true` then reload layers).
- MapLibre `maxBounds` covers the available neighborhood data; centre is soft-clamped to 7.7 km.
- Paths are loaded across the available neighborhood dataset, not restricted to the campus polygon.
- Themes (satellite, streets, etc.) do not change boundary geometry.

## Admin
Edit `public/data/map-grid-config.json`:
- `anchor`, `boundaries.inner.radius_m`, `boundaries.outer.radius_m`
- `transition_m`, `edge_fade_m`, camera limits
