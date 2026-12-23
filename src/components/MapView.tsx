import { roundCorners, routeGradient, lengthM } from "../routeShape";
import { useEffect, useRef } from "react";
import maplibregl, { Map, Marker, GeoJSONSource } from "maplibre-gl";
import type { Area, GpsState, Poi, Route } from "../types";
import { BASEMAPS, buildStyle, loadPoiIcons, poiIconExpression, slug, overlayTheme } from "../mapStyle";
import { bboxOf, clampCenterToOuter, COVERAGE_BOUNDS } from "../geo";

export interface MapViewProps {
  pois: Poi[];
  areas: Area[];
  buildings: any;
  paths: any;
  roads: any;
  boundary: any;
  sports: any;
  vegetation: any;
  pathsData: any;
  route: Route | null;
  selected: Poi | null;
  gps: GpsState;
  basemapId: string;
  showRoads: boolean;
  showCampus: boolean;
  selectedCategories: string[];
  paintGuide?: boolean;
  editMode?: "navigate" | "draw-path" | "edit-path" | "delete-path" | "draw-sports" | "edit-building" | "paint";
  selectedPathId?: string | null;
  selectedPathCoords?: [number, number][] | null;
  view3d?: boolean;
  draftCoords?: [number, number][];
  onSelectPoi: (p: Poi) => void;
  onMapClick: (lon: number, lat: number) => void;
  onViewportChange: (bbox: number[]) => void;
  onBasemapChange: (id: string) => void;
  onPathClick?: (pathId: string, isUser: boolean) => void;
  onDrawClick?: (lon: number, lat: number) => void;
  onDrawDoubleClick?: () => void;
  /** Continuous freehand stroke points while finger/mouse is down */
  onPaintMove?: (lon: number, lat: number) => void;
  onPaintStart?: () => void;
  onPaintEnd?: () => void;
  paintFreehand?: boolean;
  mapFrozen?: boolean;
  /** Live brush appearance while painting */
  paintColor?: string;
  paintWidthM?: number;


  onPathSelect?: (pathId: string, coords: [number, number][], isUser: boolean) => void;
  onVertexDrag?: (index: number, lon: number, lat: number) => void;
  onBuildingSelect?: (id: string, props: Record<string, unknown>) => void;
}

function poisToGeojson(pois: Poi[]): any {
  return {
    type: "FeatureCollection",
    features: pois.map(p => ({
      type: "Feature",
      id: p.id,
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: {
        id: p.id, name: p.name, label: p.label || p.name,
        category: p.category, subcategory: p.subcategory || "",
        campus: p.campus ? 1 : 0, source: p.source
      }
    }))
  };
}

function areasToGeojson(areas: Area[]): any {
  return {
    type: "FeatureCollection",
    features: areas.map(a => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [a.lon, a.lat] },
      properties: { name: a.name || a.label || a.kind, kind: a.kind }
    }))
  };
}

function circlePolygon(lon: number, lat: number, radius: number): any {
  const steps = 64;
  const coords: number[][] = [];
  const dLat = radius / 111320;
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coords] } };
}


const EMPTY_FC = { type: "FeatureCollection", features: [] } as any;
/** Draw the route thread exactly as designed: rounded corners, gradient scaled to the route length. */
function applyRouteToMap(m: Map, route: { geometry: [number, number][] } | null) {
  const rs = m.getSource("active-route") as GeoJSONSource | undefined;
  if (!rs) return;
  if (!route || !route.geometry || route.geometry.length < 2) { rs.setData(EMPTY_FC); return; }
  const smooth = roundCorners(route.geometry as [number, number][], 5.5);
  rs.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: smooth } } as any);
  if (m.getLayer("active-route-line")) {
    try { m.setPaintProperty("active-route-line", "line-gradient", routeGradient(lengthM(smooth))); } catch { /* ignore */ }
  }
}

