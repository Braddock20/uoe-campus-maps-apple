import type { Category } from "./types";

/**
 * Category buckets mirroring the Google Maps bottom bar: Food, Drinks,
 * Nightlife, Accommodation, Nature, Attraction, Shopping, Services, Transport.
 * Colours and glyphs follow Google's palette so the map reads the same way.
 */
export interface CategoryMeta {
  id: Category;
  label: string;
  color: string;
  /** white glyph drawn on the coloured disc */
  glyph: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { id: "Food", label: "Food", color: "#f97316", glyph: "fork" },
  { id: "Drinks", label: "Drinks", color: "#0ea5e9", glyph: "cup" },
  { id: "Nightlife", label: "Nightlife", color: "#a855f7", glyph: "note" },
  { id: "Accommodation", label: "Accommodation", color: "#3b82f6", glyph: "bed" },
  { id: "Attraction", label: "Attraction", color: "#ea4335", glyph: "star" },
  { id: "Nature", label: "Nature", color: "#34a853", glyph: "tree" },
  { id: "Shopping", label: "Shopping", color: "#fbbc04", glyph: "bag" },
  { id: "Healthcare", label: "Healthcare", color: "#4285f4", glyph: "cross" },
  { id: "Education", label: "Education", color: "#7c3aed", glyph: "cap" },
  { id: "Transport", label: "Transport", color: "#64748b", glyph: "bus" },
  { id: "Services", label: "Services", color: "#0f766e", glyph: "gear" },
  { id: "Campus", label: "Campus", color: "#1a73e8", glyph: "building" }
];

export const CATEGORY_MAP: Record<string, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map(c => [c.id, c])
);

export function categoryMeta(id: string): CategoryMeta {
  return CATEGORY_MAP[id] ?? { id: "Campus", label: id, color: "#64748b", glyph: "dot" };
}

/** 24x24 white glyph paths, drawn inside a 0 0 24 24 box. */
const GLYPHS: Record<string, string> = {
  fork: '<path d="M7 3v6a2 2 0 0 0 2 2h0v10M7 3v3m0 3v3M11 3v3m0 3v3M16 3c-1.5 1.5-2 3-2 5v3h4V8c0-2-.5-3.5-2-5Zm0 8v10" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  cup: '<path d="M5 6h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V6Zm11 1h2.5a2.5 2.5 0 0 1 0 5H16M4 21h13" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  note: '<path d="M9 18V6l9-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm9-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  bed: '<path d="M3 18V7m0 6h18v5M3 13h18M7 13V9h5a2 2 0 0 1 2 2v2m4 0v-2a2 2 0 0 0-2-2h-4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>',
  tree: '<path d="M12 3 5 13h4l-3 4h12l-3-4h4L12 3Zm0 14v4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  bag: '<path d="M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  cross: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6V4Z" fill="#fff"/>',
  cap: '<path d="M3 9 12 5l9 4-9 4-9-4Zm5 2.5V16c0 1.5 2 3 4 3s4-1.5 4-3v-4.5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  bus: '<path d="M5 4h14v12H5V4Zm0 12v3m14-3v3M5 10h14M8 19v2m8-2v2M8 16h.01M16 16h.01" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  gear: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8-3.5-2.2-.7a6.5 6.5 0 0 0-.7-1.7l1-2-2.3-2.3-2 1a6.5 6.5 0 0 0-1.7-.7L10.4 4h-3l-.7 2.3a6.5 6.5 0 0 0-1.7.7l-2-1-2.3 2.3 1 2a6.5 6.5 0 0 0-.7 1.7L3.3 12v3l2.2.7c.2.6.4 1.2.7 1.7l-1 2 2.3 2.3 2-1c.5.3 1.1.5 1.7.7l.7 2.3h3l.7-2.3c.6-.2 1.2-.4 1.7-.7l2 1 2.3-2.3-1-2c.3-.5.5-1.1.7-1.7l2.2-.7v-3Z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>',
  building: '<path d="M4 21V6l8-3 8 3v15M4 21h16M9 21v-4h6v4M8 9h1m6 0h1M8 13h1m6 0h1" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  dot: '<circle cx="12" cy="12" r="3.5" fill="#fff"/>'
};

/**
 * Google-style map pin: coloured disc with a white glyph and a soft shadow.
 * Rendered at 2x and scaled down by MapLibre for crisp edges.
 */
export function poiIconSvg(categoryId: string, size = 44): string {
  const meta = categoryMeta(categoryId);
  const glyph = GLYPHS[meta.glyph] ?? GLYPHS.dot;
  const c = size / 2;
  const r = size * 0.38;
  const s = size * 0.42 / 24;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="', String(size), '" height="', String(size),
    '" viewBox="0 0 ', String(size), ' ', String(size), '">',
    '<defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%">',
    '<feDropShadow dx="0" dy="', String(size * 0.03), '" stdDeviation="', String(size * 0.045),
    '" flood-color="#0f172a" flood-opacity="0.35"/></filter></defs>',
    '<circle cx="', String(c), '" cy="', String(c), '" r="', String(r), '" fill="', meta.color,
    '" stroke="#ffffff" stroke-width="', String(size * 0.055), '" filter="url(#s)"/>',
    '<g transform="translate(', String(c - size * 0.21), ' ', String(c - size * 0.21),
    ') scale(', String(s), ')">', glyph, '</g></svg>'
  ].join("");
}
