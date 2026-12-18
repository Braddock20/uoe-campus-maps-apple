import type { Costing, Route, RouteStep } from "./types";
import { campusWalk, nearCampus, buildCampusGraph } from "./campusRouter";

export { buildCampusGraph, nearCampus };

const VALHALLA = "https://valhalla1.openstreetmap.de/route";
const OSRM_FOOT = "https://routing.openstreetmap.de/routed-foot/route/v1/foot";
const OSRM_BIKE = "https://routing.openstreetmap.de/routed-bike/route/v1/bike";
const OSRM_CAR = "https://routing.openstreetmap.de/routed-car/route/v1/driving";

export function decodePolyline(encoded: string, precision = 6): [number, number][] {
  let index = 0, lat = 0, lng = 0;
  const coordinates: [number, number][] = [];
  const factor = Math.pow(10, precision);
  while (index < encoded.length) {
    let result = 0, shift = 0, b: number;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);
    result = 0; shift = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);
    coordinates.push([lng / factor, lat / factor]);
  }
  return coordinates;
}

const COSTING_NAMES: Record<Costing, string> = {
  pedestrian: "Walking", bicycle: "Cycling", auto: "Driving"
};

/** Valhalla returns real turn-by-turn maneuvers, which is what the step list needs. */
async function valhalla(from: [number, number], to: [number, number], costing: Costing): Promise<Route | null> {
  const res = await fetch(VALHALLA, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      locations: [
        { lon: from[0], lat: from[1], type: "break" },
        { lon: to[0], lat: to[1], type: "break" }
      ],
      costing,
      directions_options: { units: "kilometers" },
      maneuvers: true
    })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const leg = data?.trip?.legs?.[0];
  if (!leg) return null;
  const steps: RouteStep[] = (leg.maneuvers ?? []).map((m: any) => ({
    instruction: m.instruction ?? "",
    street: (m.street_names ?? []).join(", ") || m.street_names?.[0] || "",
    distance_m: Math.round(m.distance ?? 0),
    time_s: Math.round(m.time ?? 0),
    maneuver_type: m.maneuver?.type ?? 0,
    maneuver_modifier: m.maneuver?.modifier,
    lon: m.lon ?? 0,
    lat: m.lat ?? 0
  }));
  return {
    geometry: decodePolyline(leg.shape ?? "", 6),
    steps,
    distance_m: Math.round((data.trip.summary.length ?? 0) * 1000),
    duration_s: Math.round(data.trip.summary.time ?? 0),
    costing,
    source: "Valhalla (OpenStreetMap pedestrian network)"
  };
}

/** OSRM public instance as a fallback when Valhalla is unreachable. */
async function osrm(from: [number, number], to: [number, number], costing: Costing): Promise<Route | null> {
  const base = costing === "pedestrian" ? OSRM_FOOT : costing === "bicycle" ? OSRM_BIKE : OSRM_CAR;
  const url = base + "/" + from[0] + "," + from[1] + ";" + to[0] + "," + to[1]
    + "?overview=full&geometries=geojson&steps=true";
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const leg = data?.routes?.[0];
  if (!leg) return null;
  const steps: RouteStep[] = (leg.legs?.[0]?.steps ?? []).map((s: any) => ({
    instruction: s.maneuver?.instruction ?? "",
    street: s.name ?? "",
    distance_m: Math.round(s.distance ?? 0),
    time_s: Math.round(s.duration ?? 0),
    maneuver_type: 0,
    lon: 0, lat: 0
  }));
  return {
    geometry: (leg.geometry?.coordinates ?? []).map((c: number[]) => [c[0], c[1]]),
    steps,
    distance_m: Math.round(leg.distance ?? 0),
    duration_s: Math.round(leg.duration ?? 0),
    costing,
    source: "OSRM (OpenStreetMap)"
  };
}

function snapEnds(r: Route, from: [number, number], to: [number, number]): Route {
  const geom = r.geometry?.length ? r.geometry.map(c => [c[0], c[1]] as [number, number]) : [];
  if (!geom.length) return { ...r, geometry: [from, to] };
  geom[0] = [from[0], from[1]];
  geom[geom.length - 1] = [to[0], to[1]];
  return { ...r, geometry: geom };
}

export async function fetchRoute(
  from: [number, number],
  to: [number, number],
  costing: Costing = "pedestrian"
): Promise<Route> {
  const candidates: Route[] = [];

  // 1) Campus A* — usually the shortest on-campus walk
  if (costing === "pedestrian" && nearCampus(from[0], from[1]) && nearCampus(to[0], to[1])) {
    try {
      const local = campusWalk(from, to);
      if (local && local.distance_m > 0) candidates.push(snapEnds(local, from, to));
    } catch { /* ignore */ }
  }

  // 2) OSRM foot/bike/car
  try {
    const o = await osrm(from, to, costing);
    if (o) candidates.push(snapEnds(o, from, to));
  } catch { /* ignore */ }

  // 3) Valhalla
  try {
    const v = await valhalla(from, to, costing);
    if (v) candidates.push(snapEnds(v, from, to));
  } catch { /* ignore */ }

  if (!candidates.length) {
    // Last resort: straight line so the thread always joins both markers
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(to[1] - from[1]);
    const dLon = toRad(to[0] - from[0]);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(from[1])) * Math.cos(toRad(to[1])) * Math.sin(dLon / 2) ** 2;
    const d = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
    return {
      geometry: [from, to],
      steps: [],
      distance_m: Math.round(d),
      duration_s: Math.round(d / 1.35),
      costing,
      source: "Direct",
    };
  }

  // Google-like behaviour: choose the shortest candidate
  candidates.sort((a, b) => a.distance_m - b.distance_m);
  return candidates[0];
}

export const COSTING_LABEL = COSTING_NAMES;

/** Rough walking-time estimate used before a route is calculated. */
export function estimateWalk(metres: number): number {
  return metres / 1.35; // ~4.9 km/h
}
