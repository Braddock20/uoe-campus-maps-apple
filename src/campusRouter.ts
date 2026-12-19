/**
 * Pedestrian router over EVERY mapped walkable layer (hand-drawn campus paths, OSM roads,
 * Overture road/footpath segments, OSM paths, traced footpaths).
 *
 * What it does differently from the old router:
 *  - all layers are merged into one graph (the old one only saw ~38 hand-drawn paths);
 *  - lines that cross are split at the crossing, and loose path ends within a few metres of
 *    another path are joined (T-junctions), so short footpaths are no longer "invisible";
 *  - start and destination snap to the nearest point ON a path (not just the nearest vertex),
 *    trying several candidate paths at once, like Google Maps;
 *  - geometry always starts exactly at `from` and ends exactly at `to`.
 */
import type { Route, RouteStep } from "./types";
import { COVERAGE_BOUNDS } from "./geo";

type Pt = [number, number]; // [lon, lat]

// local metric plane around the campus
const LON0 = 35.3056, LAT0 = 0.5772;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110574;
const toXY = (p: Pt): Pt => [(p[0] - LON0) * KX, (p[1] - LAT0) * KY];
const toLL = (x: number, y: number): Pt => [x / KX + LON0, y / KY + LAT0];

/** Keep local routing enabled throughout the same envelope as the map camera. */
const [[MIN_LON, MIN_LAT], [MAX_LON, MAX_LAT]] = COVERAGE_BOUNDS;
export function nearCampus(lon: number, lat: number): boolean {
  return lon >= MIN_LON && lon <= MAX_LON && lat >= MIN_LAT && lat <= MAX_LAT;
}

export function distM(a: Pt, b: Pt): number {
  const dx = (a[0] - b[0]) * KX, dy = (a[1] - b[1]) * KY;
  return Math.hypot(dx, dy);
}

/** Walking cost multiplier per road/path class (1 = ideal footpath). */
const WALKABLE: Record<string, number> = {
  footway: 1, path: 1, pedestrian: 1, sidewalk: 1, crossing: 1, cycleway: 1.05, bridleway: 1.15,
  steps: 1.5, track: 1.1, living_street: 1.05, service: 1.08, residential: 1.08,
  unclassified: 1.1, tertiary: 1.12, road: 1.15, secondary: 1.35, primary: 1.7, trunk: 2.6,
};
const BLOCKED = /motorway|rail|subway|construction|proposed|abandoned|ferry/;

interface Line { pts: Pt[]; factor: number; name: string; }
interface Source { key: string; fc: any; prefer: number; }

let sources: Source[] = [];
let dirty = true;

/** Add / replace one network layer. `prefer` < 1 makes that layer more attractive. */
export function setNetwork(key: string, fc: any, prefer = 1): void {
  sources = sources.filter(s => s.key !== key);
  if (fc?.features?.length) sources.push({ key, fc, prefer });
  dirty = true;
}

/** Backwards compatible entry point used by App.tsx. */
export function buildCampusGraph(pathsGeojson: any, roadsGeojson?: any): void {
  setNetwork("paths", pathsGeojson, 0.9);
  setNetwork("roads", roadsGeojson, 1);
  ensureGraph();
}

export function graphStats() {
  ensureGraph();
  return { nodes: nodeX.length, edges: eA.length, sources: sources.map(s => s.key) };
}

// ---------------------------------------------------------------- graph storage
let nodeX: number[] = [], nodeY: number[] = [];
let eA: number[] = [], eB: number[] = [], eLen: number[] = [], eCost: number[] = [], eName: string[] = [];
let adj: number[][] = [];
let edgeGrid = new Map<string, number[]>();
const CELL = 30;
const ck = (cx: number, cy: number) => cx + "," + cy;

