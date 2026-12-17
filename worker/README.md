# UoE Campus Maps — Backend API

A Cloudflare Worker (**`uoe-campus-api`**) backed by a single **Cloudflare D1** database.
It serves the "application-specific location information" store for the University of
Eldoret campus maps project: point-of-interest data for an 8 km × 8 km area around
main campus (Chepkoilel), the official University of Eldoret academic units list
(8 schools + 31 departments), and community-submitted locations from the field-survey
data-collection workflow.

No KV, no R2, no paid resources — **D1 only**.

- **Deployed URL:** `https://uoe-campus-api.talesapi.workers.dev`
- **D1 database:** `uoe-campus-db` — id `370354ef-598a-4225-a365-a2c870452caf`

## Quick start

```bash
cd worker
npm install

# local dev server against a local D1 copy
npx wrangler d1 execute uoe-campus-db --file=./schema.sql --local
npx wrangler dev

# deploy
export CLOUDFLARE_API_TOKEN=...   # account API token
export CLOUDFLARE_ACCOUNT_ID=...  # account id
npx wrangler deploy
```

## D1 binding

| Binding | Type        | Resource        |
| ------- | ----------- | --------------- |
| `DB`   | D1 Database | `uoe-campus-db` |

Declared in `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "uoe-campus-db"
database_id = "370354ef-598a-4225-a365-a2c870452caf"
```

## Schema

`worker/schema.sql` — three tables:

- **`poi`** — the OSM-derived places, keyed by `id` (e.g. `node-13447042963`).
  Has `category` and `(lat, lon)` indexes.
- **`unit`** — the official academic units. `lat`/`lon` are **nullable**: a unit whose
  position is not known is stored with `NULL` coordinates. No coordinate is ever invented.
- **`submission`** — community submissions, stored with `status = 'pending'`.

Apply it with:

```bash
npx wrangler d1 execute uoe-campus-db --file=./schema.sql --remote
```

## Seeding

The bulk-load endpoint is `POST /api/seed` and is protected by the `X-Seed-Key` header.

### Seed key

```
uoe-seed-2026
```

This is set as the Worker variable `SEED_KEY` in `wrangler.toml` (override it there or
with `wrangler secret put SEED_KEY` to rotate it). It only guards a bulk-insert endpoint
on an otherwise public, read-only API — it is not a credential for anything sensitive.

### Run the seed

```bash
cd worker
node seed.mjs                       # seeds the deployed worker and verifies counts
node seed.mjs --url http://127.0.0.1:8787   # seeds a local dev server
node seed.mjs --skip-verify
```

`seed.mjs` reads `public/data/pois.json` and `public/data/campus-units.json` from the
repo root, POSTs them to `/api/seed`, then checks `GET /api/health` for the expected
row counts. The endpoint uses `INSERT OR REPLACE`, so re-running is **idempotent** —
row counts stay the same and no duplicates appear.

Current seeded counts: **37 POIs**, **39 academic units**.

## API

All responses are JSON. CORS is enabled for all origins; `OPTIONS` preflight returns
`204`. Unknown routes return `404 {"error":"not found"}`, and every handler is
wrapped so a failure returns JSON (never a stack trace).

### `GET /api/health`

```json
{ "ok": true, "counts": { "poi": 37, "unit": 39, "submission": 1 } }
```

### `GET /api/pois`

Query parameters:

| Param        | Meaning                                                                 |
| ------------ | ----------------------------------------------------------------------- |
| `bbox`      | `west,south,east,north` in degrees. Points on the edge count as inside. |
| `categories`| Comma-separated category list, case-insensitive. Omit for all.          |
| `q`         | Case-insensitive substring match on name / label / subcategory / address. |

```json
{
  "total": 36,
  "features": [
    {
      "id": "node-13447042963",
      "name": "",
      "display_name": "Fuel station",
      "category": "Transport",
      "subcategory": "fuel",
      "label": "Fuel station",
      "lat": 0.5537186,
      "lon": 35.315667,
      "address": "",
      "city": "Eldoret",
      "phone": "",
      "website": "",
      "opening_hours": "",
      "source": "OpenStreetMap",
      "verified": true,
      "osm_type": "node",
      "osm_id": "13447042963",
      "campus": false
    }
  ]
}
```

