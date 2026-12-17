export const EARTH_RADIUS = 6371008.8;

export function haversine(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function formatDistance(metres: number): string {
  if (!isFinite(metres)) return "-";
  if (metres < 1000) return Math.round(metres) + " m";
  if (metres < 10000) return (metres / 1000).toFixed(1) + " km";
  return (metres / 1000).toFixed(0) + " km";
}

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds)) return "-";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return mins + " min";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h + " h " + (m ? m + " min" : "");
}

export function formatClock(seconds: number): string {
  const mins = Math.round(seconds / 60);
  return mins + " min";
}

export function bboxOf(map: any, pad = 0): [number, number, number, number] {
  const b = map.getBounds();
  const w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
  const dx = (e - w) * pad;
  const dy = (n - s) * pad;
  return [w - dx, s - dy, e + dx, n + dy];
}

export function inBbox(lon: number, lat: number, bbox: number[]): boolean {
  return lon >= bbox[0] && lat >= bbox[1] && lon <= bbox[2] && lat <= bbox[3];
}

/**
 * Two-boundary circular geographical system.
 * Inner = full detail; Outer = visual continuation. Same anchor centre.
 * Source of truth: /data/map-grid-config.json
 */
export const INNER_RADIUS_M = 2000.0;
export const OUTER_RADIUS_M = 2300.0;
export const MAP_SQUARE_SIDE_M = 4600.0;
export const COVERAGE_SPAN_KM = 4.6;

export const COVERAGE_CENTER: [number, number] = [35.30556, 0.577198];
export const ANCHOR_BUILDING = {
  id: "clinic",
  name: "UoE Clinic / Dispensary",
  lat: 0.577198,
  lon: 35.30556,
};

/** Bounding box of outer circle — MapLibre maxBounds (rectangular envelope). */
export const COVERAGE_BOUNDS: [[number, number], [number, number]] = [
  [35.284897700011385, 0.5565367484652511],
  [35.326222299988615, 0.597859251534749],
];

export const CAMERA = {
  center: COVERAGE_CENTER as [number, number],
  initialZoom: 13.4,
  minZoom: 12.8,
  maxZoom: 20,
};

/** Soft-clamp map centre so it cannot leave the outer circle. */
export function clampCenterToOuter(lon: number, lat: number): [number, number] {
  const d = haversine(ANCHOR_BUILDING.lat, ANCHOR_BUILDING.lon, lat, lon);
  if (d <= OUTER_RADIUS_M) return [lon, lat];
  const toRad = (x: number) => (x * Math.PI) / 180;
  const toDeg = (x: number) => (x * 180) / Math.PI;
  const br = Math.atan2(
    toRad(lon - ANCHOR_BUILDING.lon) * Math.cos(toRad(ANCHOR_BUILDING.lat)),
    toRad(lat - ANCHOR_BUILDING.lat)
  );
  const ang = OUTER_RADIUS_M / EARTH_RADIUS;
  const lat1 = toRad(ANCHOR_BUILDING.lat);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(br));
  const lon2 = toRad(ANCHOR_BUILDING.lon) + Math.atan2(
    Math.sin(br) * Math.sin(ang) * Math.cos(lat1),
    Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2)
  );
  return [toDeg(lon2), toDeg(lat2)];
}

export function compassIcon(heading: number | null): string {
  if (heading === null || !isFinite(heading)) return "arrow-up";
  const dirs = ["arrow-up", "arrow-up-right", "arrow-right", "arrow-down-right",
                "arrow-down", "arrow-down-left", "arrow-left", "arrow-up-left"];
  const idx = Math.round(((heading % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}
