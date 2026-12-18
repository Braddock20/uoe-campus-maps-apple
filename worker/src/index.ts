/**
 * UoE Campus Maps — API Worker.
 *
 * Serves point-of-interest data, the official University of Eldoret academic
 * units list, and community submissions, from a single Cloudflare D1 database.
 */

export interface Env {
  DB: D1Database;
  SEED_KEY?: string;
}

interface PoiRow {
  id: string;
  name: string;
  display_name: string;
  category: string;
  subcategory: string;
  label: string;
  lat: number;
  lon: number;
  address: string;
  city: string;
  phone: string;
  website: string;
  opening_hours: string;
  source: string;
  verified: number;
  osm_type: string;
  osm_id: string;
  campus: number;
}

interface UnitRow {
  id: string;
  name: string;
  level: string;
  parent: string | null;
  source_url: string;
  lat: number | null;
  lon: number | null;
  description: string;
  verified: number;
}

interface SubmissionRow {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  note: string;
  contact: string;
  status: string;
  created_at: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Seed-Key',
  'Access-Control-Max-Age': '86400',
};

const SUBMISSION_CATEGORIES = [
  'Food',
  'Drinks',
  'Nightlife',
  'Accommodation',
  'Attraction',
  'Nature',
  'Shopping',
  'Healthcare',
  'Education',
  'Transport',
  'Services',
];

const DEFAULT_SEED_KEY = 'uoe-seed-2026';
const UNIT_SOURCE = 'University of Eldoret';
const EARTH_RADIUS_M = 6371008.8;
const MAX_SEARCH_LIMIT = 200;
const DEFAULT_SEARCH_LIMIT = 20;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function badRequest(message: string): Response {
  return json({ error: message }, 400);
}

/** Great-circle distance in metres, rounded to the nearest metre. */
function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c);
}

/** Escape LIKE wildcards so user text is matched literally. */
function likeTerm(text: string): string {
  return '%' + text.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
}

function toBool(value: unknown): boolean {
  return value === 1 || value === '1' || value === true;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Description for an academic unit, derived only from the unit data itself.
 * An explicit description in the payload always wins.
 */
function deriveUnitDescription(name: string, level: string, parentName: string | null): string {
  if (level === 'school') {
    return 'Academic school of the University of Eldoret';
  }
  if (parentName) {
    return 'Department within ' + parentName;
  }
  return 'Academic unit of the University of Eldoret';
}

interface SeedPoi {
  id: string;
  name: string;
  display_name: string;
  category: string;
  subcategory: string;
  label: string;
  lat: number;
  lon: number;
  address: string;
  city: string;
  phone: string;
  website: string;
  opening_hours: string;
  source: string;
  verified: number;
  osm_type: string;
  osm_id: string;
  campus: number;
}

interface SeedUnit {
  id: string;
  name: string;
  level: string;
  parent: string | null;
  source_url: string;
  lat: number | null;
  lon: number | null;
  description: string;
  verified: number;
}

async function handleHealth(env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT (SELECT COUNT(*) FROM poi) AS poi, (SELECT COUNT(*) FROM unit) AS unit, (SELECT COUNT(*) FROM submission) AS submission',
  ).first<{ poi: number; unit: number; submission: number }>();
  return json({
    ok: true,
    counts: {
      poi: Number(row?.poi ?? 0),
      unit: Number(row?.unit ?? 0),
      submission: Number(row?.submission ?? 0),
    },
  });
}