export default function MapView(props: MapViewProps) {
  const node = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const readyRef = useRef(false);
  const iconsRef = useRef(false);
  const selectedMarker = useRef<Marker | null>(null);
  const userMarker = useRef<Marker | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  // ---- create the map once
  useEffect(() => {
    if (!node.current || mapRef.current) return;
    const basemap = BASEMAPS.find(b => b.id === props.basemapId) ?? BASEMAPS[0];
    const map = new maplibregl.Map({
      container: node.current,
      style: buildStyle(basemap),
      center: [35.30556, 0.577198],
      zoom: 12.4,
      minZoom: 11.5,
      maxZoom: 20,
      maxPitch: 85,
      pitchWithRotate: true,
      dragRotate: true,
      touchPitch: true,
      maxBounds: COVERAGE_BOUNDS,
      attributionControl: { compact: false },
      cooperativeGestures: false,
      doubleClickZoom: true
    });
    mapRef.current = map;
    (window as any).__uoeMap = map;
    // Compass + zoom + pitch handle — full free look
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), "bottom-right");
    const start3d = props.basemapId === "studio-3d" || props.view3d === true;
    if (start3d) {
      map.easeTo({ pitch: 62, bearing: -28, duration: 0 });
    }
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-left");
    map.on("moveend", () => {
      const c = map.getCenter();
      const [lon, lat] = clampCenterToOuter(c.lng, c.lat);
      if (Math.abs(lon - c.lng) > 1e-7 || Math.abs(lat - c.lat) > 1e-7) {
        map.setCenter([lon, lat]);
      }
    });
    map.on("error", (e: any) => console.error("[map]", e?.error?.message ?? e));

    const RAW_HIDE = ["road-case","road-network","road-labels","campus-boundary-fill","campus-boundary-line","other-buildings-fill","other-buildings-line","campus-buildings-fill","campus-buildings-line","campus-building-labels","campus-buildings-3d","campus-vegetation-fill","campus-path-case","campus-path-lines","campus-path-labels","campus-sports-fill","campus-sports-line","verified-fill","verified-line","verified-labels"];
    const STACK_IDS = ["stack-landcover-fill","stack-landuse-fill","stack-osm-areas-fill","stack-transport-case","stack-transport-fill","stack-transport-walk","stack-canopy-fill","stack-contours-line","stack-contours-label","stack-places-dot","stack-places-label"];
    const STACK_FILL_IDS = ["stack-landcover-fill","stack-landuse-fill","stack-osm-areas-fill","stack-canopy-fill"];
    const OLD_ROADS = ["road-case","road-network"];
    const TRACED_IDS = ["traced-vegetation-fill","traced-bare-fill","traced-water-fill","traced-road-fill","traced-road-case","traced-road-line","traced-footpath-fill","traced-footpath-line","traced-building-fill","traced-building-line"];
    const applyRaw = () => {
      const m = mapRef.current; if (!m) return;
      const id = propsRef.current.basemapId;
      const raw = id === "satellite";
      const solid3d = id === "studio-3d" || id === "uoe-3d";
      const stackOn = id === "studio" || id === "studio-3d" || id === "hybrid";
      for (const l of RAW_HIDE) if (m.getLayer(l)) {
        const hidden = raw || (solid3d && ["other-buildings-fill", "campus-buildings-fill"].includes(l));
        m.setLayoutProperty(l, "visibility", hidden ? "none" : "visible");
      }
      for (const l of STACK_IDS) if (m.getLayer(l)) m.setLayoutProperty(l, "visibility", stackOn ? "visible" : "none");
      // in Hybrid the satellite raster must stay readable: no area washes over it
      for (const l of STACK_FILL_IDS) if (m.getLayer(l)) m.setLayoutProperty(l, "visibility", stackOn && id !== "hybrid" ? "visible" : "none");
      // the OSM ways are straight and coarse; dim them in Hybrid so the traced
      // footpaths read instead of competing with them
      if (m.getLayer("campus-path-lines")) m.setPaintProperty("campus-path-lines", "line-opacity", id === "hybrid" ? 0.3 : 0.95);
      if (m.getLayer("campus-boundary-fill")) {
        const camp = propsRef.current.showCampus;
        m.setLayoutProperty("campus-boundary-fill", "visibility", id === "hybrid" ? "none" : (camp ? "visible" : "none"));
      }
      for (const l of OLD_ROADS) if (m.getLayer(l)) m.setLayoutProperty(l, "visibility", raw || stackOn ? "none" : "visible");
      const tracedOn = id === "hybrid";
      for (const l of TRACED_IDS) if (m.getLayer(l)) m.setLayoutProperty(l, "visibility", tracedOn ? "visible" : "none");
    };
    (window as any).__uoeApplyRaw = applyRaw;
    const overlay = () => {
      const m = mapRef.current;
      if (!m) return;
      const p = propsRef.current;

      if (!m.getSource("pois")) {
        m.addSource("pois", { type: "geojson", data: poisToGeojson(p.pois) });
        m.addLayer({
          id: "poi-icons", type: "symbol", source: "pois",
          layout: {
            "icon-image": poiIconExpression(),
            "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.7, 15, 0.95, 18, 1.2],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "icon-anchor": "center"
          }
        });
        m.addLayer({
          id: "poi-labels", type: "symbol", source: "pois",
          minzoom: 15,
          layout: {
            // Unnamed OpenStreetMap places still get a descriptive label
            // ("Hostel", "Fuel station") instead of an empty name.
            "text-field": ["case", ["==", ["get", "name"], ""], ["get", "label"], ["get", "name"]],
            "text-font": ["Noto Sans Regular"],
            "text-size": 11,
            "text-offset": [0, 1.3],
            "text-anchor": "top",
            "text-allow-overlap": false,
            "text-optional": true
          },
          paint: {
            "text-color": "#3a3a3c",
            "text-halo-color": "#f5f2eb",
            "text-halo-width": 1.8
          }
        });
      } else {
        (m.getSource("pois") as GeoJSONSource).setData(poisToGeojson(p.pois));
      }

      if (!m.getSource("areas")) {
        m.addSource("areas", { type: "geojson", data: areasToGeojson(p.areas) });
        m.addLayer({
          id: "area-labels", type: "symbol", source: "areas",
          maxzoom: 16,
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Regular"],
            "text-size": 12,
            "text-transform": "uppercase",
            "text-letter-spacing": 0.08
          },
          paint: { "text-color": "#5f6368", "text-halo-color": "#ffffff", "text-halo-width": 1.5 }
        });
      } else {
        (m.getSource("areas") as GeoJSONSource).setData(areasToGeojson(p.areas));
      }

      const th = overlayTheme(p.basemapId);
      const studioMode = p.basemapId === "studio" || p.basemapId === "studio-3d";

      if (!m.getSource("roads")) {
        m.addSource("roads", { type: "geojson", data: p.roads });
        // Soft casing under white road surface
        m.addLayer({
          id: "road-case", type: "line", source: "roads",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "highway"], "unclassified", (th as any).roadMajorCase || th.roadCase, "service", (th as any).roadMinorCase || th.roadCase, th.roadCase],
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              12, 3.5, 15, 7, 18, 14
            ],
            "line-opacity": 1
          }
        });
        m.addLayer({
          id: "road-network", type: "line", source: "roads",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "highway"], "unclassified", (th as any).roadMajorFill || th.roadFill, "service", (th as any).roadMinorFill || th.roadFill, th.roadFill],
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              12, 2, 15, 4.5, 18, 10
            ],
            "line-opacity": 1
          }
        });
        m.addLayer({
          id: "road-labels", type: "symbol", source: "roads", minzoom: 14,
          layout: {
            "symbol-placement": "line",
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Regular"],
            "text-size": 11,
            "text-max-angle": 30
          },
          paint: {
            "text-color": th.label,
            "text-halo-color": th.labelHalo,
            "text-halo-width": 1.6
          }
        });
      }

      // ---- stacked open data (Overture land cover / land use / transport / places + OSM areas)
      if (!studioMode && !m.getSource("stack-landcover")) {
        const hy = p.basemapId === "hybrid";
        const before = "road-labels";
        const S = (id: string, f: string) => { if (studioMode) return; if (!m.getSource(id)) m.addSource(id, { type: "geojson", data: "/data/stack/" + f + ".geojson" }); };
        S("stack-landcover", "landcover"); S("stack-landuse", "landuse"); S("stack-osm-areas", "osm-areas");
        S("stack-transport", "transport"); S("stack-places", "places");
        S("stack-canopy", "canopy"); S("stack-contours", "contours");
        m.addLayer({ id: "stack-landcover-fill", type: "fill", source: "stack-landcover", paint: {
          "fill-color": ["match", ["get", "subtype"], "forest", "#9ccf86", "shrub", "#bcd898", "grass", "#d3e8ae", "crop", "#f1e4a3",
            "barren", "#e7dac0", "urban", "#e4ddd0", "wetland", "#a8d7cd", "mangrove", "#8fc79a", "moss", "#c9dfb5", "snow", "#ffffff", "#e4ddd0"],
          "fill-opacity": hy ? 0.34 : 1 } }, before);
        m.addLayer({ id: "stack-landuse-fill", type: "fill", source: "stack-landuse", paint: {
          "fill-color": ["match", ["get", "subtype"], "recreation", "#c6e6a8", "park", "#c6e6a8", "education", "#e6dbf2", "horticulture", "#d9e8a6",
            "agriculture", "#f2e9ac", "residential", "#eee6d6", "protected", "#cfe6bd", "#eadfc9"],
          "fill-opacity": hy ? 0.3 : 0.7 } }, before);
        m.addLayer({ id: "stack-osm-areas-fill", type: "fill", source: "stack-osm-areas", paint: {
          "fill-color": ["case", ["==", ["get", "amenity"], "parking"], "#e3e3ea", ["==", ["get", "leisure"], "pitch"], "#9fd8ad",
            ["==", ["get", "natural"], "water"], "#aadaff", ["==", ["get", "leisure"], "playground"], "#f3d9a4", "#d3e8ae"],
          "fill-opacity": hy ? 0.4 : 0.9 } }, before);
        // transport network by class
        const cls: any = ["get", "class"];
        const major = ["motorway", "trunk", "primary"], mid = ["secondary", "tertiary"];
        const walk = ["footway", "path", "steps", "pedestrian", "cycleway", "bridleway"];
        m.addLayer({ id: "stack-transport-case", type: "line", source: "stack-transport",
          filter: ["!", ["in", cls, ["literal", walk]]],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": hy ? "#111111" : ["case", ["in", cls, ["literal", major]], "#e0a43c", ["in", cls, ["literal", mid]], "#e0b94f", ["==", cls, "track"], "#cdb98f", "#d3c3a0"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["case", ["in", cls, ["literal", major]], 4.5, 3], 15, ["case", ["in", cls, ["literal", major]], 9, 6.5], 18, ["case", ["in", cls, ["literal", major]], 18, 13]] } }, before);
        m.addLayer({ id: "stack-transport-fill", type: "line", source: "stack-transport",
          filter: ["!", ["in", cls, ["literal", walk]]],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["case", ["in", cls, ["literal", major]], "#ffc766", ["in", cls, ["literal", mid]], "#ffe39a", ["==", cls, "track"], "#e9dcb9", ["==", cls, "service"], "#fbf6ea", "#ffffff"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["case", ["in", cls, ["literal", major]], 3, 1.8], 15, ["case", ["in", cls, ["literal", major]], 7, 4.6], 18, ["case", ["in", cls, ["literal", major]], 15, 10]],
            ...(false ? {} : {}) } }, before);
        m.addLayer({ id: "stack-transport-walk", type: "line", source: "stack-transport", minzoom: 14,
          filter: ["in", cls, ["literal", walk]],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#e2793d", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 1.2, 18, 3], "line-dasharray": [2, 1.3] } }, before);
        m.addLayer({ id: "stack-canopy-fill", type: "fill", source: "stack-canopy", paint: {
          "fill-color": ["match", ["get", "h"], 3, "#58a645", 2, "#84c063", "#b3d88e"],
          "fill-opacity": hy ? 0.45 : 0.92 } }, "stack-transport-case");
        m.addLayer({ id: "stack-contours-line", type: "line", source: "stack-contours", minzoom: 13,
          paint: { "line-color": hy ? "#ffffff" : "#c6ad78", "line-opacity": hy ? 0.4 : 0.75,
            "line-width": ["case", ["==", ["get", "major"], 1], 1.1, 0.5] } }, "stack-transport-case");
        m.addLayer({ id: "stack-contours-label", type: "symbol", source: "stack-contours", minzoom: 15,
          filter: ["==", ["get", "major"], 1],
          layout: { "symbol-placement": "line", "text-field": ["concat", ["to-string", ["get", "elev"]], " m"], "text-font": ["Noto Sans Regular"], "text-size": 10 },
          paint: { "text-color": hy ? "#ffffff" : "#9a8250", "text-halo-color": hy ? "#000000" : "#f9f4e8", "text-halo-width": 1.2 } });
        m.addLayer({ id: "stack-places-dot", type: "circle", source: "stack-places", minzoom: 16,
          paint: { "circle-radius": 3.2, "circle-color": "#6b7a99", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
        m.addLayer({ id: "stack-places-label", type: "symbol", source: "stack-places", minzoom: 17,
          layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10.5, "text-offset": [0, 0.9], "text-anchor": "top", "text-optional": true },
          paint: { "text-color": "#5b6577", "text-halo-color": "#f9f4e8", "text-halo-width": 1.4 } });
      }

      // ---- traced satellite layers (vectorised from the Esri imagery itself)
      if (!studioMode && !m.getSource("traced-buildings")) {
        const before = "road-labels";
        const vis = p.basemapId === "hybrid" ? "visible" : "none";
        const TR = (id: string, f: string) => { if (studioMode) return; if (!m.getSource(id)) m.addSource(id, { type: "geojson", data: "/data/traced/" + f + ".geojson" }); };
        TR("traced-buildings", "buildings");
        TR("traced-roads", "roads");
        TR("traced-road-lines", "roads-lines");
        TR("traced-footpaths", "footpaths");
        TR("traced-footpath-lines", "footpaths-lines");
        TR("traced-vegetation", "vegetation");
        TR("traced-bare", "bare");
        TR("traced-water", "water");
        m.addLayer({ id: "traced-vegetation-fill", type: "fill", source: "traced-vegetation",
          layout: { visibility: vis },
          paint: { "fill-color": "#3ddc84", "fill-opacity": 0.12 } }, before);
        m.addLayer({ id: "traced-bare-fill", type: "fill", source: "traced-bare",
          layout: { visibility: vis },
          paint: { "fill-color": "#a07b4f", "fill-opacity": 0.08 } }, before);
        m.addLayer({ id: "traced-water-fill", type: "fill", source: "traced-water",
          layout: { visibility: vis },
          paint: { "fill-color": "#3aa0e0", "fill-opacity": 0.45 } }, before);
        m.addLayer({ id: "traced-road-fill", type: "fill", source: "traced-roads", minzoom: 12,
          layout: { visibility: vis },
          paint: { "fill-color": "#ffffff", "fill-opacity": 0.14 } }, before);
        m.addLayer({ id: "traced-road-case", type: "line", source: "traced-road-lines", minzoom: 12,
          layout: { visibility: vis, "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#0e0e0e", "line-opacity": 0.4,
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.6, 15, 3.4, 18, 9] } }, before);
        m.addLayer({ id: "traced-road-line", type: "line", source: "traced-road-lines", minzoom: 12,
          layout: { visibility: vis, "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-opacity": 0.8,
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.7, 15, 1.7, 18, 5] } }, before);
        m.addLayer({ id: "traced-footpath-fill", type: "fill", source: "traced-footpaths", minzoom: 14,
          layout: { visibility: vis },
          paint: { "fill-color": "#00e5ff", "fill-opacity": 0.18 } }, before);
        m.addLayer({ id: "traced-footpath-line", type: "line", source: "traced-footpath-lines", minzoom: 14,
          layout: { visibility: vis, "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#00e5ff", "line-opacity": 0.85, "line-dasharray": [2, 1.6],
            "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.7, 18, 1.8] } }, before);
        m.addLayer({ id: "traced-building-fill", type: "fill", source: "traced-buildings", minzoom: 13,
          layout: { visibility: vis },
          paint: { "fill-color": "#ff9f1c", "fill-opacity": 0.3 } }, before);
        m.addLayer({ id: "traced-building-line", type: "line", source: "traced-buildings", minzoom: 13,
          layout: { visibility: vis, "line-join": "round" },
          paint: { "line-color": "#ffd166", "line-opacity": 0.9,
            "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.5, 18, 1.4] } }, before);
      }
      if (!m.getSource("map-boundaries")) {
        m.addSource("map-boundaries", { type: "geojson", data: "/data/map-boundaries.geojson" });
        m.addLayer({
          id: "map-boundaries-line", type: "line", source: "map-boundaries",
          layout: { visibility: (window as any).__uoeShowBounds ? "visible" : "none" },
          paint: {
            "line-color": ["match", ["get", "name"], "inner", "#1a73e8", "outer", "#ea4335", "#888"],
            "line-width": 1.5,
            "line-dasharray": [2, 2],
            "line-opacity": 0.7
          }
        });
      }

      if (!m.getSource("campus-boundary")) {
        m.addSource("campus-boundary", { type: "geojson", data: p.boundary });
        m.addLayer({
          id: "campus-boundary-fill", type: "fill", source: "campus-boundary",
          paint: { "fill-color": th.vegetation, "fill-opacity": 0.14 }
        });
        m.addLayer({
          id: "campus-boundary-line", type: "line", source: "campus-boundary",
          layout: { "line-join": "round" },
          paint: { "line-color": th.boundary, "line-width": 1.2, "line-dasharray": [4, 3], "line-opacity": 0.6 }
        });
      }

      if (!m.getSource("campus-buildings")) {
        m.addSource("campus-buildings", { type: "geojson", data: p.buildings });
        // All buildings (surroundings) — visible from z13
        m.addLayer({
          id: "other-buildings-fill", type: "fill", source: "campus-buildings",
          minzoom: 13,
          filter: ["!=", ["get", "zone"], "outside"],
          paint: {
            "fill-color": (th as any).otherBuildingFill || "#ddd6cb",
            "fill-opacity": ["case", ["==", ["get", "zone"], "outer"], 0.4, 0.95]
          }
        });
        m.addLayer({
          id: "other-buildings-line", type: "line", source: "campus-buildings",
          minzoom: 14,
          filter: ["==", ["get", "campus"], 0],
          layout: { "line-join": "round" },
          paint: { "line-color": th.buildingLine, "line-width": 0.7, "line-opacity": 0.9 }
        });
        // Campus core buildings — stronger blue
        m.addLayer({
          id: "campus-buildings-fill", type: "fill", source: "campus-buildings",
          minzoom: 13,
          filter: ["==", ["get", "campus"], 1],
          paint: { "fill-color": th.campusBuildingFill, "fill-opacity": 0.98 }
        });
        m.addLayer({
          id: "campus-buildings-line", type: "line", source: "campus-buildings",
          minzoom: 13,
          filter: ["==", ["get", "campus"], 1],
          layout: { "line-join": "round" },
          paint: { "line-color": th.campusBuildingLine, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.6, 17, 1.2], "line-opacity": 1 }
        });
        m.addLayer({
          id: "campus-building-labels", type: "symbol", source: "campus-buildings",
          minzoom: 15,
          // A named POI is the authoritative label anchor when the same name
          // also appears on an approximate or duplicate building footprint.
          filter: ["all", ["==", ["get", "campus"], 1], ["!=", ["get", "name"], ""],
            ["!", ["in", ["get", "name"], ["literal", p.pois.map(x => x.name).filter(Boolean)]]]],
          layout: {
            "text-field": ["coalesce", ["get", "name"], ["get", "label"]],
            "text-font": ["Noto Sans Regular"],
            "text-size": 11,
            "text-allow-overlap": false,
            "text-optional": true
          },
          paint: { "text-color": th.label, "text-halo-color": th.labelHalo, "text-halo-width": 1.8 }
        });
        m.addLayer({
          id: "campus-buildings-3d", type: "fill-extrusion", source: "campus-buildings",
          minzoom: 13,
          paint: {
            "fill-extrusion-color": th.buildingExtrusion,
            "fill-extrusion-vertical-gradient": true,
            "fill-extrusion-height": [
              "case",
              ["has", "height"],
              ["to-number", ["get", "height"], 3.4],
              ["*", ["max", 1, ["to-number", ["get", "levels"], 1]], 3.4]
            ],
            "fill-extrusion-opacity": (th as any).flat ? 0 : 0.96,
            "fill-extrusion-base": 0
          }
        });
      }

      // Verified named facilities (gold outline)
      
      if (!m.getSource("edit-vertices")) {
        m.addSource("edit-vertices", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({
          id: "edit-vertices-line", type: "line", source: "edit-vertices",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": "#1a73e8", "line-width": 3, "line-opacity": 0.85 }
        });
        m.addLayer({
          id: "edit-vertices-points", type: "circle", source: "edit-vertices",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 6,
            "circle-color": "#ffffff",
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#1a73e8"
          }
        });
      }

      if (!m.getSource("draft-path")) {
        m.addSource("draft-path", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        // Soft outer edge (paint on paper)
        m.addLayer({
          id: "draft-path-case", type: "line", source: "draft-path",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#000000",
            "line-width": 8,
            "line-opacity": 0.12,
            "line-blur": 0.5
          }
        });
        // The stroke itself — solid colour, round like a brush tip
        m.addLayer({
          id: "draft-path-line", type: "line", source: "draft-path",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#f5f4f2",
            "line-width": 5,
            "line-opacity": 1
          }
        });
        // Only used in points mode (vertices); hidden while freehand brushing
        m.addLayer({
          id: "draft-path-points", type: "circle", source: "draft-path",
          paint: {
            "circle-radius": 4,
            "circle-color": "#ffffff",
            "circle-stroke-width": 2,
            "circle-stroke-color": "#1c1c1e",
            "circle-opacity": 0
          }
        });
      }

      if (!m.getSource("campus-verified")) {
        m.addSource("campus-verified", {
          type: "geojson",
          data: "/data/campus-verified.geojson"
        });
        m.addLayer({
          id: "verified-fill", type: "fill", source: "campus-verified",
          minzoom: 14,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": th.verifiedFill, "fill-opacity": 0.55 }
        });
        m.addLayer({
          id: "verified-line", type: "line", source: "campus-verified",
          minzoom: 14,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "line-color": th.verifiedLine, "line-width": 1.4 }
        });
        m.addLayer({
          id: "verified-labels", type: "symbol", source: "campus-verified",
          minzoom: 14.5,
          filter: ["!", ["in", ["get", "name"], ["literal", p.pois.map(x => x.name).filter(Boolean)]]],
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": 12,
            "text-optional": true
          },
          paint: { "text-color": th.label, "text-halo-color": th.labelHalo, "text-halo-width": 1.8 }
        });
      }

      if (!m.getSource("campus-paths")) {
        m.addSource("campus-paths", { type: "geojson", data: p.paths, promoteId: "id" });
        // Path casing (dark edge) + light fill — readable on map and aerial
        m.addLayer({
          id: "campus-path-case", type: "line", source: "campus-paths", minzoom: 13,
          filter: ["==", ["geometry-type"], "LineString"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": (th as any).pathCase || "#a8a39b",
            "line-width": ["interpolate", ["linear"], ["zoom"], 13, 4, 15, 5.5, 17, 8, 19, 12, 20, 15],
            "line-opacity": 0.94
          }
        });
        m.addLayer({
          id: "campus-path-lines", type: "line", source: "campus-paths", minzoom: 13,
          filter: ["==", ["geometry-type"], "LineString"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["coalesce", ["get", "color"], th.path],
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              13, ["*", ["coalesce", ["get", "width_m"], 2], 0.55],
              15, ["*", ["coalesce", ["get", "width_m"], 2], 0.9],
              17, ["*", ["coalesce", ["get", "width_m"], 2], 1.35],
              19, ["*", ["coalesce", ["get", "width_m"], 2], 2.0]
            ],
            "line-opacity": 0.98,
            ...((th as any).pathDash ? { "line-dasharray": [2, 1.4] } : {})
          }
        });
        // User-painted buildings (polygons in the paths collection)
        if (!m.getLayer("user-buildings-fill")) {
          m.addLayer({
            id: "user-buildings-fill", type: "fill", source: "campus-paths", minzoom: 13,
            filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "kind"], "building"]],
            paint: {
              "fill-color": ["coalesce", ["get", "color"], "#e8e6e3"],
              "fill-opacity": 0.95
            }
          });
          m.addLayer({
            id: "user-buildings-3d", type: "fill-extrusion", source: "campus-paths", minzoom: 14,
            filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "kind"], "building"]],
            paint: {
              "fill-extrusion-color": ["coalesce", ["get", "color"], "#e8e6e3"],
              "fill-extrusion-height": ["*", ["coalesce", ["get", "levels"], 1], 3.2],
              "fill-extrusion-opacity": 1,
              "fill-extrusion-base": 0
            }
          });
        }
        m.addLayer({
          id: "campus-path-labels", type: "symbol", source: "campus-paths", minzoom: 15,
          layout: {
            "symbol-placement": "line",
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 15, 9, 18, 12],
            "text-padding": 3,
            "text-optional": true
          },
          paint: { "text-color": th.label, "text-halo-color": th.labelHalo, "text-halo-width": 1.5 }
        });
      }
      
      if (!m.getSource("campus-vegetation") && p.vegetation) {
        m.addSource("campus-vegetation", { type: "geojson", data: p.vegetation });
        m.addLayer({
          id: "campus-vegetation-fill", type: "fill", source: "campus-vegetation",
          paint: { "fill-color": th.vegetation, "fill-opacity": th.vegetationOpacity }
        }, "campus-buildings-fill");
      }

      if (!m.getSource("campus-sports") && p.sports) {
        m.addSource("campus-sports", { type: "geojson", data: p.sports });
        m.addLayer({
          id: "campus-sports-fill", type: "fill", source: "campus-sports",
          paint: { "fill-color": th.sports, "fill-opacity": 0.82 }
        });
        m.addLayer({
          id: "campus-sports-line", type: "line", source: "campus-sports",
          paint: { "line-color": (th as any).sportsLine || th.path, "line-width": 1.2, "line-opacity": 0.85 }
        });
      }


      if (!m.getSource("user-accuracy")) {
        m.addSource("user-accuracy", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({
          id: "user-accuracy-fill", type: "fill", source: "user-accuracy",
          paint: { "fill-color": "#111111", "fill-opacity": 0.06 }
        });
        m.addLayer({
          id: "user-accuracy-line", type: "line", source: "user-accuracy",
          paint: { "line-color": "#111111", "line-width": 1, "line-opacity": 0.15 }
        });
      }

      if (!m.getSource("active-route")) {
        m.addSource("active-route", { type: "geojson", data: { type: "FeatureCollection", features: [] }, lineMetrics: true });
        // soft shadow under the thread (reference design has a gentle blur)
        m.addLayer({
          id: "active-route-casing", type: "line", source: "active-route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#f8f8f6",
            "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4, 14, 6, 17, 8, 19, 10],
            "line-opacity": 0.96
          }
        });
        // Keep the navigation thread narrow and on the ground, with direction running from the GPS fix to the destination.
        m.addLayer({
          id: "active-route-line", type: "line", source: "active-route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 14, 3, 17, 4.5, 19, 6],
            "line-opacity": 1,
            "line-gradient": routeGradient(100) as any
          }
        });
        applyRouteToMap(m, propsRef.current.route ?? null);
      }
      // Facility names should sit at their curated point coordinates, not be
      // displaced or duplicated by candidate building-footprint labels.
      if (m.getLayer("poi-labels")) m.moveLayer("poi-labels");
      

      // REALITY STACK ORDER
      // ground (veg/sports) → paths & roads on the ground → solid buildings → labels in air
      const groundFirst = [
        "stack-landcover-fill", "stack-landuse-fill", "stack-osm-areas-fill",
        "stack-canopy-fill", "traced-vegetation-fill", "campus-vegetation-fill",
        "campus-sports-fill", "campus-sports-line", "traced-footpath-fill",
        "traced-road-case", "traced-road-line", "traced-footpath-line",
        "road-case", "road-network", "campus-path-case", "campus-path-lines",
        "stack-transport-case", "stack-transport-fill", "stack-transport-walk",
        "active-route-casing", "active-route-line",
        "other-buildings-fill", "other-buildings-line",
        "campus-buildings-fill", "campus-buildings-line", "traced-building-fill", "traced-building-line",
        "campus-buildings-3d",
        "verified-fill", "verified-line",
        "poi-icons", "stack-places-dot",
        "campus-building-labels", "poi-labels", "verified-labels",
        "road-labels", "campus-path-labels", "stack-places-label", "stack-contours-label"
      ];
      for (const id of groundFirst) {
        if (m.getLayer(id)) { try { m.moveLayer(id); } catch { /* ignore */ } }
      }
      // Solid buildings: when 3D is on, hide flat fills so you cannot see through massing
      const solid3d = !(th as any).flat;
      for (const id of ["campus-buildings-fill", "other-buildings-fill", "traced-building-fill"]) {
        if (m.getLayer(id)) {
          try { m.setLayoutProperty(id, "visibility", solid3d ? "none" : "visible"); } catch { /* ignore */ }
        }
      }
      if (m.getLayer("campus-buildings-3d")) {
        try {
          m.setPaintProperty("campus-buildings-3d", "fill-extrusion-opacity", solid3d ? 1 : 0);
        } catch { /* ignore */ }
      }

      applyRaw();
    };

    map.on("load", () => {
      overlay();
      loadPoiIcons(map, () => {
        iconsRef.current = true;
        // MapLibre repaints symbol layers once their sprites are registered.
      });
      readyRef.current = true;
    });

    map.on("styledata", () => {
      // a basemap switch wipes custom layers: put them back
      if (readyRef.current) overlay();
    });

    map.on("moveend", () => {
      propsRef.current.onViewportChange(bboxOf(map, 0.15));
    });

    map.on("click", (e: any) => {
      const p = propsRef.current;
      if (e.defaultPrevented) return;
      const mode = p.editMode || "navigate";
      if (mode === "draw-path") {
        p.onDrawClick?.(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      if (mode === "paint") {
        // Freehand uses pointer drag; points mode uses taps
        if (!p.paintFreehand) p.onDrawClick?.(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      if (mode === "delete-path" || mode === "edit-path") {
        const feats = map.queryRenderedFeatures(e.point, { layers: ["campus-path-lines"] });
        if (feats?.length) {
          const f = feats[0];
          const id = String(f.properties?.id || f.id || "");
          const isUser = f.properties?.user === true || f.properties?.user === "true" || f.properties?.source === "user-drawn";
          const coords = (f.geometry?.type === "LineString" ? f.geometry.coordinates : []) as [number, number][];
          if (mode === "edit-path" && id) {
            p.onPathSelect?.(id, coords, !!isUser);
            return;
          }
          if (mode === "delete-path" && id) p.onPathClick?.(id, !!isUser);
          return;
        }
        return;
      }
      if (mode === "edit-building") {
        const feats = map.queryRenderedFeatures(e.point, {
          layers: ["campus-buildings-fill", "other-buildings-fill", "campus-buildings-3d"].filter(id => !!map.getLayer(id))
        });
        if (feats?.length) {
          const f = feats[0];
          const id = String(f.properties?.id || f.id || "");
          p.onBuildingSelect?.(id, (f.properties || {}) as any);
          return;
        }
        return;
      }
      if (mode === "draw-sports") {
        p.onDrawClick?.(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      // Tapping a place icon selects that place; tapping anywhere else drops a pin right there.
      if (map.getLayer("poi-icons")) {
        const r = 14;
        const hit = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ["poi-icons"] });
        const f = hit?.[0];
        if (f) {
          const found = p.pois.find(x => x.id === f.properties?.id);
          if (found) { p.onSelectPoi(found); return; }
        }
      }
      p.onMapClick(e.lngLat.lng, e.lngLat.lat);
    });

    map.on("dblclick", (e: any) => {
      const p = propsRef.current;
      if ((p.editMode || "navigate") === "draw-path" || (p.editMode || "navigate") === "paint") {
        e.preventDefault();
        p.onDrawDoubleClick?.();
      }
    });

    // Vertex drag for path reshape
    let dragIdx: number | null = null;
    map.on("mousedown", "edit-vertices-points", (e: any) => {
      if ((propsRef.current.editMode || "navigate") !== "edit-path") return;
      const f = e.features?.[0];
      if (!f) return;
      dragIdx = Number(f.properties?.i);
      map.dragPan.disable();
      e.preventDefault();
    });
    map.on("mousemove", (e: any) => {
      if (dragIdx === null) return;
      propsRef.current.onVertexDrag?.(dragIdx, e.lngLat.lng, e.lngLat.lat);
    });
    map.on("mouseup", () => {
      if (dragIdx !== null) {
        dragIdx = null;
        map.dragPan.enable();
      }
    });

    // ---- Fast freehand: local buffer + direct GeoJSON setData (no React per-point)
    let painting = false;
    let stroke: [number, number][] = [];
    let raf = 0;
    let needsFlush = false;
    const canvas = map.getCanvas();
    const toLngLat = (clientX: number, clientY: number): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      const ll = map.unproject([clientX - rect.left, clientY - rect.top]);
      return [ll.lng, ll.lat];
    };
    const strokeGeo = () => {
      if (stroke.length >= 2) {
        return {
          type: "FeatureCollection" as const,
          features: [{
            type: "Feature" as const,
            properties: {},
            geometry: { type: "LineString" as const, coordinates: stroke }
          }]
        };
      }
      if (stroke.length === 1) {
        return {
          type: "FeatureCollection" as const,
          features: [{
            type: "Feature" as const,
            properties: {},
            geometry: { type: "Point" as const, coordinates: stroke[0] }
          }]
        };
      }
      return { type: "FeatureCollection" as const, features: [] };
    };
    const flushStroke = () => {
      raf = 0;
      needsFlush = false;
      const src = map.getSource("draft-path") as GeoJSONSource | undefined;
      if (src) src.setData(strokeGeo() as any);
    };
    const queueFlush = () => {
      needsFlush = true;
      if (!raf) raf = requestAnimationFrame(flushStroke);
    };
    const styleBrush = () => {
      const p = propsRef.current;
      const color = p.paintColor || "#f5f4f2";
      const widthM = p.paintWidthM ?? 3;
      const px = Math.max(4, Math.min(48, widthM * 2.4));
      if (map.getLayer("draft-path-line")) {
        map.setPaintProperty("draft-path-line", "line-color", color);
        map.setPaintProperty("draft-path-line", "line-width", px);
        map.setPaintProperty("draft-path-line", "line-opacity", 1);
      }
      if (map.getLayer("draft-path-case")) {
        map.setPaintProperty("draft-path-case", "line-color", color);
        map.setPaintProperty("draft-path-case", "line-width", px + 5);
        map.setPaintProperty("draft-path-case", "line-opacity", 0.18);
      }
      if (map.getLayer("draft-path-points")) {
        map.setPaintProperty("draft-path-points", "circle-opacity", 0);
      }
    };
    const applyFreeze = () => {
      const frozen = !!(propsRef.current as any).mapFrozen;
      const lock = frozen || painting;
      if (lock) {
        map.dragPan.disable();
        map.dragRotate.disable();
        canvas.style.touchAction = "none";
        canvas.style.cursor = "crosshair";
      } else {
        map.dragPan.enable();
        map.dragRotate.enable();
        try { map.touchZoomRotate.enable(); } catch { /* */ }
        try { map.scrollZoom.enable(); } catch { /* */ }
        canvas.style.touchAction = "";
        canvas.style.cursor = (propsRef.current.editMode === "paint") ? "crosshair" : "";
      }
    };
    (map as any).__uoeApplyFreeze = applyFreeze;

    const onPtrDown = (ev: PointerEvent) => {
      const p = propsRef.current;
      if ((p.editMode || "navigate") !== "paint") return;
      if (!p.paintFreehand) return;
      if (!p.mapFrozen) return;
      if (ev.pointerType === "touch" && (ev as any).isPrimary === false) return;
      painting = true;
      stroke = [];
      styleBrush();
      try { canvas.setPointerCapture(ev.pointerId); } catch { /* */ }
      map.dragPan.disable();
      map.dragRotate.disable();
      p.onPaintStart?.();
      stroke.push(toLngLat(ev.clientX, ev.clientY));
      queueFlush();
      ev.preventDefault();
    };
    const onPtrMove = (ev: PointerEvent) => {
      if (!painting) return;
      const p = propsRef.current;
      if ((p.editMode || "navigate") !== "paint" || !p.paintFreehand || !p.mapFrozen) return;
      const pt = toLngLat(ev.clientX, ev.clientY);
      if (stroke.length) {
        const [a, b] = stroke[stroke.length - 1];
        // ~25cm threshold — denser for natural curves, still light
        const dlon = (pt[0] - a) * 111320 * Math.cos((pt[1] * Math.PI) / 180);
        const dlat = (pt[1] - b) * 110540;
        if (Math.hypot(dlon, dlat) < 0.25) return;
      }
      stroke.push(pt);
      queueFlush();
      ev.preventDefault();
    };
    const onPtrUp = (ev: PointerEvent) => {
      if (!painting) return;
      painting = false;
      try { canvas.releasePointerCapture(ev.pointerId); } catch { /* */ }
      if (raf) { cancelAnimationFrame(raf); flushStroke(); }
      const final = stroke.slice();
      stroke = [];
      // Push whole stroke to React once (save/undo), not every pixel
      if (final.length) {
        propsRef.current.onPaintStrokeEnd?.(final);
        // also append via onPaintMove for compatibility if stroke end missing
        if (!propsRef.current.onPaintStrokeEnd) {
          for (const c of final) propsRef.current.onPaintMove?.(c[0], c[1]);
        }
      }
      propsRef.current.onPaintEnd?.();
      applyFreeze();
    };
    canvas.style.touchAction = "";
    canvas.addEventListener("pointerdown", onPtrDown, { passive: false });
    canvas.addEventListener("pointermove", onPtrMove, { passive: false });
    canvas.addEventListener("pointerup", onPtrUp);
    canvas.addEventListener("pointercancel", onPtrUp);

    map.on("mouseenter", "poi-icons", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "poi-icons", () => { map.getCanvas().style.cursor = ""; });

    return () => { map.remove(); mapRef.current = null; };
  }, []);

  // ---- react to prop changes
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const p = props;

    const dataSources: [string, any][] = [
      ["roads", p.roads], ["campus-buildings", p.buildings], ["campus-paths", p.paths],
      ["campus-boundary", p.boundary], ["campus-vegetation", p.vegetation], ["campus-sports", p.sports]
    ];
    for (const [id, data] of dataSources) {
      const src = m.getSource(id) as GeoJSONSource | undefined;
      if (src && data) src.setData(data);
    }

    const poiSrc = m.getSource("pois") as GeoJSONSource | undefined;
    if (poiSrc) poiSrc.setData(poisToGeojson(p.pois));

    // category / zoom filtering
    const cats = p.selectedCategories?.length
      ? ["in", ["get", "category"], ["literal", p.selectedCategories]]
      : null;
    const z = m.getZoom();
    const zoomMin: any = z < 13 ? ["in", ["get", "category"], ["literal", ["Transport", "Accommodation", "Food", "Shopping"]]]
      : z < 15 ? null
      : null;
    const filter: any = (cats && zoomMin) ? ["all", cats, zoomMin] : (cats || zoomMin);
    if (m.getLayer("poi-icons")) m.setFilter("poi-icons", filter);

    const pathsOnly = p.basemapId === "paths-only";
    const guide = !!p.paintGuide;
    if (guide) {
      for (const id of ["road-network", "road-case", "campus-path-lines", "campus-path-case", "stack-transport-fill"]) {
        if (!m.getLayer(id)) continue;
        try {
          if (id.includes("case")) m.setPaintProperty(id, "line-width", 1.2);
          else m.setPaintProperty(id, "line-width", 1.5);
          m.setPaintProperty(id, "line-opacity", 0.55);
          m.setLayoutProperty(id, "visibility", "visible");
        } catch { /* ignore */ }
      }
    }

    if (m.getLayer("road-network")) m.setLayoutProperty("road-network", "visibility", pathsOnly ? "none" : (p.showRoads ? "visible" : "none"));
    if (m.getLayer("road-case")) m.setLayoutProperty("road-case", "visibility", pathsOnly ? "none" : (p.showRoads ? "visible" : "none"));
    if (m.getLayer("road-labels")) m.setLayoutProperty("road-labels", "visibility", pathsOnly ? "none" : (p.showRoads ? "visible" : "none"));
    const campusIds = ["campus-boundary-line", "campus-buildings-fill",
                      "campus-buildings-line", "campus-buildings-3d", "campus-buildings-labels",
                      "other-buildings-fill", "other-buildings-line", "verified-fill", "verified-line", "verified-labels",
                      "campus-vegetation-fill", "campus-sports-fill", "campus-sports-line",
                      "poi-icons", "poi-labels"];
    const is3d = p.basemapId === "studio-3d" || p.basemapId === "uoe-3d";
    for (const id of campusIds) {
      if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", pathsOnly ? "none" : (p.showCampus ? "visible" : "none"));
    }
    if (is3d || pathsOnly || !p.showCampus) {
      for (const id of ["campus-buildings-fill", "other-buildings-fill"]) {
        if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "none");
      }
    }
    // Paths always visible in paths-only mode (bright for gap-filling)
    for (const id of ["campus-path-case", "campus-path-lines", "campus-path-labels", "draft-path-case", "draft-path-line", "draft-path-points", "edit-vertices-line", "edit-vertices-points"]) {
      if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "visible");
    }
    if (pathsOnly) {
      if (m.getLayer("campus-path-case")) {
        m.setPaintProperty("campus-path-case", "line-color", "#c4a000");
        m.setPaintProperty("campus-path-case", "line-width", 7);
      }
      if (m.getLayer("campus-path-lines")) {
        m.setPaintProperty("campus-path-lines", "line-color", "#fff59d");
        m.setPaintProperty("campus-path-lines", "line-width", 4);
        m.setPaintProperty("campus-path-lines", "line-opacity", 1);
      }
    }



    // selected path vertices for reshape
    const ev = m.getSource("edit-vertices") as GeoJSONSource | undefined;
    if (ev) {
      const coords = p.selectedPathCoords || [];
      if (!coords.length) {
        ev.setData({ type: "FeatureCollection", features: [] });
      } else {
        ev.setData({
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } },
            ...coords.map((c, i) => ({
              type: "Feature" as const,
              properties: { i },
              geometry: { type: "Point" as const, coordinates: c }
            }))
          ]
        });
      }
    }

    // live paint stroke while drawing — real brush colour, not blue dots
    const draft = m.getSource("draft-path") as GeoJSONSource | undefined;
    if (draft) {
      const coords = p.draftCoords || [];
      const color = p.paintColor || "#f5f4f2";
      const widthM = p.paintWidthM ?? 2.5;
      // pixel width from metres-ish scale at campus zooms
      const px = Math.max(4, Math.min(48, widthM * 2.4));
      if (m.getLayer("draft-path-line")) {
        m.setPaintProperty("draft-path-line", "line-color", color);
        m.setPaintProperty("draft-path-line", "line-width", px);
        m.setPaintProperty("draft-path-line", "line-opacity", 1);
      }
      if (m.getLayer("draft-path-case")) {
        m.setPaintProperty("draft-path-case", "line-color", color);
        m.setPaintProperty("draft-path-case", "line-width", px + 4);
        m.setPaintProperty("draft-path-case", "line-opacity", 0.2);
      }
      // Points only in point-tap mode
      if (m.getLayer("draft-path-points")) {
        m.setPaintProperty("draft-path-points", "circle-opacity", p.paintFreehand ? 0 : 1);
        m.setPaintProperty("draft-path-points", "circle-stroke-color", color);
        m.setPaintProperty("draft-path-points", "circle-color", "#ffffff");
      }

      if (coords.length === 0) {
        draft.setData({ type: "FeatureCollection", features: [] });
      } else if (coords.length === 1) {
        // single tip of the brush
        draft.setData({
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: coords[0] }
          }]
        });
        if (m.getLayer("draft-path-points")) {
          m.setPaintProperty("draft-path-points", "circle-opacity", 1);
          m.setPaintProperty("draft-path-points", "circle-radius", px / 2);
          m.setPaintProperty("draft-path-points", "circle-color", color);
          m.setPaintProperty("draft-path-points", "circle-stroke-width", 0);
        }
      } else {
        draft.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "LineString", coordinates: coords }
            },
            // only expose vertices in points mode
            ...((!p.paintFreehand)
              ? coords.map((c, i) => ({
                  type: "Feature" as const,
                  properties: { i },
                  geometry: { type: "Point" as const, coordinates: c }
                }))
              : [])
          ]
        });
      }
    }



  }, [props.pois, props.showRoads, props.showCampus, props.sports, props.vegetation,
      props.roads, props.buildings, props.paths, props.boundary, props.draftCoords, props.editMode, props.selectedPathCoords, props.view3d,
      props.paintColor, props.paintWidthM, props.paintFreehand,
      props.selectedCategories, props.basemapId]);

  
  // ---- route geometry only (does not rebuild other layers)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    applyRouteToMap(m, props.route ?? null);
  }, [props.route]);

  // ---- destination pin (fixed geographic position — does not drift on zoom/rotate)
  const destLon = props.selected?.lon ?? null;
  const destLat = props.selected?.lat ?? null;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;

    if (destLon === null || destLat === null) {
      if (selectedMarker.current) {
        selectedMarker.current.remove();
        selectedMarker.current = null;
      }
      return;
    }

    if (!selectedMarker.current) {
      const el = document.createElement("div");
      el.className = "pin-selected";
      el.innerHTML = `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <defs>
          <radialGradient id="destHalo" cx="50%" cy="50%" r="50%">
            <stop offset="30%" stop-color="#ff7a52" stop-opacity="0"/>
            <stop offset="46%" stop-color="#ff6b3d" stop-opacity="0.42"/>
            <stop offset="66%" stop-color="#ff6b3d" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#ff6b3d" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="destCore" cx="42%" cy="30%" r="80%">
            <stop offset="0%" stop-color="#f98a63"/>
            <stop offset="100%" stop-color="#e8603b"/>
          </radialGradient>
          <filter id="destShadow" x="-60%" y="-60%" width="220%" height="220%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="2.2" flood-color="#d9532c" flood-opacity="0.5"/>
          </filter>
        </defs>
        <circle cx="32" cy="32" r="30" fill="url(#destHalo)"/>
        <circle cx="32" cy="32" r="12.5" fill="url(#destCore)" filter="url(#destShadow)"/>
        <circle cx="32" cy="32" r="4.8" fill="#ffffff"/>
      </svg>`;
      selectedMarker.current = new Marker({
        element: el,
        anchor: "center",
        pitchAlignment: "map",
        rotationAlignment: "map",
      }).setLngLat([destLon, destLat]).addTo(m);
    } else {
      const ll = selectedMarker.current.getLngLat();
      if (Math.abs(ll.lng - destLon) > 1e-9 || Math.abs(ll.lat - destLat) > 1e-9) {
        selectedMarker.current.setLngLat([destLon, destLat]);
      }
    }
  }, [destLon, destLat]);

  // ---- user nav puck: arrow = compass heading minus map rotation (never flips with the screen)
  const headingRef = useRef<number | null>(null);
  const arrowAngle = useRef(0);
  const applyArrow = () => {
    const m = mapRef.current;
    const el = userMarker.current?.getElement().querySelector(".nav-arrow") as SVGElement | null;
    if (!m || !el) return;
    const h = headingRef.current;
    if (h === null) { el.classList.add("no-heading"); el.style.transform = `rotate(${arrowAngle.current}deg)`; return; }
    el.classList.remove("no-heading");
    const target = h - m.getBearing();
    const delta = ((target - arrowAngle.current + 540) % 360) - 180; // shortest way round
    arrowAngle.current += delta;
    el.style.transform = `rotate(${arrowAngle.current}deg)`;
  };
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const f = () => applyArrow();
    m.on("rotate", f);
    return () => { m.off("rotate", f); };
  }, [mapRef.current]);

  // ---- user nav puck (GPS only — cheap)
  const lastGpsRef = useRef<{ lon: number; lat: number; heading: number | null } | null>(null);
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const g = props.gps.position;
    if (!g) {
      if (userMarker.current) {
        userMarker.current.remove();
        userMarker.current = null;
      }
      lastGpsRef.current = null;
      const acc = m.getSource("user-accuracy") as GeoJSONSource | undefined;
      if (acc) acc.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const heading = typeof g.heading === "number" && isFinite(g.heading) ? g.heading : null;
    const prev = lastGpsRef.current;
    // skip microscopic jitter to keep map calm
    if (prev && Math.abs(prev.lon - g.lon) < 1e-7 && Math.abs(prev.lat - g.lat) < 1e-7
        && prev.heading === heading) {
      return;
    }
    lastGpsRef.current = { lon: g.lon, lat: g.lat, heading };

    if (!userMarker.current) {
      const el = document.createElement("div");
      el.className = "pin-user";
      el.innerHTML = `<div class="nav-puck">
        <svg class="nav-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3.4 L19.4 20.2 L12 16.2 L4.6 20.2 Z" fill="#ffffff" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
        </svg>
      </div>`;
      userMarker.current = new Marker({ element: el, anchor: "center", pitchAlignment: "viewport", rotationAlignment: "viewport" })
        .setLngLat([g.lon, g.lat]).addTo(m);
    } else {
      userMarker.current.setLngLat([g.lon, g.lat]);
    }
    headingRef.current = heading;
    applyArrow();

    const acc = m.getSource("user-accuracy") as GeoJSONSource | undefined;
    if (acc) {
      acc.setData(g.accuracy > 12
        ? circlePolygon(g.lon, g.lat, g.accuracy)
        : { type: "FeatureCollection", features: [] });
    }
  }, [props.gps.position?.lon, props.gps.position?.lat, props.gps.position?.heading, props.gps.position?.accuracy, props.gps.status]);


  // ---- basemap switching (full style swap so vector-canvas themes work)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const b = BASEMAPS.find(x => x.id === props.basemapId) ?? BASEMAPS[0];
    // Raster-to-raster: fast tile swap when possible
    const src = m.getSource("basemap") as any;
    if (b.kind === "raster" && src?.setTiles && b.tiles) {
      src.setTiles(b.tiles);
      return;
    }
    // Otherwise rebuild style (vector canvas <-> raster). Overlays re-added on style.load.
    iconsRef.current = false;
    if (b.id === "studio-3d") {
      m.once("style.load", () => {
        if (m.getPitch() < 5) {
          m.easeTo({ pitch: 50, bearing: -18, zoom: Math.max(m.getZoom(), 16.2), duration: 600 });
        }
      });
    } else if (m.getPitch() > 10 && b.id !== "uoe-3d") {
      m.easeTo({ pitch: 0, bearing: 0, duration: 400 });
    }
    m.setStyle(buildStyle(b) as any);
  }, [props.basemapId]);

  // Keep pan locked when user freezes the map for tracing
  useEffect(() => {
    const m = mapRef.current as any;
    if (m && m.__uoeApplyFreeze) m.__uoeApplyFreeze();
  }, [props.mapFrozen, props.editMode]);

  return <div ref={node} className="map-canvas" data-testid="map-canvas" />;
}
