/**
 * Client-side walking router over the campus path + road network.
 * Prefers real footpaths; falls back to a shortest geometric path when needed.
 */
import type { Route, RouteStep } from "./types";

type Pt = [number, number]; // [lon, lat]

// Wide enough to cover UoE Chepkoilel main campus + immediate surroundings
const CAMPUS_BBOX = { minLon: 35.295, maxLon: 35.320, minLat: 0.565, maxLat: 0.590 };

export function nearCampus(lon: number, lat: number): boolean {
  return lon >= CAMPUS_BBOX.minLon && lon <= CAMPUS_BBOX.maxLon &&
         lat >= CAMPUS_BBOX.minLat && lat <= CAMPUS_BBOX.maxLat;
}

function haversine_m(a: Pt, b: Pt): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

interface Node {
  id: number;
  lon: number;
  lat: number;
}

interface Edge {
  to: number;
  weight: number;
  name: string;
}

let graphBuilt = false;
let nodes: Node[] = [];
let adj: Edge[][] = [];
const SNAP_M = 90;

function key(lon: number, lat: number): string {
  return `${lon.toFixed(5)},${lat.toFixed(5)}`;
}

/** Build graph from GeoJSON LineStrings (paths and optionally roads). */
export function buildCampusGraph(pathsGeojson: any, roadsGeojson?: any): void {
  nodes = [];
  adj = [];
  const idOf = new Map<string, number>();

  function ensureNode(lon: number, lat: number): number {
    const k = key(lon, lat);
    let id = idOf.get(k);
    if (id === undefined) {
      id = nodes.length;
      idOf.set(k, id);
      nodes.push({ id, lon, lat });
      adj.push([]);
    }
    return id;
  }

  function addLineString(coords: Pt[], name: string, factor = 1) {
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      const na = ensureNode(a[0], a[1]);
      const nb = ensureNode(b[0], b[1]);
      const w = haversine_m(a, b) * factor;
      if (w < 0.4) continue;
      adj[na].push({ to: nb, weight: w, name });
      adj[nb].push({ to: na, weight: w, name });
    }
  }

  for (const ft of pathsGeojson?.features ?? []) {
    if (ft.geometry?.type !== "LineString") continue;
    addLineString(ft.geometry.coordinates, ft.properties?.name || "path", 1);
  }
  // Roads as slightly costlier walking edges so paths are preferred when available
  for (const ft of roadsGeojson?.features ?? []) {
    if (ft.geometry?.type !== "LineString") continue;
    addLineString(ft.geometry.coordinates, ft.properties?.name || "road", 1.15);
  }

  // Link nearby nodes so disconnected path fragments still connect
  const LINK_M = 28;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = haversine_m([nodes[i].lon, nodes[i].lat], [nodes[j].lon, nodes[j].lat]);
      if (d > 0.5 && d < LINK_M) {
        adj[i].push({ to: j, weight: d * 1.05, name: "link" });
        adj[j].push({ to: i, weight: d * 1.05, name: "link" });
      }
    }
  }

  graphBuilt = nodes.length > 2;
}

function nearestNode(lon: number, lat: number): number | null {
  let best = -1;
  let bestD = Infinity;
  for (const n of nodes) {
    const d = haversine_m([lon, lat], [n.lon, n.lat]);
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  if (best < 0 || bestD > SNAP_M) return null;
  return best;
}

/** A* shortest path. Always returns geometry that starts at `from` and ends at `to`. */
export function campusWalk(from: Pt, to: Pt): Route | null {
  if (!graphBuilt) return null;
  if (!nearCampus(from[0], from[1]) || !nearCampus(to[0], to[1])) return null;

  const start = nearestNode(from[0], from[1]);
  const goal = nearestNode(to[0], to[1]);

  // Straight-line fallback when graph cannot snap (still joins the two points)
  if (start === null || goal === null) {
    const d = haversine_m(from, to);
    return {
      geometry: [from, to],
      steps: [{
        instruction: "Walk to destination",
        street: "",
        distance_m: Math.round(d),
        time_s: Math.round(d / 1.35),
        maneuver_type: 0,
        lon: to[0],
        lat: to[1],
      }],
      distance_m: Math.round(d),
      duration_s: Math.round(d / 1.35),
      costing: "pedestrian",
      source: "Direct walk",
    };
  }

  if (start === goal) {
    const d = haversine_m(from, to);
    return {
      geometry: [from, to],
      steps: [{
        instruction: "Walk to destination",
        street: "",
        distance_m: Math.round(d),
        time_s: Math.round(d / 1.35),
        maneuver_type: 0,
        lon: to[0],
        lat: to[1],
      }],
      distance_m: Math.round(d),
      duration_s: Math.round(d / 1.35),
      costing: "pedestrian",
      source: "Campus paths",
    };
  }

  const N = nodes.length;
  const gScore = new Float64Array(N).fill(Infinity);
  const fScore = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  gScore[start] = 0;
  fScore[start] = haversine_m([nodes[start].lon, nodes[start].lat], [nodes[goal].lon, nodes[goal].lat]);

  // Binary-ish open set via array (campus graph is small)
  const open: number[] = [start];

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
    const current = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (closed[current]) continue;
    if (current === goal) break;
    closed[current] = 1;
    for (const e of adj[current]) {
      if (closed[e.to]) continue;
      const tentative = gScore[current] + e.weight;
      if (tentative >= gScore[e.to]) continue;
      came[e.to] = current;
      gScore[e.to] = tentative;
      fScore[e.to] =
        tentative +
        haversine_m([nodes[e.to].lon, nodes[e.to].lat], [nodes[goal].lon, nodes[goal].lat]);
      open.push(e.to);
    }
  }

  if (came[goal] < 0 && start !== goal) {
    // Graph path failed — shortest is still the direct segment
    const d = haversine_m(from, to);
    return {
      geometry: [from, to],
      steps: [{
        instruction: "Walk to destination",
        street: "",
        distance_m: Math.round(d),
        time_s: Math.round(d / 1.35),
        maneuver_type: 0,
        lon: to[0],
        lat: to[1],
      }],
      distance_m: Math.round(d),
      duration_s: Math.round(d / 1.35),
      costing: "pedestrian",
      source: "Direct walk",
    };
  }

  const chain: number[] = [];
  let cur = goal;
  while (cur !== -1) {
    chain.push(cur);
    if (cur === start) break;
    cur = came[cur];
  }
  chain.reverse();

  const geometry: Pt[] = [from];
  for (const id of chain) geometry.push([nodes[id].lon, nodes[id].lat]);
  geometry.push(to);

  // Deduplicate consecutive duplicates
  const cleaned: Pt[] = [];
  for (const p of geometry) {
    const last = cleaned[cleaned.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) cleaned.push(p);
  }

  let dist = 0;
  for (let i = 0; i < cleaned.length - 1; i++) dist += haversine_m(cleaned[i], cleaned[i + 1]);

  const steps: RouteStep[] = [{
    instruction: "Follow the campus path to your destination",
    street: "",
    distance_m: Math.round(dist),
    time_s: Math.round(dist / 1.35),
    maneuver_type: 0,
    lon: to[0],
    lat: to[1],
  }];

  return {
    geometry: cleaned,
    steps,
    distance_m: Math.round(dist),
    duration_s: Math.round(dist / 1.35),
    costing: "pedestrian",
    source: "Campus shortest path",
  };
}