async function handlePois(env: Env, url: URL): Promise<Response> {
  const where: string[] = [];
  const binds: unknown[] = [];

  const bboxParam = url.searchParams.get('bbox');
  if (bboxParam !== null && bboxParam.trim() !== '') {
    const parts = bboxParam.split(',').map((p) => p.trim());
    if (parts.length !== 4) {
      return badRequest('bbox must be "west,south,east,north"');
    }
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) {
      return badRequest('bbox must contain four numbers');
    }
    const [west, south, east, north] = nums as [number, number, number, number];
    if (south > north) {
      return badRequest('bbox south must not be greater than north');
    }
    // Edge points count as inside.
    if (west <= east) {
      where.push('lat BETWEEN ? AND ?', 'lon BETWEEN ? AND ?');
      binds.push(south, north, west, east);
    } else {
      where.push('lat BETWEEN ? AND ?', '(lon >= ? OR lon <= ?)');
      binds.push(south, north, west, east);
    }
  }

  const categoriesParam = url.searchParams.get('categories');
  if (categoriesParam !== null && categoriesParam.trim() !== '') {
    const wanted = categoriesParam
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter((c) => c.length > 0);
    if (wanted.length > 0) {
      where.push('LOWER(category) IN (' + wanted.map(() => '?').join(',') + ')');
      binds.push(...wanted);
    }
  }

  const qParam = url.searchParams.get('q');
  if (qParam !== null && qParam.trim() !== '') {
    const term = likeTerm(qParam.trim().toLowerCase());
    where.push(
      "(LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(label) LIKE ? ESCAPE '\\' OR " +
        "LOWER(subcategory) LIKE ? ESCAPE '\\' OR LOWER(address) LIKE ? ESCAPE '\\')",
    );
    binds.push(term, term, term, term);
  }

  const sql =
    'SELECT id, name, display_name, category, subcategory, label, lat, lon, address, city, phone, ' +
    'website, opening_hours, source, verified, osm_type, osm_id, campus FROM poi' +
    (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY name LIMIT 5000';

  const { results } = await env.DB.prepare(sql).bind(...binds).all<PoiRow>();

  const features = results.map((row) => ({
    id: row.id,
    name: row.name,
    display_name: row.display_name,
    category: row.category,
    subcategory: row.subcategory,
    label: row.label,
    lat: row.lat,
    lon: row.lon,
    address: row.address,
    city: row.city,
    phone: row.phone,
    website: row.website,
    opening_hours: row.opening_hours,
    source: row.source,
    verified: toBool(row.verified),
    osm_type: row.osm_type,
    osm_id: row.osm_id,
    campus: toBool(row.campus),
  }));

  return json({ total: features.length, features });
}