function extractLines(): Line[] {
  const out: Line[] = [];
  for (const s of sources) {
    for (const ft of s.fc.features ?? []) {
      const g = ft?.geometry; if (!g) continue;
      const pr = ft.properties ?? {};
      if (pr.subtype === "rail" || pr.subtype === "water") continue;
      const klass = String(pr.class ?? pr.highway ?? pr.subclass ?? "path").toLowerCase();
      let f = WALKABLE[klass];
      if (f === undefined) { if (BLOCKED.test(klass)) continue; f = 1.2; }
      if (pr.source === "user-drawn" || pr.user === true) f = Math.min(f, 0.85);
      const parts: Pt[][] = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
      for (const part of parts) {
        if (!part || part.length < 2) continue;
        out.push({ pts: part.map((c: number[]) => [c[0], c[1]] as Pt), factor: f * s.prefer, name: String(pr.name ?? "") });
      }
    }
  }
  return out;
}

interface Seg { l: number; i: number; ax: number; ay: number; bx: number; by: number; }
interface Ins { t: number; x: number; y: number; }

function segIntersect(a: Seg, b: Seg): { u: number; v: number; x: number; y: number } | null {
  const rx = a.bx - a.ax, ry = a.by - a.ay, sx = b.bx - b.ax, sy = b.by - b.ay;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = b.ax - a.ax, qy = b.ay - a.ay;
  const u = (qx * sy - qy * sx) / den, v = (qx * ry - qy * rx) / den;
  if (u <= 0.002 || u >= 0.998 || v <= 0.002 || v >= 0.998) return null;
  return { u, v, x: a.ax + u * rx, y: a.ay + u * ry };
}

function projectOnSeg(px: number, py: number, s: Seg) {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = s.ax + t * dx, y = s.ay + t * dy;
  return { t, x, y, d: Math.hypot(px - x, py - y) };
}

const JOIN_M = 7; // loose path ends this close to another path get joined

