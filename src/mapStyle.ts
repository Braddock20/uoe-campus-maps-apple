import { CATEGORIES, poiIconSvg } from "./categories";

export interface Basemap {
  id: string;
  label: string;
  tiles?: string[];
  attribution: string;
  maxzoom: number;
  note: string;
  background?: string;
  kind: "vector-canvas" | "raster";
}

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Focused map types — grey studio product look + aerial + paths-only.
 * Extra legacy themes removed to keep the product simple and fast.
 */
export const BASEMAPS: Basemap[] = [
  {
    id: "studio",
    label: "Studio",
    kind: "vector-canvas",
    background: "#e4e4e2",
    attribution: "UoE Campus Maps · Studio",
    maxzoom: 20,
    note: "Soft grey / white / charcoal product map"
  },
  {
    id: "studio-3d",
    label: "3D Walk",
    kind: "vector-canvas",
    background: "#e4e4e2",
    attribution: "UoE Campus Maps · 3D",
    maxzoom: 20,
    note: "Tilted 3D buildings — walk-through feel"
  },
  {
    id: "satellite",
    label: "Aerial",
    kind: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics",
    maxzoom: 19,
    note: "Satellite imagery"
  },
  {
    id: "paths-only",
    label: "Paths only",
    kind: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "Tiles &copy; Esri",
    maxzoom: 19,
    note: "Aerial with footpaths only — for drawing gaps"
  },
];

export function buildStyle(basemap: Basemap): any {
  if (basemap.kind === "vector-canvas") {
    return {
      version: 8,
      name: basemap.label,
      glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
      sources: {},
      layers: [
        {
          id: "background",
          type: "background",
          paint: { "background-color": basemap.background || "#e8e8e6" }
        }
      ]
    };
  }
  return {
    version: 8,
    name: basemap.label,
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      basemap: {
        type: "raster",
        tiles: basemap.tiles,
        tileSize: 256,
        maxzoom: basemap.maxzoom,
        attribution: basemap.attribution
      }
    },
    layers: [{ id: "basemap", type: "raster", source: "basemap" }]
  };
}

/** Greyscale studio tokens — white massing, soft ground, dark labels on top. */
export function overlayTheme(basemapId: string) {
  const sat = basemapId === "satellite" || basemapId === "paths-only";
  const is3d = basemapId === "studio-3d" || basemapId === "uoe-3d";

  if (sat) {
    return {
      buildingFill: "#ffffff",
      buildingLine: "#ffffff",
      otherBuildingFill: "#f0f0f0",
      campusBuildingFill: "#ffffff",
      campusBuildingLine: "#e8e8e8",
      buildingExtrusion: "#f5f5f5",
      roadCase: "#1a1a1a",
      roadFill: "#ffffff",
      path: "#fff59d",
      pathCase: "#c4a000",
      pathDash: false,
      vegetation: "#4ade80",
      vegetationOpacity: 0.2,
      sports: "#86efac",
      sportsLine: "#ffffff",
      label: "#ffffff",
      labelHalo: "#000000",
      boundary: "#ffffff",
      verifiedFill: "#ffffff",
      verifiedLine: "#ff6b35",
      flat: true,
      pitchDefault: 0,
    };
  }

  // Studio / 3D Walk — sample-inspired white city, soft grey ground
  return {
    buildingFill: "#f7f7f5",
    buildingLine: "#c8c8c5",
    otherBuildingFill: "#f2f2f0",
    campusBuildingFill: "#fafaf8",
    campusBuildingLine: "#c4c4c0",
    buildingExtrusion: is3d ? "#f7f7f5" : "#eeeeec",
    roadCase: "#c7c7c3",
    roadFill: "#f6f6f4",
    path: "#fbfbf9",
    pathCase: "#969692",
    pathDash: false,
    vegetation: "#dfe2dc",
    vegetationOpacity: 0.62,
    sports: "#d9ddd6",
    sportsLine: "#b6bbb3",
    label: "#2a2a2a",
    labelHalo: "#f5f5f3",
    boundary: "#c0c0bc",
    verifiedFill: "#ebebe8",
    verifiedLine: "#a0a09c",
    flat: !is3d,
    pitchDefault: is3d ? 58 : 0,
    is3d,
  };
}

export function poiIconExpression() {
  const expr: any = ["match", ["get", "category"]];
  for (const c of CATEGORIES) expr.push(c.id, "poi-" + slug(c.id));
  expr.push("poi-dot");
  return expr;
}

export function slug(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function loadPoiIcons(map: any, onReady: () => void) {
  const ids = [...new Set([...CATEGORIES.map(c => c.id), "Campus"])];
  let pending = ids.length;
  const done = () => { if (--pending <= 0) onReady(); };
  for (const id of ids) {
    const size = 44;
    const img = new Image(size, size);
    img.onload = () => {
      try { map.addImage("poi-" + slug(id), img, { pixelRatio: 2 }); } catch { /* ignore */ }
      done();
    };
    img.onerror = () => done();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(poiIconSvg(id));
  }
}
