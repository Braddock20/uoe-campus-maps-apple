/**
 * Client-side walking router over the campus path network.
 * Used when both origin and destination are near the UoE campus so
 * directions follow real footpaths instead of only main roads.
 */
import type { Route, RouteStep } from "./types";

type Pt = [number, number]; // [lon, lat]

const CAMPUS_BBOX = { minLon: 35.300, maxLon: 35.312, minLat: 0.571, maxLat: 0.583 };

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
  return 2 * R * Math.asin(Math.sqrt(h));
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
const SNAP_M = 45;

function key(lon: number, lat: number): string {
  return `${lon.toFixed(5)},${lat.toFixed(5)}`;
}

/** Build graph from GeoJSON path LineStrings. Call once after paths load. */
export function buildCampusGraph(pathsGeojson: any): void {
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

  const features = pathsGeojson?.features ?? [];
  for (const ft of features) {
    if (ft.geometry?.type !== "LineString") continue;
    const coords: Pt[] = ft.geometry.coordinates;
    const name = ft.properties?.name || ft.properties?.highway || "path";
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      const na = ensureNode(a[0], a[1]);
      const nb = ensureNode(b[0], b[1]);
      const w = haversine_m(a, b);
      if (w < 0.5) continue;
      adj[na].push({ to: nb, weight: w, name });
      adj[nb].push({ to: na, weight: w, name });
    }
  }
  graphBuilt = nodes.length > 2;
}

function nearestNode(lon: number, lat: number): number | null {
  let best = -1;
  let bestD = SNAP_M;
  for (const n of nodes) {
    const d = haversine_m([lon, lat], [n.lon, n.lat]);
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best >= 0 ? best : null;
}

/** A* shortest path on the campus graph. Returns null if not possible. */
export function campusWalk(from: Pt, to: Pt): Route | null {
  if (!graphBuilt) return null;
  if (!nearCampus(from[0], from[1]) || !nearCampus(to[0], to[1])) return null;

  const start = nearestNode(from[0], from[1]);
  const goal = nearestNode(to[0], to[1]);
  if (start === null || goal === null) return null;
  if (start === goal) {
    return {
      geometry: [from, to],
      steps: [{
        instruction: "You are at your destination",
        street: "",
        distance_m: Math.round(haversine_m(from, to)),
        time_s: 30,
        maneuver_type: 4,
        lon: to[0],
        lat: to[1]
      }],
      distance_m: Math.round(haversine_m(from, to)),
      duration_s: 30,
      costing: "pedestrian",
      provider: "campus-paths",
      source: "campus-paths"
    };
  }

  // A*
  const open = new Set<number>([start]);
  const came = new Map<number, number>();
  const gScore = new Map<number, number>([[start, 0]]);
  const fScore = new Map<number, number>([[start, haversine_m([nodes[start].lon, nodes[start].lat], [nodes[goal].lon, nodes[goal].lat])]]);

  while (open.size) {
    let current = -1;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) { bestF = f; current = id; }
    }
    if (current === goal) {
      // reconstruct
      const pathIds: number[] = [current];
      while (came.has(current)) {
        current = came.get(current)!;
        pathIds.push(current);
      }
      pathIds.reverse();

      const geometry: Pt[] = [[from[0], from[1]]];
      for (const id of pathIds) geometry.push([nodes[id].lon, nodes[id].lat]);
      geometry.push([to[0], to[1]]);

      let dist = 0;
      const steps: RouteStep[] = [];
      let segName = "";
      let segStart = geometry[0];
      let segDist = 0;

      for (let i = 1; i < geometry.length; i++) {
        const d = haversine_m(geometry[i - 1], geometry[i]);
        dist += d;
        // name from edge if available
        const nName = i < pathIds.length
          ? (adj[pathIds[i - 1]]?.find(e => e.to === pathIds[i])?.name ?? "path")
          : "path";
        if (nName !== segName && segDist > 5) {
          steps.push({
            instruction: segName ? `Continue on ${segName}` : "Continue on footpath",
            street: segName,
            distance_m: Math.round(segDist),
            time_s: Math.round(segDist / 1.35),
            maneuver_type: 1,
            lon: segStart[0],
            lat: segStart[1]
          });
          segStart = geometry[i - 1];
          segDist = 0;
        }
        segName = nName;
        segDist += d;
      }
      if (segDist > 0) {
        steps.push({
          instruction: segName ? `Follow ${segName}` : "Follow footpath",
          street: segName,
          distance_m: Math.round(segDist),
          time_s: Math.round(segDist / 1.35),
          maneuver_type: 1,
          lon: segStart[0],
          lat: segStart[1]
        });
      }
      steps.push({
        instruction: "Arrive at your destination",
        street: "",
        distance_m: 0,
        time_s: 0,
        maneuver_type: 4,
        lon: to[0],
        lat: to[1]
      });

      return {
        geometry,
        steps,
        distance_m: Math.round(dist),
        duration_s: Math.round(dist / 1.35),
        costing: "pedestrian",
        provider: "campus-paths",
        source: "campus-paths"
      };
    }

    open.delete(current);
    const gCur = gScore.get(current) ?? Infinity;
    for (const e of adj[current]) {
      const tentative = gCur + e.weight;
      if (tentative < (gScore.get(e.to) ?? Infinity)) {
        came.set(e.to, current);
        gScore.set(e.to, tentative);
        fScore.set(e.to, tentative + haversine_m(
          [nodes[e.to].lon, nodes[e.to].lat],
          [nodes[goal].lon, nodes[goal].lat]
        ));
        open.add(e.to);
      }
    }
  }
  return null;
}