function ensureGraph(): void {
  if (!dirty) return;
  dirty = false;
  nodeX = []; nodeY = []; eA = []; eB = []; eLen = []; eCost = []; eName = []; adj = []; edgeGrid = new Map();

  const lines = extractLines();
  // metric copies
  const xy: Pt[][] = lines.map(l => l.pts.map(toXY));

  // ---- spatial grid of raw segments
  const segs: Seg[] = [];
  const segIndex: number[][] = xy.map(() => []);
  const grid = new Map<string, number[]>();
  xy.forEach((pts, l) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const id = segs.length;
      const s: Seg = { l, i, ax: pts[i][0], ay: pts[i][1], bx: pts[i + 1][0], by: pts[i + 1][1] };
      segs.push(s); segIndex[l][i] = id;
      const x0 = Math.floor(Math.min(s.ax, s.bx) / CELL), x1 = Math.floor(Math.max(s.ax, s.bx) / CELL);
      const y0 = Math.floor(Math.min(s.ay, s.by) / CELL), y1 = Math.floor(Math.max(s.ay, s.by) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const k = ck(cx, cy); const arr = grid.get(k); if (arr) arr.push(id); else grid.set(k, [id]);
      }
    }
  });

  const ins = new Map<number, Ins[]>();
  const addIns = (id: number, t: number, x: number, y: number) => {
    const a = ins.get(id); if (a) a.push({ t, x, y }); else ins.set(id, [{ t, x, y }]);
  };

  // ---- 1) split lines where they cross
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    const seen = new Set<number>();
    const x0 = Math.floor(Math.min(s.ax, s.bx) / CELL), x1 = Math.floor(Math.max(s.ax, s.bx) / CELL);
    const y0 = Math.floor(Math.min(s.ay, s.by) / CELL), y1 = Math.floor(Math.max(s.ay, s.by) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      for (const sj of grid.get(ck(cx, cy)) ?? []) {
        if (sj <= si || seen.has(sj)) continue; seen.add(sj);
        const o = segs[sj];
        if (o.l === s.l && Math.abs(o.i - s.i) <= 1) continue;
        const hit = segIntersect(s, o);
        if (hit) { addIns(si, hit.u, hit.x, hit.y); addIns(sj, hit.v, hit.x, hit.y); }
      }
    }
  }

  // ---- 2) join loose ends to the nearest other path (T-junction / small gaps)
  const links: { a: Pt; b: Pt; factor: number; name: string }[] = [];
  xy.forEach((pts, l) => {
    for (const end of [0, pts.length - 1]) {
      const px = pts[end][0], py = pts[end][1];
      let best: { sj: number; t: number; x: number; y: number; d: number } | null = null;
      const cx0 = Math.floor((px - JOIN_M) / CELL), cx1 = Math.floor((px + JOIN_M) / CELL);
      const cy0 = Math.floor((py - JOIN_M) / CELL), cy1 = Math.floor((py + JOIN_M) / CELL);
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
        for (const sj of grid.get(ck(cx, cy)) ?? []) {
          const o = segs[sj];
          if (o.l === l) continue;
          const pr = projectOnSeg(px, py, o);
          if (pr.d < JOIN_M && (!best || pr.d < best.d)) best = { sj, ...pr };
        }
      }
      if (best && best.d > 0.05) {
        addIns(best.sj, best.t, best.x, best.y);
        links.push({ a: [px, py], b: [best.x, best.y], factor: lines[l].factor, name: lines[l].name });
      }
    }
  });

  // ---- 3) rebuild vertex lists with the inserted points and create nodes / edges
  const nodeGrid = new Map<string, number[]>();
  const nodeAt = (x: number, y: number): number => {
    const cx = Math.floor(x / 2), cy = Math.floor(y / 2);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const id of nodeGrid.get(ck(cx + dx, cy + dy)) ?? []) {
        if (Math.hypot(nodeX[id] - x, nodeY[id] - y) < 0.7) return id;
      }
    }
    const id = nodeX.length; nodeX.push(x); nodeY.push(y); adj.push([]);
    const k = ck(cx, cy); const arr = nodeGrid.get(k); if (arr) arr.push(id); else nodeGrid.set(k, [id]);
    return id;
  };
  const addEdge = (ax: number, ay: number, bx: number, by: number, factor: number, name: string) => {
    const a = nodeAt(ax, ay), b = nodeAt(bx, by);
    if (a === b) return;
    const len = Math.hypot(nodeX[a] - nodeX[b], nodeY[a] - nodeY[b]);
    if (len < 0.05) return;
    const e = eA.length;
    eA.push(a); eB.push(b); eLen.push(len); eCost.push(len * factor); eName.push(name);
    adj[a].push(e); adj[b].push(e);
    const x0 = Math.floor(Math.min(nodeX[a], nodeX[b]) / CELL), x1 = Math.floor(Math.max(nodeX[a], nodeX[b]) / CELL);
    const y0 = Math.floor(Math.min(nodeY[a], nodeY[b]) / CELL), y1 = Math.floor(Math.max(nodeY[a], nodeY[b]) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = ck(cx, cy); const arr = edgeGrid.get(k); if (arr) arr.push(e); else edgeGrid.set(k, [e]);
    }
  };

  xy.forEach((pts, l) => {
    const L = lines[l];
    const verts: Pt[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      verts.push(pts[i]);
      const extra = ins.get(segIndex[l][i]);
      if (extra) { extra.sort((p, q) => p.t - q.t); for (const e of extra) verts.push([e.x, e.y]); }
    }
    verts.push(pts[pts.length - 1]);
    for (let i = 0; i < verts.length - 1; i++) addEdge(verts[i][0], verts[i][1], verts[i + 1][0], verts[i + 1][1], L.factor, L.name);
  });
  for (const lk of links) addEdge(lk.a[0], lk.a[1], lk.b[0], lk.b[1], lk.factor, lk.name);

  // ---- 4) bridge small disconnected pieces to the main network when the gap is tiny
  const BRIDGE_M = 14;
  const comp = components();
  if (comp.sizes.length > 1) {
    let main = 0; comp.sizes.forEach((sz, i) => { if (sz > comp.sizes[main]) main = i; });
    const byComp = new Map<number, number[]>();
    comp.id.forEach((c, n) => { const a = byComp.get(c); if (a) a.push(n); else byComp.set(c, [n]); });
    const mainNodes = byComp.get(main) ?? [];
    for (const [c, ns] of byComp) {
      if (c === main) continue;
      let best = BRIDGE_M + 1, ba = -1, bb = -1;
      for (const a of ns) for (const b of mainNodes) {
        const d = Math.hypot(nodeX[a] - nodeX[b], nodeY[a] - nodeY[b]);
        if (d < best) { best = d; ba = a; bb = b; }
      }
      if (ba >= 0 && best <= BRIDGE_M) addEdge(nodeX[ba], nodeY[ba], nodeX[bb], nodeY[bb], 2.0, "");
    }
  }
}