async function handleSearch(env: Env, url: URL): Promise<Response> {
  const q = (url.searchParams.get('q') ?? '').trim();
  const limitParam = url.searchParams.get('limit');
  let limit = DEFAULT_SEARCH_LIMIT;
  if (limitParam !== null && limitParam.trim() !== '') {
    const parsed = Number(limitParam);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return badRequest('limit must be a positive number');
    }
    limit = Math.min(Math.floor(parsed), MAX_SEARCH_LIMIT);
  }

  const latParam = url.searchParams.get('lat');
  const lonParam = url.searchParams.get('lon');
  const hasLat = latParam !== null && latParam.trim() !== '';
  const hasLon = lonParam !== null && lonParam.trim() !== '';
  const originLat = hasLat ? Number(latParam) : null;
  const originLon = hasLon ? Number(lonParam) : null;
  if ((hasLat && !Number.isFinite(originLat)) || (hasLon && !Number.isFinite(originLon))) {
    return badRequest('lat and lon must be numbers');
  }
  const hasOrigin = hasLat && hasLon && originLat !== null && originLon !== null;

  const results: Array<{
    id: string;
    name: string;
    category: string;
    subcategory: string;
    label: string;
    lat: number | null;
    lon: number | null;
    address: string;
    source: string;
    verified: boolean;
    distance_m: number | null;
    kind: 'poi' | 'unit';
    _name: string;
  }> = [];

  if (q.length > 0) {
    const term = likeTerm(q.toLowerCase());

    const poiSql =
      'SELECT id, name, category, subcategory, label, lat, lon, address, source, verified FROM poi ' +
      "WHERE LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(label) LIKE ? ESCAPE '\\' OR LOWER(subcategory) LIKE ? ESCAPE '\\' LIMIT 500";
    const { results: poiRows } = await env.DB.prepare(poiSql).bind(term, term, term).all<PoiRow>();
    for (const row of poiRows) {
      results.push({
        id: row.id,
        name: row.name,
        category: row.category,
        subcategory: row.subcategory,
        label: row.label,
        lat: row.lat,
        lon: row.lon,
        address: row.address,
        source: row.source,
        verified: toBool(row.verified),
        distance_m:
          hasOrigin && originLat !== null && originLon !== null
            ? distanceMetres(originLat, originLon, row.lat, row.lon)
            : null,
        kind: 'poi',
        _name: row.name,
      });
    }

    const unitSql =
      'SELECT id, name, level, parent, source_url, lat, lon, description, verified FROM unit ' +
      "WHERE LOWER(name) LIKE ? ESCAPE '\\' LIMIT 500";
    const { results: unitRows } = await env.DB.prepare(unitSql).bind(term).all<UnitRow>();
    for (const row of unitRows) {
      const hasPosition = isFiniteNumber(row.lat) && isFiniteNumber(row.lon);
      results.push({
        id: row.id,
        name: row.name,
        category: 'Education',
        subcategory: row.level,
        label: row.level === 'school' ? 'School' : 'Department',
        lat: hasPosition ? (row.lat as number) : null,
        lon: hasPosition ? (row.lon as number) : null,
        address: '',
        source: UNIT_SOURCE,
        verified: toBool(row.verified),
        distance_m:
          hasOrigin && hasPosition && originLat !== null && originLon !== null
            ? distanceMetres(originLat, originLon, row.lat as number, row.lon as number)
            : null,
        kind: 'unit',
        _name: row.name,
      });
    }
  }

  // Positioned entries first (ascending distance), then the rest.
  results.sort((a, b) => {
    const aHas = a.lat !== null && a.lon !== null;
    const bHas = b.lat !== null && b.lon !== null;
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (a.distance_m !== null && b.distance_m !== null && a.distance_m !== b.distance_m) {
      return a.distance_m - b.distance_m;
    }
    return a._name.localeCompare(b._name, 'en', { sensitivity: 'base' });
  });

  return json({
    results: results.slice(0, limit).map(({ _name, ...rest }) => rest),
  });
}

async function handleUnits(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, level, parent, source_url, lat, lon, description, verified FROM unit ORDER BY level DESC, name',
  ).all<UnitRow>();

  const units = results.map((row) => ({
    id: row.id,
    name: row.name,
    level: row.level,
    parent: row.parent ?? null,
    source_url: row.source_url,
    location: isFiniteNumber(row.lat) && isFiniteNumber(row.lon) ? [row.lon as number, row.lat as number] : null,
    verified: toBool(row.verified),
    description: row.description,
  }));

  return json({ units });
}

