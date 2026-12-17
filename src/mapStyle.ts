import { CATEGORIES, poiIconSvg } from "./categories";

export interface Basemap {
  id: string;
  label: string;
  tiles?: string[];
  attribution: string;
  maxzoom: number;
  note: string;
  /** Solid canvas colour for pure-vector themes (no raster tiles). */
  background?: string;
  kind: "vector-canvas" | "raster";
}

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * UoE map themes. "uoe" is the primary product look: a light, Apple-Maps-like
 * vector canvas. All building/road/path geometry still comes from our
 * satellite-derived datasets — only the visual language changes.
 */
export const BASEMAPS: Basemap[] = [
  {
    id: "uoe-apple",
    label: "UoE Apple",
    kind: "vector-canvas",
    background: "#f4eddc",
    attribution: "UoE Campus Maps · exact campus geometry · " + OSM_ATTR,
    maxzoom: 20,
    note: "Soft cream vector map with exact building, path and vegetation geometry"
  },
  {
    id: "uoe-illustrated",
    label: "UoE Illustrated",
    kind: "vector-canvas",
    background: "#091f2b",
    attribution: "UoE Campus Maps · exact campus geometry · " + OSM_ATTR,
    maxzoom: 20,
    note: "Illustrated campus map — exact building and landscape geometry"
  },
  {
    id: "uoe",
    label: "UoE Clean",
    kind: "vector-canvas",
    background: "#ebe6dc",
    attribution: "UoE Campus Maps · building footprints Overture/Microsoft/OSM · " + OSM_ATTR,
    maxzoom: 20,
    note: "Clean light vector design — exact campus geometry"
  },
  {
    id: "uoe-light",
    label: "Light",
    kind: "vector-canvas",
    background: "#f5f2eb",
    attribution: "UoE Campus Maps · " + OSM_ATTR,
    maxzoom: 20,
    note: "Brighter light canvas"
  },
  {
    id: "uoe-dark",
    label: "Dark",
    kind: "vector-canvas",
    background: "#1c1c1e",
    attribution: "UoE Campus Maps · " + OSM_ATTR,
    maxzoom: 20,
    note: "Dark mode canvas"
  },
  {
    id: "satellite",
    label: "Satellite",
    kind: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    maxzoom: 19,
    note: "Esri World Imagery (aerial / satellite)"
  },
  {
    id: "hybrid",
    label: "Hybrid",
    kind: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics",
    maxzoom: 19,
    note: "Satellite with vector overlays"
  },
  {
    id: "osm",
    label: "Streets",
    kind: "raster",
    tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
    attribution: OSM_ATTR,
    maxzoom: 19,
    note: "OpenStreetMap standard tiles"
  }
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
          paint: {
            "background-color": basemap.background || "#ebe6dc"
          }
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

/** Theme tokens for data overlays — driven by active basemap id. */
export function overlayTheme(basemapId: string) {
  const apple = basemapId === "uoe-apple";
  const illustrated = basemapId === "uoe-illustrated";
  const dark = basemapId === "uoe-dark";
  const sat = basemapId === "satellite" || basemapId === "hybrid";
  if (apple) {
    return {
      buildingFill: "#e4d9c4",
      buildingLine: "#d3c6ad",
      otherBuildingFill: "#e9dfcc",
      campusBuildingFill: "#e0d3ba",
      campusBuildingLine: "#cbbd9f",
      roadCase: "#e6dcc6",
      roadFill: "#fffdf8",
      path: "#fbf7ee",
      vegetation: "#cfe3b4",
      vegetationOpacity: 1,
      sports: "#bcdba0",
      label: "#3b3a36",
      labelHalo: "#f9f4e8",
      boundary: "#c2b89f",
      verifiedFill: "#ecd9b2",
      verifiedLine: "#d1b77c",
      flat: true,
    };
  }
  if (illustrated) {
    return {
      buildingFill: "#f4c98b",
      buildingLine: "#fff0c7",
      campusBuildingFill: "#f5b86b",
      campusBuildingLine: "#fff4d6",
      roadCase: "#06151e",
      roadFill: "#e8d6b0",
      path: "#88d7c5",
      vegetation: "#2d9b72",
      vegetationOpacity: 0.94,
      sports: "#2b9874",
      label: "#f7e8c6",
      labelHalo: "#123242",
      boundary: "#70d6c1",
      verifiedFill: "#e9a45f",
      verifiedLine: "#ffe1a8",
    };
  }
  if (dark) {
    return {
      buildingFill: "#3a3a3c",
      buildingLine: "#48484a",
      campusBuildingFill: "#2c3e50",
      campusBuildingLine: "#5ac8fa",
      roadCase: "#000000",
      roadFill: "#3a3a3c",
      path: "#8e8e93",
      vegetation: "#1b3d2f",
      vegetationOpacity: 0.55,
      sports: "#1a4d2e",
      label: "#f5f5f7",
      labelHalo: "#1c1c1e",
      boundary: "#5ac8fa",
      verifiedFill: "#ffd60a33",
      verifiedLine: "#ffd60a",
    };
  }
  if (sat) {
    return {
      buildingFill: "#ffffff",
      buildingLine: "#ffffff",
      campusBuildingFill: "#d3e2f7",
      campusBuildingLine: "#ffffff",
      roadCase: "#000000",
      roadFill: "#ffffff",
      path: "#c8facc",
      vegetation: "#4ade80",
      vegetationOpacity: 0.25,
      sports: "#86efac",
      label: "#ffffff",
      labelHalo: "#000000",
      boundary: "#60a5fa",
      verifiedFill: "#fbbc0455",
      verifiedLine: "#fbbc04",
    };
  }
  // UoE Clean / Light — Apple Maps–inspired
  return {
    buildingFill: "#ddd6cb",
    buildingLine: "#c9c1b3",
    campusBuildingFill: "#d8d0c4",
    campusBuildingLine: "#b8b0a2",
    roadCase: "#d4cfc4",
    roadFill: "#ffffff",
    path: "#c4b8a5",
    vegetation: "#c5d9b8",
    vegetationOpacity: 0.75,
    sports: "#b5d4a8",
    label: "#3a3a3c",
    labelHalo: "#f5f2eb",
    boundary: "#a1a1a6",
    verifiedFill: "#e8dcc8",
    verifiedLine: "#b8a88a",
  };
}

/** Data-driven icon expression: one sprite per category. */
export function poiIconExpression() {
  const expr: any = ["match", ["get", "category"]];
  for (const c of CATEGORIES) expr.push(c.id, "poi-" + slug(c.id));
  expr.push("poi-dot");
  return expr;
}

export function slug(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/** Adds every POI sprite to the map, then calls back. */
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