// ---------------------------------------------------------------- snapping
interface Snap { e: number; t: number; x: number; y: number; d: number; }

function snapCandidates(x: number, y: number, maxD = 220, keep = 4): Snap[] {
  const r = Math.ceil(maxD / CELL);
  const cx0 = Math.floor(x / CELL), cy0 = Math.floor(y / CELL);
  const seen = new Set<number>();
  const found: Snap[] = [];
  for (let cx = cx0 - r; cx <= cx0 + r; cx++) for (let cy = cy0 - r; cy <= cy0 + r; cy++) {
    for (const e of edgeGrid.get(ck(cx, cy)) ?? []) {
      if (seen.has(e)) continue; seen.add(e);
      const ax = nodeX[eA[e]], ay = nodeY[eA[e]], bx = nodeX[eB[e]], by = nodeY[eB[e]];
      const pr = projectOnSeg(x, y, { l: 0, i: 0, ax, ay, bx, by });
      if (pr.d <= maxD) found.push({ e, t: pr.t, x: pr.x, y: pr.y, d: pr.d });
    }
  }
  found.sort((a, b) => a.d - b.d);
  if (!found.length) return [];
  const lim = found[0].d + 25;
  return found.filter(f => f.d <= lim).slice(0, keep);
}

// ---------------------------------------------------------------- A*
class Heap {
  k: number[] = []; v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const k = this.k, v = this.v; const top = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

const ACCESS = 1.7;      // walking off the mapped network costs more than walking on a path
const DIRECT_HOP_M = 45; // very short hops may go straight when it is clearly shorter

interface TmpEdge { to: number; w: number; name: string; }

function cardinal(b: number): string {
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(((b % 360) + 360) % 360 / 45) % 8];
}