async function handleSubmissionCreate(env: Env, request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('body must be valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('body must be a JSON object');
  }

  const payload = body as Record<string, unknown>;
  const name = text(payload.name).trim();
  const category = text(payload.category).trim();
  const note = text(payload.note).trim();
  const contact = text(payload.contact).trim();

  if (!name) {
    return badRequest('name is required');
  }
  const lat = payload.lat;
  const lon = payload.lon;
  if (!isFiniteNumber(lat) || lat < -90 || lat > 90) {
    return badRequest('lat must be a number between -90 and 90');
  }
  if (!isFiniteNumber(lon) || lon < -180 || lon > 180) {
    return badRequest('lon must be a number between -180 and 180');
  }
  if (!SUBMISSION_CATEGORIES.some((c) => c.toLowerCase() === category.toLowerCase())) {
    return badRequest('category must be one of: ' + SUBMISSION_CATEGORIES.join(', '));
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const canonicalCategory =
    SUBMISSION_CATEGORIES.find((c) => c.toLowerCase() === category.toLowerCase()) ?? category;

  await env.DB.prepare(
    'INSERT INTO submission (id, name, category, lat, lon, note, contact, status, created_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, name, canonicalCategory, lat, lon, note, contact, 'pending', createdAt)
    .run();

  return json({ ok: true, id, status: 'pending' }, 200);
}

async function handleSubmissionList(env: Env, url: URL): Promise<Response> {
  const status = (url.searchParams.get('status') ?? 'pending').trim() || 'pending';
  const { results } = await env.DB.prepare(
    'SELECT id, name, category, lat, lon, note, contact, status, created_at FROM submission WHERE status = ? ORDER BY created_at DESC, id',
  )
    .bind(status)
    .all<SubmissionRow>();

  return json({
    submissions: results.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      lat: row.lat,
      lon: row.lon,
      note: row.note,
      contact: row.contact,
      status: row.status,
      created_at: row.created_at,
    })),
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function handleSeed(env: Env, request: Request): Promise<Response> {
  const provided = request.headers.get('X-Seed-Key') ?? '';
  const expected = env.SEED_KEY ?? DEFAULT_SEED_KEY;
  if (!provided || !safeEqual(provided, expected)) {
    return json({ error: 'unauthorised' }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('body must be valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('body must be a JSON object');
  }

  const payload = body as Record<string, unknown>;
  const rawPois = Array.isArray(payload.pois) ? payload.pois : [];
  const rawUnits = Array.isArray(payload.units) ? payload.units : [];

  const unitNames = new Map<string, string>();
  for (const raw of rawUnits) {
    if (raw && typeof raw === 'object') {
      const unit = raw as Record<string, unknown>;
      const id = text(unit.id);
      if (id) unitNames.set(id, text(unit.name));
    }
  }

  const pois: SeedPoi[] = [];
  for (const raw of rawPois) {
    if (!raw || typeof raw !== 'object') {
      return badRequest('each poi must be an object');
    }
    const poi = raw as Record<string, unknown>;
    const id = text(poi.id).trim();
    if (!id) return badRequest('poi.id is required');
    const lat = poi.lat;
    const lon = poi.lon;
    if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) {
      return badRequest('poi.lat and poi.lon must be numbers');
    }
    pois.push({
      id,
      name: text(poi.name),
      display_name: text(poi.display_name) || text(poi.name),
      category: text(poi.category),
      subcategory: text(poi.subcategory),
      label: text(poi.label),
      lat,
      lon,
      address: text(poi.address),
      city: text(poi.city),
      phone: text(poi.phone),
      website: text(poi.website),
      opening_hours: text(poi.opening_hours),
      source: text(poi.source) || 'OpenStreetMap',
      verified: poi.verified === undefined ? 1 : toBool(poi.verified) ? 1 : 0,
      osm_type: text(poi.osm_type),
      osm_id: text(poi.osm_id),
      campus: poi.campus === undefined ? 0 : toBool(poi.campus) ? 1 : 0,
    });
  }

  const units: SeedUnit[] = [];
  for (const raw of rawUnits) {
    if (!raw || typeof raw !== 'object') {
      return badRequest('each unit must be an object');
    }
    const unit = raw as Record<string, unknown>;
    const id = text(unit.id).trim();
    if (!id) return badRequest('unit.id is required');
    const name = text(unit.name).trim();
    if (!name) return badRequest('unit.name is required');
    const level = text(unit.level) || 'department';
    const parent = unit.parent === undefined || unit.parent === null ? null : text(unit.parent);

    let lat: number | null = null;
    let lon: number | null = null;
    const location = unit.location;
    if (Array.isArray(location) && location.length >= 2) {
      const locLon = Number(location[0]);
      const locLat = Number(location[1]);
      if (Number.isFinite(locLon) && Number.isFinite(locLat)) {
        lon = locLon;
        lat = locLat;
      }
    }
    if (lat === null && isFiniteNumber(unit.lat)) lat = unit.lat;
    if (lon === null && isFiniteNumber(unit.lon)) lon = unit.lon;

    const parentName = parent ? unitNames.get(parent) ?? null : null;
    const description = text(unit.description) || deriveUnitDescription(name, level, parentName);

    units.push({
      id,
      name,
      level,
      parent,
      source_url: text(unit.source_url),
      lat,
      lon,
      description,
      verified: unit.verified === undefined ? 0 : toBool(unit.verified) ? 1 : 0,
    });
  }

  const statements: D1PreparedStatement[] = [];
  for (const poi of pois) {
    statements.push(
      env.DB.prepare(
        'INSERT OR REPLACE INTO poi (id, name, display_name, category, subcategory, label, lat, lon, address, city, phone, website, opening_hours, source, verified, osm_type, osm_id, campus) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        poi.id,
        poi.name,
        poi.display_name,
        poi.category,
        poi.subcategory,
        poi.label,
        poi.lat,
        poi.lon,
        poi.address,
        poi.city,
        poi.phone,
        poi.website,
        poi.opening_hours,
        poi.source,
        poi.verified,
        poi.osm_type,
        poi.osm_id,
        poi.campus,
      ),
    );
  }
  for (const unit of units) {
    statements.push(
      env.DB.prepare(
        'INSERT OR REPLACE INTO unit (id, name, level, parent, source_url, lat, lon, description, verified) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        unit.id,
        unit.name,
        unit.level,
        unit.parent,
        unit.source_url,
        unit.lat,
        unit.lon,
        unit.description,
        unit.verified,
      ),
    );
  }

  const CHUNK = 50;
  for (let i = 0; i < statements.length; i += CHUNK) {
    await env.DB.batch(statements.slice(i, i + CHUNK));
  }

  return json({ ok: true, inserted: { poi: pois.length, unit: units.length } });
}

async function ensureFootpathTable(env: Env): Promise<void> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS footpath (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT 'Footpath',
      highway TEXT NOT NULL DEFAULT 'footway',
      surface TEXT NOT NULL DEFAULT 'unpaved',
      source TEXT NOT NULL DEFAULT 'user-drawn',
      coordinates TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  ).run();
}

async function handlePathsList(env: Env): Promise<Response> {
  await ensureFootpathTable(env);
  const { results } = await env.DB.prepare(
    'SELECT id, name, highway, surface, source, coordinates, created_at, updated_at FROM footpath WHERE deleted = 0 ORDER BY created_at'
  ).all<{
    id: string; name: string; highway: string; surface: string; source: string;
    coordinates: string; created_at: string; updated_at: string;
  }>();

  const features = (results || []).map((row) => {
    let coords: [number, number][] = [];
    try { coords = JSON.parse(row.coordinates); } catch { coords = []; }
    return {
      type: 'Feature',
      id: row.id,
      properties: {
        id: row.id,
        name: row.name,
        highway: row.highway,
        surface: row.surface,
        source: row.source,
        user: true,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      geometry: { type: 'LineString', coordinates: coords },
    };
  });

  return json({ type: 'FeatureCollection', features });
}

async function handlePathCreate(env: Env, request: Request): Promise<Response> {
  await ensureFootpathTable(env);
  let body: unknown;
  try { body = await request.json(); } catch { return badRequest('body must be valid JSON'); }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('body must be a JSON object');
  }
  const payload = body as Record<string, unknown>;
  const coordsRaw = payload.coordinates ?? (payload.geometry as any)?.coordinates;
  if (!Array.isArray(coordsRaw) || coordsRaw.length < 2) {
    return badRequest('coordinates must be a LineString with at least 2 positions');
  }
  const coordinates: [number, number][] = [];
  for (const c of coordsRaw) {
    if (!Array.isArray(c) || c.length < 2 || typeof c[0] !== 'number' || typeof c[1] !== 'number') {
      return badRequest('each coordinate must be [lon, lat] numbers');
    }
    coordinates.push([c[0], c[1]]);
  }
  const id = text(payload.id).trim() || crypto.randomUUID();
  const name = text(payload.name).trim() || 'Footpath';
  const highway = text(payload.highway).trim() || 'footway';
  const surface = text(payload.surface).trim() || 'unpaved';
  const source = text(payload.source).trim() || 'user-drawn';
  const now = new Date().toISOString();

  await env.DB.prepare(
    'INSERT INTO footpath (id, name, highway, surface, source, coordinates, deleted, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)'
  ).bind(id, name, highway, surface, source, JSON.stringify(coordinates), now, now).run();

  return json({
    ok: true,
    feature: {
      type: 'Feature',
      id,
      properties: { id, name, highway, surface, source, user: true, created_at: now, updated_at: now },
      geometry: { type: 'LineString', coordinates },
    },
  }, 201);
}


async function handlePathUpdate(env: Env, id: string, request: Request): Promise<Response> {
  await ensureFootpathTable(env);
  if (!id) return badRequest('path id required');
  let body: unknown;
  try { body = await request.json(); } catch { return badRequest('body must be valid JSON'); }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('body must be a JSON object');
  }
  const payload = body as Record<string, unknown>;
  const coordsRaw = payload.coordinates ?? (payload.geometry as any)?.coordinates;
  if (!Array.isArray(coordsRaw) || coordsRaw.length < 2) {
    return badRequest('coordinates must be a LineString with at least 2 positions');
  }
  const coordinates: [number, number][] = [];
  for (const c of coordsRaw) {
    if (!Array.isArray(c) || c.length < 2 || typeof c[0] !== 'number' || typeof c[1] !== 'number') {
      return badRequest('each coordinate must be [lon, lat] numbers');
    }
    coordinates.push([c[0], c[1]]);
  }
  const name = text(payload.name).trim();
  const now = new Date().toISOString();
  if (name) {
    const result = await env.DB.prepare(
      'UPDATE footpath SET coordinates = ?, name = ?, updated_at = ? WHERE id = ? AND deleted = 0'
    ).bind(JSON.stringify(coordinates), name, now, id).run();
    if (!result.meta.changes) return json({ error: 'path not found' }, 404);
  } else {
    const result = await env.DB.prepare(
      'UPDATE footpath SET coordinates = ?, updated_at = ? WHERE id = ? AND deleted = 0'
    ).bind(JSON.stringify(coordinates), now, id).run();
    if (!result.meta.changes) return json({ error: 'path not found' }, 404);
  }
  return json({ ok: true, id, coordinates });
}

async function handlePathDelete(env: Env, id: string): Promise<Response> {
  await ensureFootpathTable(env);
  if (!id) return badRequest('path id required');
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    'UPDATE footpath SET deleted = 1, updated_at = ? WHERE id = ? AND deleted = 0'
  ).bind(now, id).run();
  if (!result.meta.changes) {
    return json({ error: 'path not found' }, 404);
  }
  return json({ ok: true, id, deleted: true });
}



