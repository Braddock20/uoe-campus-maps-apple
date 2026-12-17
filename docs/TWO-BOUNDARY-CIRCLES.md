# Two-boundary circular geographical system

## Anchor
UoE Clinic / Dispensary — `0.577198°N, 35.305560°E`  
Shared centre of both circles. Configurable in `/data/map-grid-config.json`.

## Boundaries
| Zone | Radius | Role |
|------|--------|------|
| **Inner** | **2000 m** | Full detail: buildings, paths, POIs, search, verified facilities |
| **Outer** | **2300 m** | Visual continuation: satellite + major roads + sparse landmarks |

Campus property max extent from anchor ≈ 900 m → **fits inside inner circle**.

## Behaviour
- No hard production circle lines (dev overlay: `window.__uoeShowBounds = true` then reload layers).
- MapLibre `maxBounds` = outer circle envelope; centre soft-clamped to outer radius.
- Outer-zone buildings drawn at lower opacity; paths restricted to inner zone.
- Themes (satellite, streets, etc.) do not change boundary geometry.

## Admin
Edit `public/data/map-grid-config.json`:
- `anchor`, `boundaries.inner.radius_m`, `boundaries.outer.radius_m`
- `transition_m`, `edge_fade_m`, camera limits
