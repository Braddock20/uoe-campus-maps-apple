import type { Area, Poi, Unit } from "./types";
import { inBbox } from "./geo";

const ENV = (import.meta as any).env ?? {};
export const API_BASE: string = (ENV.VITE_API_BASE || "").replace(/\/$/, "");
export const GOOGLE_KEY: string = ENV.VITE_GOOGLE_MAPS_API_KEY || "";

let staticPois: Poi[] | null = null;
let staticUnits: Unit[] | null = null;
let staticAreas: Area[] | null = null;

async function json<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch { return fallback; }
}

/** Static dataset shipped with the app - always available, even if the API is down. */
export async function loadStaticPois(): Promise<Poi[]> {
  if (staticPois) return staticPois;
  const data = await json<any>("/data/pois.json", null);
  // Missing verification metadata must stay unverified; don't promote a record
  // just because it was bundled into the static fallback dataset.
  staticPois = (data?.pois ?? []).map((p: any) => ({ ...p, verified: p.verified === true }));
  return staticPois!;
}

export async function loadStaticUnits(): Promise<Unit[]> {
  if (staticUnits) return staticUnits;
  const data = await json<any>("/data/campus-units.json", null);
  staticUnits = data?.units ?? [];
  return staticUnits!;
}

export async function loadStaticAreas(): Promise<Area[]> {
  if (staticAreas) return staticAreas;
  const data = await json<any>("/data/areas.json", null);
  staticAreas = data?.areas ?? [];
  return staticAreas!;
}

export interface PoiQuery {
  bbox?: number[];
  categories?: string[];
  q?: string;
}

/**
 * Points of interest for the current viewport.
 * Prefers the D1-backed API (fresh, includes community submissions once
 * approved) and falls back to the bundled OSM dataset.
 */
export async function loadPois(query: PoiQuery = {}): Promise<{ pois: Poi[]; source: "api" | "static" }> {
  if (API_BASE) {
    try {
      const p = new URL(API_BASE + "/api/pois");
      if (query.bbox) p.searchParams.set("bbox", query.bbox.map(n => n.toFixed(5)).join(","));
      if (query.categories?.length) p.searchParams.set("categories", query.categories.join(","));
      if (query.q) p.searchParams.set("q", query.q);
      const res = await fetch(p.toString(), { headers: { Accept: "application/json" } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.features)) {
          // Preserve curated campus records while adding fresh API/community POIs.
          const bundled = await loadStaticPois();
          const merged = new Map<string, Poi>();
          for (const item of bundled) merged.set(item.id, item);
          for (const item of data.features as Poi[]) {
            // Gate C has a provisional map position, not a surveyed entrance coordinate.
            merged.set(item.id, item.id === "gate-c" ? { ...item, verified: false } : item);
          }
          return { pois: Array.from(merged.values()), source: "api" };
        }
      }
    } catch { /* fall through to the bundled dataset */ }
  }
  const all = await loadStaticPois();
  let pois = all;
  if (query.bbox) pois = pois.filter(p => inBbox(p.lon, p.lat, query.bbox!));
  if (query.categories?.length) pois = pois.filter(p => query.categories!.includes(p.category));
  if (query.q) {
    const q = query.q.toLowerCase();
    pois = pois.filter(p => (p.name + " " + p.label + " " + p.subcategory + " " + p.address).toLowerCase().includes(q));
  }
  return { pois, source: "static" };
}

export async function loadUnits(): Promise<Unit[]> {
  if (API_BASE) {
    try {
      const res = await fetch(API_BASE + "/api/units", { headers: { Accept: "application/json" } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.units)) { staticUnits = data.units; return data.units; }
      }
    } catch { /* fall through */ }
  }
  return loadStaticUnits();
}

export interface Submission {
  name: string;
  category: string;
  lat: number;
  lon: number;
  note?: string;
  contact?: string;
}

export async function submitPlace(s: Submission): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!API_BASE) return { ok: false, error: "The report service is not configured for this deployment." };
  try {
    const res = await fetch(API_BASE + "/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(s)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || "The report could not be sent." };
    return { ok: true, id: data?.id };
  } catch {
    return { ok: false, error: "Network error while sending the report." };
  }
}

export async function apiHealth(): Promise<any | null> {
  if (!API_BASE) return null;
  try {
    const res = await fetch(API_BASE + "/api/health");
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* ---------- Footpaths (D1-backed) ---------- */

export async function loadRemotePaths(): Promise<{
  features: any[];
  source: "api" | "none";
}> {
  if (!API_BASE) return { features: [], source: "none" };
  try {
    const res = await fetch(API_BASE + "/api/paths", {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { features: [], source: "none" };
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    return { features, source: "api" };
  } catch {
    return { features: [], source: "none" };
  }
}

export async function createRemotePath(input: {
  id?: string;
  name?: string;
  coordinates: [number, number][];
  highway?: string;
  surface?: string;
}): Promise<{ ok: boolean; feature?: any; error?: string }> {
  if (!API_BASE) return { ok: false, error: "API not configured" };
  try {
    const res = await fetch(API_BASE + "/api/paths", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || res.statusText };
    return { ok: true, feature: data.feature };
  } catch (e: any) {
    return { ok: false, error: e?.message || "network error" };
  }
}

export async function deleteRemotePath(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!API_BASE) return { ok: false, error: "API not configured" };
  try {
    const res = await fetch(API_BASE + "/api/paths/" + encodeURIComponent(id), {
      method: "DELETE",
      headers: { Accept: "application/json" },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || res.statusText };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "network error" };
  }
}

export async function updateRemotePath(
  id: string,
  input: { coordinates: [number, number][]; name?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!API_BASE) return { ok: false, error: "API not configured" };
  try {
    const res = await fetch(API_BASE + "/api/paths/" + encodeURIComponent(id), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || res.statusText };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "network error" };
  }
}