export default {

  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, '') || '/';

      if (path === '/api/health') {
        if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
        return await handleHealth(env);
      }
      if (path === '/api/pois') {
        if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
        return await handlePois(env, url);
      }
      if (path === '/api/search') {
        if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
        return await handleSearch(env, url);
      }
      if (path === '/api/units') {
        if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
        return await handleUnits(env);
      }
      if (path === '/api/submissions') {
        if (request.method === 'GET') return await handleSubmissionList(env, url);
        if (request.method === 'POST') return await handleSubmissionCreate(env, request);
        return json({ error: 'method not allowed' }, 405);
      }
      if (path === '/api/paths') {
        if (request.method === 'GET') return await handlePathsList(env);
        if (request.method === 'POST') return await handlePathCreate(env, request);
        return json({ error: 'method not allowed' }, 405);
      }

      if (path.startsWith('/api/paths/')) {
        const id = decodeURIComponent(path.slice('/api/paths/'.length));
        if (request.method === 'DELETE') return await handlePathDelete(env, id);
        if (request.method === 'PUT') return await handlePathUpdate(env, id, request);
        return json({ error: 'method not allowed' }, 405);
      }

      if (path === '/api/seed') {
        if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
        return await handleSeed(env, request);
      }

      return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error('request failed', err);
      return json({ error: 'internal server error' }, 500);
    }
  },
};
