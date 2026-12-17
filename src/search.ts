import type { Poi, SearchHit, Unit } from "./types";
import { haversine } from "./geo";
import { googleEnabled, googleTextSearch, googleToHit } from "./googlePlaces";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";

export interface SearchContext {
  center: [number, number];
  near: [number, number] | null;
  limit?: number;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/^(the|a|an)\s+/, "").trim();
}

/**
 * Search order mirrors what a student actually wants:
 * campus facilities first, then nearby OpenStreetMap places, then the wider
 * geocoder, then - only if a key is configured - Google's own business index.
 */
export async function searchEverything(
  query: string,
  pois: Poi[],
  units: Unit[],
  ctx: SearchContext
): Promise<SearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const limit = ctx.limit ?? 25;
  const nq = norm(q);
  const hits: SearchHit[] = [];

  for (const u of units) {
    if (norm(u.name).includes(nq)) {
      hits.push({
        id: u.id, name: u.name,
        category: "Education",
        subcategory: u.level === "school" ? "School" : "Department",
        label: u.level === "school" ? "School" : "Department",
        lat: u.location ? u.location[1] : null,
        lon: u.location ? u.location[0] : null,
        source: "University of Eldoret",
        verified: u.verified,
        kind: "unit",
        pending: !u.location,
        detail: u.location ? "Official campus unit" : "Official campus unit - position not surveyed yet"
      });
    }
  }

  const anchor = ctx.near ?? ctx.center;
  for (const p of pois) {
    if (norm(p.name + " " + p.label + " " + p.subcategory + " " + p.address).includes(nq)) {
      hits.push({
        id: p.id, name: p.name || p.label || "Unnamed place",
        category: p.category, subcategory: p.subcategory, label: p.label,
        lat: p.lat, lon: p.lon, address: p.address,
        source: p.source, verified: p.verified, kind: "poi",
        distance_m: Math.round(haversine(anchor[1], anchor[0], p.lat, p.lon)),
        detail: [p.label !== p.name ? p.label : "", p.address].filter(Boolean).join(" - ")
      });
    }
  }

  try {
    const url = new URL(NOMINATIM);
    const vb = [ctx.center[0] - 0.09, ctx.center[1] - 0.09, ctx.center[0] + 0.09, ctx.center[1] + 0.09].join(",");
    url.search = new URLSearchParams({
      q: q + ", Eldoret, Kenya",
      format: "jsonv2", limit: "8", addressdetails: "1",
      viewbox: vb, bounded: "0"
    }).toString();
    const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = await res.json();
      for (const x of data ?? []) {
        const lon = Number(x.lon), lat = Number(x.lat);
        hits.push({
          id: "nominatim-" + x.place_id,
          name: x.name || x.display_name.split(",")[0],
          category: "Services",
          subcategory: x.type ?? "",
          label: x.type ?? "",
          lat, lon,
          address: x.display_name,
          source: "OpenStreetMap / Nominatim",
          verified: false, kind: "place",
          distance_m: Math.round(haversine(anchor[1], anchor[0], lat, lon)),
          detail: x.display_name
        });
      }
    }
  } catch { /* the gazetteer is optional */ }

  if (googleEnabled()) {
    try {
      const places = await googleTextSearch(q, ctx.center, 8000);
      for (const p of places) {
        hits.push(googleToHit(p, Math.round(haversine(anchor[1], anchor[0], p.lat, p.lon))));
      }
    } catch { /* optional enrichment */ }
  }

  const seen = new Set<string>();
  const unique = hits.filter(h => {
    const key = (h.name || "").toLowerCase().trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const rank = (h: SearchHit) => (h.kind === "unit" ? 0 : h.kind === "poi" ? 1 : 2);
  return unique.sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    return (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9);
  }).slice(0, limit);
}