### `GET /api/search`

Parameters: `q` (required text), optional `lat`/`lon` for distance, optional `limit`
(default 20, max 200).

Matches POI name / label / subcategory and academic-unit name. `distance_m` is the
great-circle distance in metres from `lat`/`lon`, rounded to the nearest metre, and is
`null` when no origin is given. Units are always returned even though their position is
unknown — they come back with `lat`/`lon` and `distance_m` set to `null`.

Results with a position come first (ascending distance), then the rest.

```json
{
  "results": [
    {
      "id": "department-of-mechanical-and-production-engineering",
      "name": "Department of Mechanical and Production Engineering",
      "category": "Education",
      "subcategory": "department",
      "label": "Department",
      "lat": null,
      "lon": null,
      "address": "",
      "source": "University of Eldoret",
      "verified": false,
      "distance_m": null,
      "kind": "unit"
    }
  ]
}
```

### `GET /api/units`

```json
{
  "units": [
    {
      "id": "school-of-engineering",
      "name": "School of Engineering",
      "level": "school",
      "parent": null,
      "source_url": "https://www.uoeld.ac.ke/school/school-of-engineering",
      "location": null,
      "verified": false,
      "description": "Academic school of the University of Eldoret"
    }
  ]
}
```

`location` is `[lon, lat]` or `null`.

### `POST /api/submissions`

Community "add a missing place" flow.

```json
{
  "name": "Mama Ilala Restaurant",
  "category": "Food",
  "lat": 0.5403,
  "lon": 35.2968,
  "note": "Local favourite, roadside",
  "contact": "+254700000000"
}
```

Validation (HTTP `400` with `{"error":"..."}` on failure):

- `name` non-empty after trimming
- `lat` between −90 and 90, `lon` between −180 and 180
- `category` one of: Food, Drinks, Nightlife, Accommodation, Attraction, Nature,
  Shopping, Healthcare, Education, Transport, Services

Success:

```json
{ "ok": true, "id": "5d573355-dcad-44d1-9624-e1271d59fe09", "status": "pending" }
```

Submissions are **not** promoted into the `poi` table automatically — they stay
`pending` until a human verifies them. They are deliberately excluded from
`/api/search` and `/api/pois`.

### `GET /api/submissions?status=pending`

Default status filter is `pending`.

```json
{
  "submissions": [
    {
      "id": "5d573355-dcad-44d1-9624-e1271d59fe09",
      "name": "Mama Ilala Restaurant",
      "category": "Food",
      "lat": 0.5403,
      "lon": 35.2968,
      "note": "Local favourite, roadside",
      "contact": "+254700000000",
      "status": "pending",
      "created_at": "2026-12-14T19:56:41.532Z"
    }
  ]
}
```

### `POST /api/seed`

One-time bulk load. Requires the `X-Seed-Key` header; without it (or with a wrong value)
the response is HTTP `401 {"error":"unauthorised"}`.

Body: `{ "pois": [...], "units": [...] }` — entries in the same shape as the
`public/data/pois.json` and `public/data/campus-units.json` entries.

```json
{ "ok": true, "inserted": { "poi": 37, "unit": 39 } }
```

## Files

| File               | Purpose                                              |
| ------------------ | ---------------------------------------------------- |
| `src/index.ts`     | The Worker: routing, validation, D1 queries.         |
| `wrangler.toml`    | Worker config — name, compatibility date, D1 binding. |
| `schema.sql`       | D1 schema for `poi`, `unit`, `submission`.        |
| `seed.mjs`         | Bulk-load script (Node, no dependencies).             |
| `README.md`        | This file.                                            |

## Data provenance

- POIs come from `public/data/pois.json`, harvested from OpenStreetMap (ODbL) for an
  8 km × 8 km area around the University of Eldoret main campus.
- Academic units come from `public/data/campus-units.json`, scraped from the official
  university website (`uoeld.ac.ke`). All 39 units are currently stored with a `NULL`
  position because their coordinates are not published — they are shown as known places
  without a map pin, never with an invented one.
