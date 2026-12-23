/** Path helpers + optional offline cache. Prefer backend via data.ts. */

const STORAGE_KEY = "uoe-apple-user-paths-v1";

export type PathFeature = {
  type: "Feature";
  id?: string | number;
  properties: {
    id: string;
    name?: string;
    highway?: string;
    surface?: string;
    source: string;
    user?: boolean;
    created_at?: string;
    [k: string]: unknown;
  };
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
};

export type PathCollection = {
  type: "FeatureCollection";
  features: PathFeature[];
};

export function loadUserPaths(): PathCollection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { type: "FeatureCollection", features: [] };
    const parsed = JSON.parse(raw);
    if (parsed?.type === "FeatureCollection" && Array.isArray(parsed.features)) {
      return {
        type: "FeatureCollection",
        features: parsed.features.filter(
          (f: any) =>
            (f?.geometry?.type === "LineString" || f?.geometry?.type === "Polygon") &&
            Array.isArray(f.geometry.coordinates)
        ),
      };
    }
  } catch { /* ignore */ }
  return { type: "FeatureCollection", features: [] };
}

export function saveUserPaths(col: PathCollection): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(col));
}

export function mergePaths(base: any, user: PathCollection): PathCollection {
  const baseFeats = (base?.features || []).map((f: any, i: number) => {
    const props = { ...(f.properties || {}) };
    const id = String(props.id || props.osm_id || f.id || `base-path-${i}`);
    return {
      ...f,
      id,
      properties: { ...props, id, user: false, source: props.source || "base" },
    };
  });
  let hidden: string[] = [];
  try {
    hidden = JSON.parse(localStorage.getItem("uoe-apple-hidden-base-paths") || "[]");
  } catch {
    hidden = [];
  }
  const visibleBase = baseFeats.filter((f: any) => !hidden.includes(String(f.properties.id)));
  const seen = new Set(visibleBase.map((f: any) => String(f.properties.id)));
  const extra = user.features.filter((f) => !seen.has(String(f.properties.id)));
  return { type: "FeatureCollection", features: [...visibleBase, ...extra] };
}

export function newPathId(): string {
  return "user-path-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

export function createPathFeature(coords: [number, number][], name?: string): PathFeature {
  return {
    type: "Feature",
    properties: {
      id: newPathId(),
      name: name || "Footpath",
      highway: "footway",
      surface: "unpaved",
      source: "user-drawn",
      user: true,
      created_at: new Date().toISOString(),
    },
    geometry: { type: "LineString", coordinates: coords },
  };
}

export function downloadGeoJSON(col: PathCollection, filename: string): void {
  const blob = new Blob([JSON.stringify(col, null, 2)], { type: "application/geo+json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
