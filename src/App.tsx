import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import MapView from "./components/MapView";
import TopBar from "./components/TopBar";
import CategoryBar from "./components/CategoryBar";
import PlaceCard from "./components/PlaceCard";
import RoutePanel from "./components/RoutePanel";
import AddPlaceDialog from "./components/AddPlaceDialog";
import EditToolbar, { type EditMode } from "./components/EditToolbar";
import MenuDrawer from "./components/MenuDrawer";
import PaintToolbox from "./components/PaintToolbox";
import { brushById, type PaintKind } from "./paintTools";
import type { Area, Costing, GpsState, Poi, Route, SearchHit, Unit } from "./types";
import { apiHealth, loadPois, loadStaticAreas, loadUnits, submitPlace, loadRemotePaths, createRemotePath, deleteRemotePath, updateRemotePath } from "./data";
import { searchEverything } from "./search";
import { fetchRoute, COSTING_LABEL, buildCampusGraph, campusWalk, nearCampus } from "./routing";
import { GpsController } from "./gps";
import { formatDistance, formatDuration, haversine, COVERAGE_BOUNDS, COVERAGE_CENTER, CAMERA, ANCHOR_BUILDING } from "./geo";
import { BASEMAPS } from "./mapStyle";
import {
  loadUserPaths, saveUserPaths, mergePaths, createPathFeature,
  downloadGeoJSON, type PathCollection
} from "./pathStore";
import { categoryMeta } from "./categories";

const EMPTY_GEO = { type: "FeatureCollection", features: [] };