/** Route from `from` to `to` over the merged path network. Always starts at `from`, ends at `to`. */
export function campusWalk(from: Pt, to: Pt): Route | null {
  ensureGraph();
  if (nodeX.length < 2) return null;
  if (!nearCampus(from[0], from[1]) || !nearCampus(to[0], to[1])) return null;

  const [sx, sy] = toXY(from), [gx, gy] = toXY(to);
  const straight = Math.hypot(gx - sx, gy - sy);
  const N = nodeX.length;
  const S = N, G = N + 1; // virtual start / goal
  const tmpPos: Pt[] = [[sx, sy], [gx, gy]];
  const tmp = new Map<number, TmpEdge[]>();
  const link = (a: number, b: number, w: number, name: string) => {
    (tmp.get(a) ?? (tmp.set(a, []), tmp.get(a)!)).push({ to: b, w, name });
    (tmp.get(b) ?? (tmp.set(b, []), tmp.get(b)!)).push({ to: a, w, name });
  };
  const posOf = (u: number): Pt => (u < N ? [nodeX[u], nodeY[u]] : tmpPos[u - N]);

  const sSnaps = snapCandidates(sx, sy), gSnaps = snapCandidates(gx, gy);
  if (!sSnaps.length || !gSnaps.length) return null;

  const mk = (sn: Snap, anchor: number, ax: number, ay: number) => {
    const v = N + tmpPos.length; tmpPos.push([sn.x, sn.y]);
    const e = sn.e, fac = eCost[e] / eLen[e];
    link(v, eA[e], sn.t * eLen[e] * fac, eName[e]);
    link(v, eB[e], (1 - sn.t) * eLen[e] * fac, eName[e]);
    link(anchor, v, Math.hypot(sn.x - ax, sn.y - ay) * ACCESS + 0.01, "");
    return { v, sn, fac };
  };
  const sv = sSnaps.map(s => mk(s, S, sx, sy));
  const gv = gSnaps.map(g => mk(g, G, gx, gy));
  for (const a of sv) for (const b of gv) {
    if (a.sn.e === b.sn.e) link(a.v, b.v, Math.abs(a.sn.t - b.sn.t) * eLen[a.sn.e] * a.fac, eName[a.sn.e]);
  }
  if (straight <= DIRECT_HOP_M) link(S, G, straight * 1.35, "");

  const total = N + tmpPos.length;
  const g = new Float64Array(total).fill(Infinity);
  const came = new Int32Array(total).fill(-1);
  const camName: string[] = new Array(total).fill("");
  const done = new Uint8Array(total);
  const heap = new Heap();
  g[S] = 0; heap.push(straight * 0.85, S);
  const H = (u: number) => { const p = posOf(u); return Math.hypot(p[0] - gx, p[1] - gy) * 0.85; };

  let reached = false;
  while (heap.size) {
    const u = heap.pop();
    if (done[u]) continue; done[u] = 1;
    if (u === G) { reached = true; break; }
    if (u < N) {
      for (const e of adj[u]) {
        const v = eA[e] === u ? eB[e] : eA[e];
        const nd = g[u] + eCost[e];
        if (nd < g[v]) { g[v] = nd; came[v] = u; camName[v] = eName[e]; heap.push(nd + H(v), v); }
      }
    }
    for (const t of tmp.get(u) ?? []) {
      const nd = g[u] + t.w;
      if (nd < g[t.to]) { g[t.to] = nd; came[t.to] = u; camName[t.to] = t.name; heap.push(nd + H(t.to), t.to); }
    }
  }
  if (!reached) return null;

  // ---- reconstruct
  const chain: number[] = [];
  for (let c = G; c !== -1; c = came[c]) { chain.push(c); if (c === S) break; }
  chain.reverse();
  const pts: Pt[] = chain.map(u => posOf(u));
  const hopNames: string[] = chain.map(u => camName[u]);
  pts[0] = [sx, sy]; pts[pts.length - 1] = [gx, gy];

  // drop duplicate points
  const P: Pt[] = [], N2: string[] = [];
  pts.forEach((p, i) => {
    const l = P[P.length - 1];
    if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > 0.05) { P.push(p); N2.push(hopNames[i]); }
  });
  if (P.length < 2) { P.push([gx, gy]); N2.push(""); }

  let dist = 0;
  const cum: number[] = [0];
  for (let i = 1; i < P.length; i++) { dist += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); cum.push(dist); }

  const steps = buildSteps(P, N2, cum);
  const geometry: Pt[] = P.map(p => toLL(p[0], p[1]));
  return {
    geometry, steps,
    distance_m: Math.round(dist), duration_s: Math.round(dist / 1.35),
    costing: "pedestrian", source: "UoE path network",
  };
}