export default function App() {
  const [pois, setPois] = useState<Poi[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [buildings, setBuildings] = useState<any>(EMPTY_GEO);
  const [paths, setPaths] = useState<any>(EMPTY_GEO);
  const [basePaths, setBasePaths] = useState<any>(EMPTY_GEO);
  const [userPaths, setUserPaths] = useState<PathCollection>(() => loadUserPaths());
  const [editMode, setEditMode] = useState<EditMode>("navigate");
  const [paintBrush, setPaintBrush] = useState<PaintKind>("footway");
  const [paintFloors, setPaintFloors] = useState(1);
  const [paintGuide, setPaintGuide] = useState(true);
  const [paintFreehand, setPaintFreehand] = useState(true);
  const [paintCollapsed, setPaintCollapsed] = useState(false);
  const [mapFrozen, setMapFrozen] = useState(false);
  const [draftCoords, setDraftCoords] = useState<[number, number][]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);
  const [selectedPathCoords, setSelectedPathCoords] = useState<[number, number][] | null>(null);
  const [selectedPathIsUser, setSelectedPathIsUser] = useState(false);
  const [editStatus, setEditStatus] = useState("");
  const shellRef = useRef<HTMLElement | null>(null);
  const [roads, setRoads] = useState<any>(EMPTY_GEO);
  const [boundary, setBoundary] = useState<any>(EMPTY_GEO);
  const [sports, setSports] = useState<any>(EMPTY_GEO);
  const [vegetation, setVegetation] = useState<any>(EMPTY_GEO);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [selectedPoi, setSelectedPoi] = useState<Poi | null>(null);
  const [selectedHit, setSelectedHit] = useState<SearchHit | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [destination, setDestination] = useState<string>("");
  const [gps, setGps] = useState<GpsState>({ status: "idle", position: null, message: "", method: null });
  const [categories, setCategories] = useState<string[]>([]);
  const [basemapId, setBasemapId] = useState("studio");
  const [showRoads, setShowRoads] = useState(true);
  const [showCampus, setShowCampus] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Loading map data…");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [addPlace, setAddPlace] = useState<{ lat: number; lon: number; name: string } | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [costing, setCosting] = useState<Costing>("pedestrian");
  const [manualStart, setManualStart] = useState<[number, number] | null>(null);
  const [pickMode, setPickMode] = useState(false);

  const mapRef = useRef<any>(null);
  const frozenDestRef = useRef<{ lon: number; lat: number } | null>(null);
  const mapGet = () => mapRef.current || (typeof window !== "undefined" ? (window as any).__uoeMap : null);
  const gpsCtl = useRef<GpsController | null>(null);
  const viewCenter = useRef<[number, number]>(COVERAGE_CENTER);
  const readyRef = useRef(false);

  // ---------------------------------------------------------------- bootstrap
  useEffect(() => {
    const ctl = new GpsController(s => setGps(s));
    gpsCtl.current = ctl;
    return () => ctl.stop();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [p, u, a] = await Promise.all([loadPois(), loadUnits(), loadStaticAreas()]);
      if (!alive) return;
      setPois(p.pois);
      setUnits(u);
      setAreas(a);
      const [b, pa, r, bd, sp, vg] = await Promise.all([
        fetch("/data/campus-buildings.geojson").then(x => x.json()).catch(() => EMPTY_GEO),
        fetch("/data/all-paths.geojson").then(x => x.json()).catch(() => EMPTY_GEO),
        fetch("/data/roads.geojson").then(x => x.json()).catch(() => EMPTY_GEO),
        fetch("/data/campus-boundary.geojson").then(x => x.json()).catch(() => EMPTY_GEO),
        fetch("/data/campus-sports.geojson").then(x => x.json()).catch(() => EMPTY_GEO),
        fetch("/data/campus-vegetation.geojson").then(x => x.json()).catch(() => EMPTY_GEO)
      ]);
      if (!alive) return;
      setBuildings(b); setBasePaths(pa); setRoads(r); setBoundary(bd); setSports(sp); setVegetation(vg);
      const local = loadUserPaths();
      let remoteFeats: any[] = [];
      try {
        const remote = await loadRemotePaths();
        remoteFeats = remote.features || [];
        if (remote.source === "api") setApiOnline(true);
      } catch { /* ignore */ }
      const remoteCol: PathCollection = {
        type: "FeatureCollection",
        features: remoteFeats.map((f: any) => ({
          ...f,
          properties: { ...(f.properties || {}), user: true, source: f.properties?.source || "user-drawn" },
        })),
      };
      // Prefer backend paths; keep local-only drafts not yet synced
      const remoteIds = new Set(remoteCol.features.map(f => String(f.properties.id)));
      const localOnly = {
        type: "FeatureCollection" as const,
        features: local.features.filter(f => !remoteIds.has(String(f.properties.id))),
      };
      const combined: PathCollection = {
        type: "FeatureCollection",
        features: [...remoteCol.features, ...localOnly.features],
      };
      setUserPaths(combined);
      saveUserPaths(combined);
      setPaths(mergePaths(pa, combined));
      try { buildCampusGraph(mergePaths(pa, combined), r); } catch { /* graph optional */ }
      const health = await apiHealth();
      if (!alive) return;
      setApiOnline(health?.ok === true);
      setStatus(
        p.source === "api"
          ? "Live location database"
          : "Campus map ready"
      );
    })();
    return () => { alive = false; };
  }, []);

  // ---------------------------------------------------------------- search
  const runSearch = useCallback(async () => {
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setStatus("Searching…");
    try {
      const hits = await searchEverything(q, pois, units, {
        center: viewCenter.current,
        near: gps.position ? [gps.position.lon, gps.position.lat] : null
      });
      setResults(hits);
      setSheetOpen(true);
      setStatus(hits.length ? hits.length + " result(s)" : "No results. Try a different spelling.");
    } catch {
      setStatus("Search is unavailable right now.");
    } finally {
      setBusy(false);
    }
  }, [query, pois, units, gps.position]);

  const selectHit = useCallback((h: SearchHit) => {
    setSelectedHit(h);
    setRoute(null);
    if (h.pending || h.lat === null || h.lon === null) {
      setSelectedPoi(null);
      setStatus(h.name + " has no surveyed position yet - it is listed for the field survey.");
      setSheetOpen(true);
      return;
    }
    const found = pois.find(x => x.id === h.id);
    setSelectedPoi(found ?? ({
      id: h.id, name: h.name, display_name: h.name, category: h.category,
      subcategory: h.subcategory ?? "", label: h.label ?? "", lat: h.lat, lon: h.lon,
      address: h.address ?? "", city: "Eldoret", phone: "", website: "",
      opening_hours: "", source: h.source, verified: false, osm_type: "", osm_id: "",
      campus: false
    } as Poi));
    setDestination(h.name);
    if (h.lat !== null && h.lon !== null) frozenDestRef.current = { lon: h.lon, lat: h.lat };
    if (h.source !== "map-drop") mapGet()?.flyTo({ center: [h.lon!, h.lat!], zoom: Math.max(mapRef.current.getZoom(), 17), essential: true });
    setSheetOpen(true);
  }, [pois]);

  // ---------------------------------------------------------------- routing
  const origin = (): [number, number] | null => {
    if (gps.position) return [gps.position.lon, gps.position.lat];
    if (manualStart) return manualStart;
    return null;
  };

  const goDirections = useCallback(async () => {
    const dest = selectedPoi ?? (selectedHit && selectedHit.lat !== null ? {
      id: selectedHit.id, name: selectedHit.name, display_name: selectedHit.name,
      category: selectedHit.category, subcategory: selectedHit.subcategory ?? "",
      label: selectedHit.label ?? "", lat: selectedHit.lat!, lon: selectedHit.lon!,
      address: selectedHit.address ?? "", city: "Eldoret", phone: "", website: "",
      opening_hours: "", source: selectedHit.source, verified: false, osm_type: "",
      osm_id: "", campus: false
    } as Poi : null);
    if (!dest) { setStatus("Choose a destination first."); return; }
    const from = origin();
    if (!from) {
      setPickMode(true);
      setStatus("Tap the map to set your starting point, then press Directions again.");
      return;
    }
    setBusy(true);
    setStatus("Calculating a route…");
    try {
      const end: [number, number] = frozenDestRef.current
        ? [frozenDestRef.current.lon, frozenDestRef.current.lat]
        : [dest.lon, dest.lat];
      const r = await fetchRoute(from, end, costing);
      // Snap endpoints so the thread meets the puck and destination pin with no gap
      const geom = r.geometry?.length ? [...r.geometry] : [];
      if (geom.length) {
        geom[0] = [from[0], from[1]];
        geom[geom.length - 1] = [end[0], end[1]];
      }
      const snapped = { ...r, geometry: geom };
      setRoute(snapped);
      if (geom.length >= 2) {
        const b = geom.reduce(
          (acc: any, c: any) => acc.extend(c),
          new maplibregl.LngLatBounds(geom[0] as [number, number], geom[0] as [number, number])
        );
        mapGet()?.fitBounds(b, { padding: { top: 100, bottom: 140, left: 48, right: 48 }, maxZoom: 18 });
      }
      setStatus("Route ready: " + formatDistance(r.distance_m) + ", about " + formatDuration(r.duration_s));
    } catch (e: any) {
      setStatus("Could not calculate a route: " + (e?.message ?? "routing service unavailable"));
    } finally {
      setBusy(false);
    }
  }, [selectedPoi, selectedHit, gps.position, manualStart, costing]);

  // Hard lock map interactions whenever freeze toggles
  useEffect(() => {
    const m = mapGet();
    if (!m) return;
    try {
      if (mapFrozen) {
        m.dragPan.disable();
        m.dragRotate.disable();
        m.boxZoom.disable();
        m.keyboard.disable();
        try { m.touchZoomRotate.disable(); } catch { /* */ }
        try { m.touchPitch.disable(); } catch { /* */ }
        try { m.scrollZoom.disable(); } catch { /* */ }
        m.getCanvas().style.cursor = "crosshair";
      } else if (editMode !== "paint") {
        m.dragPan.enable();
        m.dragRotate.enable();
        m.boxZoom.enable();
        m.keyboard.enable();
        try { m.touchZoomRotate.enable(); } catch { /* */ }
        try { m.touchPitch.enable(); } catch { /* */ }
        try { m.scrollZoom.enable(); } catch { /* */ }
        m.getCanvas().style.cursor = "";
      }
    } catch { /* */ }
  }, [mapFrozen, editMode]);

  // Auto-draw route only when destination / start mode changes — NOT on every GPS tick
  const destKey = selectedPoi?.id || selectedHit?.id || "";
  const hasStart = !!(gps.position || manualStart);
  useEffect(() => {
    if (!destKey) return;
    if (!hasStart) {
      setStatus("Turn on location (☰ → My location) to see the route.");
      return;
    }
    const t = window.setTimeout(() => { void goDirections(); }, 320);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destKey, hasStart, costing]);

  // Keep the thread glued to the "my location" puck while walking (re-routes locally, no network).
  const lastLiveRef = useRef<{ lon: number; lat: number; t: number } | null>(null);
  useEffect(() => {
    const pos = gps.position;
    const dest = frozenDestRef.current;
    if (!route || !pos || !dest || costing !== "pedestrian" || gps.status !== "active" || gps.method === "manual") return;
    const now = Date.now(), last = lastLiveRef.current;
    const moved = last ? haversine(last.lat, last.lon, pos.lat, pos.lon) : Infinity;
    if (last && (moved < 3 || now - last.t < 900)) return;
    lastLiveRef.current = { lon: pos.lon, lat: pos.lat, t: now };
    const from: [number, number] = [pos.lon, pos.lat], to: [number, number] = [dest.lon, dest.lat];
    let next = nearCampus(from[0], from[1]) && nearCampus(to[0], to[1]) ? campusWalk(from, to) : null;
    if (!next) {
      const geom = route.geometry.map(c => [c[0], c[1]] as [number, number]);
      geom[0] = from;
      next = { ...route, geometry: geom };
    }
    setRoute(next);
    if (haversine(pos.lat, pos.lon, dest.lat, dest.lon) < 12) setStatus("You have arrived.");
  }, [gps.position?.lon, gps.position?.lat]);

  // ---------------------------------------------------------------- GPS
  const locateMe = useCallback(() => {
    if (gps.status === "active" && gps.position) {
      mapGet()?.flyTo({ center: [gps.position.lon, gps.position.lat], zoom: 17, essential: true });
      return;
    }
    void gpsCtl.current?.start();
  }, [gps.status, gps.position]);

  const resetToAnchor = useCallback(() => {
    const map = mapRef.current || (window as any).__uoeMap;
    map?.flyTo({
      center: CAMERA.center,
      zoom: CAMERA.initialZoom,
      bearing: 0,
      pitch: 0,
      essential: true,
    });
  }, []);

  const set3dCamera = (pitch: number, zoom?: number) => {
    const map = mapGet();
    if (!map) return;
    const move = () => map.easeTo({
      pitch,
      bearing: map.getBearing() || -28,
      ...(zoom === undefined ? {} : { zoom: Math.max(map.getZoom(), zoom) }),
      duration: 550,
    });
    if (basemapId !== "studio-3d") {
      map.once("style.load", move);
      setBasemapId("studio-3d");
    } else {
      move();
    }
  };

  
  const persistUserPaths = useCallback((next: PathCollection) => {
    setUserPaths(next);
    saveUserPaths(next);
    const merged = mergePaths(basePaths, next);
    setPaths(merged);
    try { buildCampusGraph(merged, roads); } catch { /* optional */ }
  }, [basePaths, roads]);

  const onEditMode = useCallback((m: EditMode) => {
    setEditMode(m);
    if (m === "paint") {
      setMapFrozen(true);
      const map = mapGet();
      if (map) {
        try {
          map.dragPan.disable();
          map.dragRotate.disable();
          map.boxZoom.disable();
          map.keyboard.disable();
          try { map.touchZoomRotate.disable(); } catch { /* */ }
          try { map.scrollZoom.disable(); } catch { /* */ }
          map.getCanvas().style.cursor = "crosshair";
        } catch { /* */ }
      }
    }
    if (m === "navigate") {
      setMapFrozen(false);
      const map = mapGet();
      if (map) {
        try {
          map.dragPan.enable();
          map.dragRotate.enable();
          map.boxZoom.enable();
          map.keyboard.enable();
          try { map.touchZoomRotate.enable(); } catch { /* */ }
          try { map.scrollZoom.enable(); } catch { /* */ }
          map.getCanvas().style.cursor = "";
        } catch { /* */ }
      }
    }
    setDraftCoords([]);
    setSelectedPathId(null);
    setSelectedPathCoords(null);
    setEditStatus(
      m === "paint" ? "Tap Freeze, then drag to trace. Hide tools for full map."
        : m === "draw-path" ? "Draw mode: tap the map to place path points."
      : m === "edit-path" ? "Tap a path, then drag the white points to reshape it."
      : m === "delete-path" ? "Tap a path to remove it."
      : m === "draw-sports" ? "Tap corners of a pitch/court, then Save."
      : m === "edit-building" ? "Tap a building to set its name."
      : ""
    );
  }, []);

  
  const onPaintMove = useCallback((lon: number, lat: number) => {
    setDraftCoords(prev => {
      if (prev.length) {
        const [a, b] = prev[prev.length - 1];
        const dlon = (lon - a) * 111320 * Math.cos((lat * Math.PI) / 180);
        const dlat = (lat - b) * 110540;
        // skip micro-jitter under ~0.6 m
        if (Math.hypot(dlon, dlat) < 0.6) return prev;
      }
      return [...prev, [lon, lat] as [number, number]];
    });
  }, []);

  const onDrawClick = useCallback((lon: number, lat: number) => {
    setDraftCoords(prev => [...prev, [lon, lat]]);
  }, []);

  const onUndoVertex = useCallback(() => {
    setDraftCoords(prev => prev.slice(0, -1));
  }, []);

  const onCancelDraw = useCallback(() => {
    setDraftCoords([]);
    setEditStatus("Drawing cancelled.");
  }, []);

  const onFinishPath = useCallback(() => {
    setDraftCoords(coords => {
      if (coords.length < 2) return coords;
      const brush = brushById(paintBrush);
      if (brush.geometry === "polygon") {
        // Building: close ring if needed
        if (coords.length < 3) return coords;
        const ring = [...coords];
        const a0 = ring[0], aN = ring[ring.length - 1];
        if (a0[0] !== aN[0] || a0[1] !== aN[1]) ring.push([a0[0], a0[1]]);
        const id = "user-building-" + Date.now().toString(36);
        const feat: any = {
          type: "Feature",
          properties: {
            id,
            name: "Building",
            kind: "building",
            levels: paintFloors,
            color: brush.color,
            user: true,
            source: "user-paint",
            campus: 1,
          },
          geometry: { type: "Polygon", coordinates: [ring] },
        };
        // Store buildings as path-like extra features is awkward; keep in userPaths with polygon geom
        const next: PathCollection = {
          type: "FeatureCollection",
          features: [...userPaths.features, feat as any],
        };
        persistUserPaths(next);
        setEditStatus(`Building saved · ${paintFloors} floor(s).`);
        return [];
      }
      const feat = createPathFeature(coords, brush.label);
      feat.properties = {
        ...feat.properties,
        name: brush.label,
        highway: brush.highway || brush.id,
        barrier: brush.barrier,
        kind: brush.id,
        color: brush.color,
        width_m: brush.widthM,
        user: true,
        source: "user-paint",
      };
      const next: PathCollection = {
        type: "FeatureCollection",
        features: [...userPaths.features, feat],
      };
      persistUserPaths(next);
      setEditStatus("Saving…");
      (async () => {
        const res = await createRemotePath({
          id: feat.properties.id,
          name: feat.properties.name,
          coordinates: coords,
          highway: String(feat.properties.highway || "footway"),
          surface: brush.group === "path" ? "unpaved" : "paved",
        });
        if (res.ok && res.feature) {
          const synced = res.feature;
          const features = next.features.map(f =>
            f.properties.id === feat.properties.id
              ? { ...synced, properties: { ...synced.properties, ...feat.properties, user: true } }
              : f
          );
          persistUserPaths({ type: "FeatureCollection", features });
          setEditStatus(brush.label + " saved.");
        } else {
          setEditStatus(brush.label + " saved on this device.");
        }
      })();
      return [];
    });
  }, [userPaths, persistUserPaths, paintBrush, paintFloors]);

  const onDrawDoubleClick = useCallback(() => {
    onFinishPath();
  }, [onFinishPath]);

  const onPathSelect = useCallback((pathId: string, coords: [number, number][], isUser: boolean) => {
    setSelectedPathId(pathId);
    setSelectedPathCoords(coords.map(c => [c[0], c[1]] as [number, number]));
    setSelectedPathIsUser(isUser);
    setEditStatus(isUser ? "Drag points to reshape. Save when done." : "Base path — edits save as a corrected user path.");
  }, []);

  const onVertexDrag = useCallback((index: number, lon: number, lat: number) => {
    setSelectedPathCoords(prev => {
      if (!prev) return prev;
      const next = prev.map((c, i) => (i === index ? [lon, lat] as [number, number] : c));
      return next;
    });
  }, []);

  const onSavePathEdit = useCallback(async () => {
    if (!selectedPathId || !selectedPathCoords || selectedPathCoords.length < 2) return;
    // Update local feature collection
    const updateFeat = (f: any) => {
      if (String(f.properties?.id) !== selectedPathId) return f;
      return {
        ...f,
        properties: { ...f.properties, user: true, source: f.properties?.source === "base" ? "user-corrected" : f.properties?.source },
        geometry: { type: "LineString", coordinates: selectedPathCoords },
      };
    };
    const inUser = userPaths.features.some(f => String(f.properties.id) === selectedPathId);
    let nextFeatures = inUser
      ? userPaths.features.map(updateFeat)
      : [...userPaths.features, {
          type: "Feature" as const,
          properties: {
            id: selectedPathId,
            name: "Corrected path",
            highway: "footway",
            source: "user-corrected",
            user: true,
          },
          geometry: { type: "LineString" as const, coordinates: selectedPathCoords },
        }];
    const next: PathCollection = { type: "FeatureCollection", features: nextFeatures };
    persistUserPaths(next);
    setEditStatus("Saving path correction…");
    if (inUser || selectedPathIsUser) {
      const res = await updateRemotePath(selectedPathId, { coordinates: selectedPathCoords });
      if (!res.ok) {
        // create if update failed (base path id may not exist server-side)
        const created = await createRemotePath({
          id: selectedPathId,
          name: "Corrected path",
          coordinates: selectedPathCoords,
        });
        setEditStatus(created.ok ? "Correction saved to backend." : ("Saved locally — " + (created.error || res.error)));
      } else {
        setEditStatus("Path correction saved to backend.");
      }
    } else {
      const created = await createRemotePath({
        id: selectedPathId,
        name: "Corrected path",
        coordinates: selectedPathCoords,
      });
      setEditStatus(created.ok ? "Correction saved to backend." : ("Saved locally — " + (created.error || "offline")));
    }
  }, [selectedPathId, selectedPathCoords, selectedPathIsUser, userPaths, persistUserPaths]);

  const onBuildingSelect = useCallback((id: string, props: Record<string, unknown>) => {
    const current = String(props.name || props.label || "");
    const name = window.prompt("Building name", current);
    if (name === null) return;
    setBuildings((prev: any) => ({
      type: "FeatureCollection",
      features: (prev?.features || []).map((f: any) => {
        const fid = String(f.properties?.id || f.id || "");
        if (fid !== id) return f;
        return {
          ...f,
          properties: {
            ...f.properties,
            name,
            label: name,
            campus: 1,
            user_named: true,
          },
        };
      }),
    }));
    try {
      const key = "uoe-apple-building-names";
      const map = JSON.parse(localStorage.getItem(key) || "{}");
      map[id] = name;
      localStorage.setItem(key, JSON.stringify(map));
    } catch { /* ignore */ }
    setEditStatus(`Named building “${name}”.`);
  }, []);

  const onFinishSports = useCallback(() => {
    setDraftCoords(prev => {
      if (prev.length < 3) {
        setEditStatus("Need at least 3 corners for a sports area.");
        return prev;
      }
      const ring = [...prev, prev[0]];
      const name = window.prompt("Sports area name (e.g. Football pitch)", "Sports pitch") || "Sports pitch";
      setSports((s: any) => ({
        type: "FeatureCollection",
        features: [
          ...(s?.features || []),
          {
            type: "Feature",
            properties: { name, leisure: "pitch", sport: "multi", source: "user-drawn" },
            geometry: { type: "Polygon", coordinates: [ring] },
          },
        ],
      }));
      try {
        const key = "uoe-apple-sports-areas";
        const existing = JSON.parse(localStorage.getItem(key) || "[]");
        existing.push({ name, coordinates: [ring] });
        localStorage.setItem(key, JSON.stringify(existing));
      } catch { /* ignore */ }
      setEditStatus(`Saved sports area “${name}”.`);
      return [];
    });
  }, []);



  const onPathClick = useCallback((pathId: string, isUser: boolean) => {
    if (editMode !== "delete-path") return;
    if (isUser) {
      const next: PathCollection = {
        type: "FeatureCollection",
        features: userPaths.features.filter(f => f.properties.id !== pathId),
      };
      persistUserPaths(next);
      setEditStatus("Deleting on server…");
      (async () => {
        const res = await deleteRemotePath(pathId);
        setEditStatus(res.ok ? "Path deleted on backend." : ("Deleted locally — server: " + (res.error || "unavailable")));
      })();
    } else {
      // Hide base path locally by storing a tombstone list
      const hiddenKey = "uoe-apple-hidden-base-paths";
      let hidden: string[] = [];
      try { hidden = JSON.parse(localStorage.getItem(hiddenKey) || "[]"); } catch { hidden = []; }
      if (!hidden.includes(pathId)) hidden.push(pathId);
      localStorage.setItem(hiddenKey, JSON.stringify(hidden));
      setPaths((prev: any) => ({
        type: "FeatureCollection",
        features: (prev?.features || []).filter((f: any) => String(f.properties?.id || f.id) !== pathId),
      }));
      setEditStatus("Base path hidden on this device.");
    }
  }, [editMode, userPaths, persistUserPaths]);

  const onExportPaths = useCallback(() => {
    downloadGeoJSON(
      { type: "FeatureCollection", features: paths?.features || [] },
      "uoe-campus-paths-export.geojson"
    );
    setEditStatus("Exported paths GeoJSON.");
  }, [paths]);

  const onClearUserPaths = useCallback(() => {
    if (!confirm("Delete all paths you drew on this device?")) return;
    persistUserPaths({ type: "FeatureCollection", features: [] });
    setEditStatus("Cleared your drawn paths.");
  }, [persistUserPaths]);

  const onToggleFullscreen = useCallback(() => {
    const el = shellRef.current || document.documentElement;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);


  const onMapClick = useCallback((lon: number, lat: number) => {
    // Editing modes handle their own clicks inside MapView
    if (editMode !== "navigate") return;

    if (pickMode) {
      setManualStart([lon, lat]);
      gpsCtl.current?.setManual(lon, lat, "Start point picked on the map");
      setPickMode(false);
      setStatus("Start point set.");
      return;
    }

    // Drop destination anywhere on the map
    const dropped: SearchHit = {
      id: "drop-" + lon.toFixed(5) + "-" + lat.toFixed(5),
      name: "Dropped pin",
      category: "Services",
      subcategory: "",
      label: "Dropped pin",
      lat, lon,
      address: "",
      source: "map-drop",
      verified: false,
      kind: "poi",
      distance_m: null,
    };
    selectHit(dropped);
  }, [pickMode, selectHit, editMode]);

  const onViewportChange = useCallback((bbox: number[]) => {
    const map = mapRef.current;
    if (map) viewCenter.current = [map.getCenter().lng, map.getCenter().lat];
  }, []);

  // ---------------------------------------------------------------- categories
  const toggleCategory = useCallback((id: string) => {
    setCategories(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    setSheetOpen(true);
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of pois) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [pois]);

  const categoryPois = useMemo(() => {
    if (!categories.length) return [];
    const anchor = gps.position ? [gps.position.lon, gps.position.lat] : COVERAGE_CENTER;
    return pois
      .filter(p => categories.includes(p.category))
      .map(p => ({ p, d: haversine(anchor[1], anchor[0], p.lat, p.lon) }))
      .sort((a, b) => a.d - b.d)
      .map(x => x.p);
  }, [pois, categories, gps.position]);

  const distanceToSelected = useMemo(() => {
    if (!selectedPoi) return null;
    const anchor = gps.position ? [gps.position.lon, gps.position.lat] : viewCenter.current;
    return Math.round(haversine(anchor[1], anchor[0], selectedPoi.lat, selectedPoi.lon));
  }, [selectedPoi, gps.position]);

  const schools = units.filter(u => u.level === "school");
  const deptsBySchool: Record<string, Unit[]> = {};
  for (const u of units) {
    if (u.level !== "department" || !u.parent) continue;
    (deptsBySchool[u.parent] ||= []).push(u);
  }

  const reportPlace = useCallback(async (payload: { name: string; category: string; lat: number; lon: number; note: string }) => {
    const res = await submitPlace(payload);
    if (res.ok) {
      setStatus("Location report sent for verification.");
      setAddPlace(null);
    }
    return res;
  }, []);

  return (
    <main className={"app-shell minimal" + (editMode === "paint" ? " painting" : "")} ref={shellRef as any}>

      <button type="button" className="menu-fab" onClick={() => setMenuOpen(true)} aria-label="Open menu" data-testid="menu-button">
        ☰
      </button>
      
      <div className="view-angle-bar" aria-label="View angle">
        <button type="button" title="Top-down aerial" onClick={() => {
          const m = mapGet(); if (!m) return;
          m.easeTo({ pitch: 0, bearing: 0, duration: 500 });
        }}>Top</button>
        <button type="button" title="Angled 3D" onClick={() => {
          set3dCamera(56, 16.2);
        }}>3D</button>
        <button type="button" title="Street-level tilt" onClick={() => {
          set3dCamera(68, 17);
        }}>Walk</button>
        <button type="button" title="Top-down aerial" onClick={() => {
          setBasemapId("studio");
          const m = mapGet(); if (!m) return;
          m.easeTo({ pitch: 0, bearing: 0, duration: 500 });
        }}>Flat</button>
        <button type="button" title="Rotate left" onClick={() => {
          const m = mapGet(); if (!m) return;
          m.easeTo({ bearing: m.getBearing() - 45, duration: 350 });
        }}>↺</button>
        <button type="button" title="Rotate right" onClick={() => {
          const m = mapGet(); if (!m) return;
          m.easeTo({ bearing: m.getBearing() + 45, duration: 350 });
        }}>↻</button>
      </div>

      <MenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        query={query}
        onQuery={setQuery}
        onSearch={() => { runSearch(); setMenuOpen(false); }}
        busy={busy}
        basemapId={basemapId}
        onBasemap={(id) => { setBasemapId(id); }}
        basemaps={BASEMAPS.map(b => ({ id: b.id, label: b.label }))}
        editMode={editMode}
        onEditMode={onEditMode}
        onLocate={() => { locateMe(); setMenuOpen(false); }}
        onToggleFullscreen={onToggleFullscreen}
        fullscreen={fullscreen}
        onExport={onExportPaths}
        status={status}
        editStatus={editStatus}
        gpsActive={gps.status === "active"}
        apiOnline={apiOnline}
      />
      <PaintToolbox
        open={editMode === "paint"}
        collapsed={paintCollapsed}
        onCollapsed={setPaintCollapsed}
        brushId={paintBrush}
        onBrush={(id) => { setPaintBrush(id); }}
        onClose={() => { setPaintCollapsed(false); onEditMode("navigate"); }}
        floors={paintFloors}
        onFloors={setPaintFloors}
        guide={paintGuide}
        onGuide={(v) => {
          setPaintGuide(v);
          if (v) setBasemapId("paths-only");
        }}
        points={draftCoords.length}
        onUndo={onUndoVertex}
        onCancel={onCancelDraw}
        onSave={() => {
          const brush = brushById(paintBrush);
          if (brush.geometry === "polygon") {
            if (draftCoords.length >= 3) onFinishPath();
          } else if (draftCoords.length >= 2) onFinishPath();
        }}
        canSave={brushById(paintBrush).geometry === "polygon" ? draftCoords.length >= 3 : draftCoords.length >= 2}
        status={editStatus}
        freehand={paintFreehand}
        onFreehand={setPaintFreehand}
      />
      {editMode === "paint" && (
        <button
          type="button"
          className={"freeze-fab" + (mapFrozen ? " on" : "")}
          onClick={() => {
            setMapFrozen(f => {
              const next = !f;
              const m = mapGet();
              if (m) {
                try {
                  if (next) {
                    m.dragPan.disable();
                    m.dragRotate.disable();
                    m.boxZoom.disable();
                    m.keyboard.disable();
                    try { m.touchZoomRotate.disable(); } catch { /* */ }
                    try { m.touchPitch.disable(); } catch { /* */ }
                    try { m.scrollZoom.disable(); } catch { /* */ }
                    m.getCanvas().style.cursor = "crosshair";
                  } else {
                    m.dragPan.enable();
                    m.dragRotate.enable();
                    m.boxZoom.enable();
                    m.keyboard.enable();
                    try { m.touchZoomRotate.enable(); } catch { /* */ }
                    try { m.touchPitch.enable(); } catch { /* */ }
                    try { m.scrollZoom.enable(); } catch { /* */ }
                    m.getCanvas().style.cursor = "";
                  }
                } catch { /* */ }
              }
              return next;
            });
          }}
          title={mapFrozen ? "Unfreeze map" : "Freeze map to draw"}
        >
          {mapFrozen ? "Locked" : "Freeze"}
        </button>
      )}

      {editMode === "draw-path" && (
        <div className="draw-strip">
          <span>{draftCoords.length < 2 ? "Tap map to draw" : `${draftCoords.length} points`}</span>
          <button type="button" onClick={onUndoVertex} disabled={draftCoords.length < 1}>Undo</button>
          <button type="button" onClick={onCancelDraw}>Cancel</button>
          <button type="button" className="primary" onClick={onFinishPath} disabled={draftCoords.length < 2}>Save</button>
        </div>
      )}
      {editMode === "edit-path" && (
        <div className="draw-strip">
          <span>{selectedPathId ? "Drag white points" : "Tap a path"}</span>
          {selectedPathId && (
            <button type="button" className="primary" onClick={onSavePathEdit}>Save moves</button>
          )}
          <button type="button" onClick={() => onEditMode("navigate")}>Done</button>
        </div>
      )}
      {editMode === "draw-sports" && (
        <div className="draw-strip">
          <span>{draftCoords.length < 3 ? "Tap corners" : `${draftCoords.length} corners`}</span>
          <button type="button" onClick={onUndoVertex} disabled={draftCoords.length < 1}>Undo</button>
          <button type="button" onClick={onCancelDraw}>Cancel</button>
          <button type="button" className="primary" onClick={onFinishSports} disabled={draftCoords.length < 3}>Save</button>
        </div>
      )}
      {editMode === "delete-path" && (
        <div className="draw-strip"><span>Tap a path to delete</span><button type="button" onClick={() => onEditMode("navigate")}>Done</button></div>
      )}
      {editMode === "edit-building" && (
        <div className="draw-strip"><span>Tap a building to name it</span><button type="button" onClick={() => onEditMode("navigate")}>Done</button></div>
      )}

      <TopBar
        query={query}
        onQuery={setQuery}
        onSearch={runSearch}
        busy={busy}
        basemapId={basemapId}
        basemaps={BASEMAPS.map(b => ({ id: b.id, label: b.label, note: b.note }))}
        onBasemap={setBasemapId}
        onLocate={locateMe}
        gpsActive={gps.status === "active"}
        apiOnline={apiOnline}
        fullscreen={fullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />
      <div className="layer-switch" role="group" aria-label="Map layer">
        {[["studio","Studio"],["studio-3d","3D Walk"],["satellite","Aerial"],["paths-only","Paths"]].map(([id,label]) => (
          <button key={id} className={basemapId === id ? "on" : ""} onClick={() => setBasemapId(id)} data-testid={"layer-" + id}>{label}</button>
        ))}
      </div>

      <CategoryBar active={categories} onToggle={toggleCategory} counts={counts} />

      <section className="workspace">
        <aside className={"sidebar" + (sheetOpen ? " open" : "")}>
          <button className="sheet-handle" onClick={() => setSheetOpen(o => !o)} aria-label="Toggle panel" />

          {results.length > 0 && (
            <div className="results" data-testid="results">
              <div className="section-label">RESULTS</div>
              {results.map((r, i) => (
                <button className="result" key={i} onClick={() => selectHit(r)} data-testid="result-item">
                  <span className="pin-dot" style={{ background: categoryMeta(r.category).color }} />
                  <span className="result-text">
                    <b>{r.name}</b>
                    <small>{r.detail || r.category}</small>
                  </span>
                  {r.distance_m !== null && r.distance_m !== undefined && (
                    <span className="result-dist">{formatDistance(r.distance_m)}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {(selectedPoi || selectedHit) && (
            <PlaceCard
              poi={selectedPoi}
              hit={selectedHit}
              distanceM={distanceToSelected}
              onDirections={goDirections}
              onClose={() => { setSelectedPoi(null); setSelectedHit(null); setRoute(null); }}
              onReport={(lat, lon, name) => setAddPlace({ lat, lon, name })}
            />
          )}

          <RoutePanel
            route={route}
            destination={destination}
            onClose={() => setRoute(null)}
            onStepClick={(lon, lat) => mapGet()?.flyTo({ center: [lon, lat], zoom: 18, essential: true })}
          />

          {categories.length > 0 && (
            <div className="cat-results" data-testid="category-results">
              <div className="section-label">{categories.join(", ").toUpperCase()} NEARBY</div>
              {categoryPois.length === 0 && <div className="empty">Nothing of that type is mapped yet in this area.</div>}
              {categoryPois.slice(0, 40).map(p => (
                <button className="result" key={p.id} onClick={() => selectHit({
                  id: p.id, name: p.name || p.label, category: p.category, subcategory: p.subcategory,
                  label: p.label, lat: p.lat, lon: p.lon, address: p.address, source: p.source,
                  verified: p.verified, kind: "poi",
                  distance_m: Math.round(haversine(
                    gps.position ? gps.position.lat : COVERAGE_CENTER[1],
                    gps.position ? gps.position.lon : COVERAGE_CENTER[0],
                    p.lat, p.lon))
                })}>
                  <span className="pin-dot" style={{ background: categoryMeta(p.category).color }} />
                  <span className="result-text"><b>{p.name || p.label}</b><small>{p.label}</small></span>
                </button>
              ))}
            </div>
          )}

          <div className="tools">
            <div className="section-label">NAVIGATION</div>
            <div className="costing">
              {(["pedestrian", "bicycle", "auto"] as Costing[]).map(c => (
                <button key={c} className={costing === c ? "on" : ""} onClick={() => setCosting(c)}>
                  {COSTING_LABEL[c]}
                </button>
              ))}
            </div>
            <button className="tool" onClick={locateMe} data-testid="tool-locate">
              <span className="target-icon" /> <span>{gps.status === "active" ? "Centre on my location" : "Find my location"}</span>
            </button>
            {gps.status === "active" && (
              <button className="tool" onClick={() => gpsCtl.current?.stop()}>⊘ <span>Stop GPS</span></button>
            )}
            <button className="tool" onClick={() => { setPickMode(true); setStatus("Tap the map to set your starting point."); }}>
              ⌖ <span>Set start point on the map</span>
            </button>
            <button className="tool" onClick={() => {
              const c = mapGet()?.getCenter();
              setAddPlace({ lat: c?.lat ?? 0.574191, lon: c?.lng ?? 35.306707, name: "" });
            }}>
              + <span>Add a missing place</span>
            </button>
            <button className="tool" onClick={() => { setSelectedPoi(null); setSelectedHit(null); setRoute(null); setResults([]); setCategories([]); setQuery(""); }}>
              × <span>Clear selection</span>
            </button>
          </div>

          <div className="layers">
            <div className="section-label">MAP LAYERS</div>
            <label><input type="checkbox" checked={showCampus} onChange={e => setShowCampus(e.target.checked)} /> <span>Campus detail</span></label>
            <button type="button" className="ghost" style={{marginTop: 8}} onClick={resetToAnchor}
              title={"Centre on " + ANCHOR_BUILDING.name}>
              Reset to campus centre
            </button>
            <label><input type="checkbox" checked={showRoads} onChange={e => setShowRoads(e.target.checked)} /> <span>Road network (OSM vector)</span></label>
          </div>

          <div className="units">
            <div className="section-label">OFFICIAL CAMPUS UNITS</div>
            <p className="units-note">
              {units.length} official Schools and Departments published by the University of Eldoret.
              Positions are still being surveyed, so they are listed without a map marker.
            </p>
            <div className="units-scroll">
              {schools.map(s => (
                <div key={s.id} className="unit-school">
                  <b>{s.name.replace(/^School of /, "")}</b>
                  {deptsBySchool[s.id]?.length > 0 && (
                    <div className="unit-depts">
                      {deptsBySchool[s.id].map(d => (
                        <button key={d.id} onClick={() => { setQuery(d.name); void runSearch(); }}>
                          {d.name.replace(/^Department of /, "")}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="status" data-testid="status">{status}</div>
          {gps.status !== "idle" && (
            <div className={"gps-note " + gps.status} data-testid="gps-note">{gps.message}</div>
          )}
          <div className="notice">
            <b>Data status</b><br />
            The Hybrid basemap is traced straight from the satellite tiles it renders: buildings,
            roads, footpaths, vegetation and bare earth are vectorised from the Esri World Imagery
            raster (campus at 0.30 m/px, surrounding area at 0.60 m/px). The map camera covers
            the expanded neighborhood data bounds, with the densest
            building and facility detail near campus, centred on
            0.577198 N, 35.305560 E. Streets,
            boundaries and point-of-interest tags come from OpenStreetMap (ODbL). Campus buildings
            do not all have verified names or surveyed entrance coordinates; names are not inferred
            from building-footprint datasets. Some Gate C path geometry still needs field verification.
            Missing locations are collected through the "Add a missing place" workflow and published
            after verification.
          </div>
          <footer>
            Map data © OpenStreetMap contributors · Satellite tiles © Esri, Maxar, Earthstar
            Geographics · Tiles: OpenStreetMap / CyclOSM / OpenTopoMap · Routing: campus paths +
            Valhalla
          </footer>
        </aside>

        <div className={"map-wrap" + (editMode !== "navigate" ? " edit-" + editMode : "")}>
          <MapView
            pois={categories.length ? categoryPois : pois}
            areas={areas}
            buildings={buildings}
            paths={paths}
            roads={roads}
            boundary={boundary}
            sports={sports}
            vegetation={vegetation}
            pathsData={paths}
            route={route}
            selected={selectedPoi}
            gps={gps}
            basemapId={basemapId}
            showRoads={showRoads}
            showCampus={showCampus}
            selectedCategories={categories}
            onSelectPoi={p => selectHit({
              id: p.id, name: p.name || p.label, category: p.category, subcategory: p.subcategory,
              label: p.label, lat: p.lat, lon: p.lon, address: p.address, source: p.source,
              verified: p.verified, kind: "poi", distance_m: null
            })}
            onMapClick={onMapClick}
            onViewportChange={onViewportChange}
            onBasemapChange={setBasemapId}
            editMode={editMode}
            paintGuide={paintGuide && editMode === "paint"}
            paintFreehand={paintFreehand}
            mapFrozen={mapFrozen}
            onPaintMove={onPaintMove}
            paintColor={brushById(paintBrush).color}
            paintWidthM={brushById(paintBrush).widthM}
            draftCoords={draftCoords}
            onDrawClick={onDrawClick}
            onDrawDoubleClick={onDrawDoubleClick}
            onPathClick={onPathClick}
            selectedPathId={selectedPathId}
            selectedPathCoords={selectedPathCoords}
            onPathSelect={onPathSelect}
            onVertexDrag={onVertexDrag}
            onBuildingSelect={onBuildingSelect}
            view3d={basemapId === "studio-3d"}
          />
          <EditToolbar
            mode={editMode}
            onMode={onEditMode}
            drawingPoints={draftCoords.length}
            onFinishPath={onFinishPath}
            onCancelDraw={onCancelDraw}
            onUndoVertex={onUndoVertex}
            onExport={onExportPaths}
            onClearUserPaths={onClearUserPaths}
            userPathCount={userPaths.features.length}
            status={editStatus}
          />
          
      {route && (selectedPoi || selectedHit) && (
        <div className="route-thread-card">
          <div className="route-thread-text">
            <b>{destination || selectedPoi?.name || selectedHit?.name || "Destination"}</b>
            <span>
              {formatDistance(route.distance_m)}
              {route.duration_s ? ` · ${formatDuration(route.duration_s)}` : ""}
            </span>
          </div>
          <button type="button" className="route-thread-close" onClick={() => setRoute(null)} aria-label="Clear route">×</button>
        </div>
      )}
      {(selectedPoi || selectedHit) && !route && !busy && (
        <div className="route-thread-card">
          <div className="route-thread-text">
            <b>{selectedPoi?.name || selectedHit?.name}</b>
            <span>{gps.position || manualStart ? "Getting route…" : "Enable location for route"}</span>
          </div>
          <button type="button" className="route-thread-go" onClick={() => void goDirections()}>Go</button>
        </div>
      )}

          <div className="map-hint">University of Eldoret main campus · Chepkoilel</div>
          {pickMode && <div className="pick-banner">Tap the map to set your starting point</div>}
        </div>
      </section>

      {addPlace && (
        <AddPlaceDialog
          lat={addPlace.lat}
          lon={addPlace.lon}
          name={addPlace.name}
          onClose={() => setAddPlace(null)}
          onSubmit={reportPlace}
        />
      )}
    </main>
  );
}