/** A plain straight thread (used only when nothing is mapped between the two points). */
export function directRoute(from: Pt, to: Pt): Route {
  const d = distM(from, to);
  return {
    geometry: [from, to],
    steps: [{ instruction: "Walk straight to your destination", street: "", distance_m: Math.round(d), time_s: Math.round(d / 1.35), maneuver_type: 0, lon: to[0], lat: to[1] }],
    distance_m: Math.round(d), duration_s: Math.round(d / 1.35), costing: "pedestrian", source: "Direct line (no mapped path)",
  };
}

function bearing(ax: number, ay: number, bx: number, by: number): number {
  return ((Math.atan2(bx - ax, by - ay) * 180) / Math.PI + 360) % 360;
}
function pointAt(P: Pt[], cum: number[], s: number): Pt {
  s = Math.max(0, Math.min(cum[cum.length - 1], s));
  let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const seg = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / seg;
  return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t];
}

function buildSteps(P: Pt[], names: string[], cum: number[]): RouteStep[] {
  const total = cum[cum.length - 1];
  const turns: { s: number; ang: number; i: number }[] = [];
  let lastS = -99;
  for (let i = 1; i < P.length - 1; i++) {
    const s = cum[i];
    if (s < 6 || total - s < 6 || s - lastS < 12) continue;
    const before = pointAt(P, cum, s - 10), here = P[i], after = pointAt(P, cum, s + 10);
    let ang = bearing(here[0], here[1], after[0], after[1]) - bearing(before[0], before[1], here[0], here[1]);
    ang = ((ang + 540) % 360) - 180;
    if (Math.abs(ang) >= 40) { turns.push({ s, ang, i }); lastS = s; }
  }
  const ll = (p: Pt) => toLL(p[0], p[1]);
  const stepOf = (s0: number, s1: number, text: string, street: string, at: Pt): RouteStep => ({
    instruction: text, street, distance_m: Math.round(s1 - s0), time_s: Math.round((s1 - s0) / 1.35),
    maneuver_type: 0, lon: ll(at)[0], lat: ll(at)[1],
  });
  const steps: RouteStep[] = [];
  const nameAt = (i: number) => (names[Math.min(names.length - 1, i + 1)] || names[i] || "").trim();
  const b0 = bearing(P[0][0], P[0][1], P[1][0], P[1][1]);
  const firstName = nameAt(0);
  let prevS = 0, prevText = "Head " + cardinal(b0) + (firstName ? " on " + firstName : ""), prevStreet = firstName, prevAt = P[0];
  for (const t of turns) {
    steps.push(stepOf(prevS, t.s, prevText, prevStreet, prevAt));
    const side = t.ang > 0 ? "right" : "left";
    const kind = Math.abs(t.ang) >= 120 ? "Make a sharp " + side : "Turn " + side;
    const nm = nameAt(t.i);
    prevText = kind + (nm ? " onto " + nm : ""); prevStreet = nm; prevS = t.s; prevAt = P[t.i];
  }
  steps.push(stepOf(prevS, total, prevText, prevStreet, prevAt));
  const end = P[P.length - 1];
  steps.push({ instruction: "Arrive at your destination", street: "", distance_m: 0, time_s: 0, maneuver_type: 0, lon: ll(end)[0], lat: ll(end)[1] });
  return steps;
}

/** Debug: connected components of the merged graph (size = edges). */
export function components(): { id: number[]; sizes: number[] } {
  ensureGraph();
  const id = new Array(nodeX.length).fill(-1); const sizes: number[] = [];
  for (let s = 0; s < nodeX.length; s++) {
    if (id[s] !== -1) continue;
    const c = sizes.length; sizes.push(0); const stack = [s]; id[s] = c;
    while (stack.length) {
      const u = stack.pop()!;
      for (const e of adj[u]) { sizes[c]++; const v = eA[e] === u ? eB[e] : eA[e]; if (id[v] === -1) { id[v] = c; stack.push(v); } }
    }
  }
  return { id, sizes };
}
export function nodeXY(i: number): Pt { return [nodeX[i], nodeY[i]]; }
