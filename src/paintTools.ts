/** Paint toolbox definitions — colors are data, styles can change later. */

export type PaintKind =
  | "footway"
  | "path"
  | "track"
  | "service"
  | "residential"
  | "secondary"
  | "primary"
  | "wall"
  | "fence"
  | "boundary"
  | "building";

export interface PaintBrush {
  id: PaintKind;
  label: string;
  group: "road" | "path" | "barrier" | "building";
  /** Default map colour — stored on feature so it can be rethemed later */
  color: string;
  /** Painted stroke width in metres (visual scale on map) */
  widthM: number;
  /** highway tag equivalent */
  highway?: string;
  /** barrier tag */
  barrier?: string;
  geometry: "line" | "polygon";
  minPoints: number;
}

export const PAINT_BRUSHES: PaintBrush[] = [
  { id: "footway", label: "Footpath", group: "path", color: "#f5f4f2", widthM: 2.2, highway: "footway", geometry: "line", minPoints: 2 },
  { id: "path", label: "Dirt path", group: "path", color: "#e8dcc8", widthM: 1.8, highway: "path", geometry: "line", minPoints: 2 },
  { id: "track", label: "Track", group: "path", color: "#d4c4a8", widthM: 3, highway: "track", geometry: "line", minPoints: 2 },
  { id: "service", label: "Service road", group: "road", color: "#ffffff", widthM: 4, highway: "service", geometry: "line", minPoints: 2 },
  { id: "residential", label: "Campus road", group: "road", color: "#ffffff", widthM: 5.5, highway: "residential", geometry: "line", minPoints: 2 },
  { id: "secondary", label: "Main road", group: "road", color: "#fff8e7", widthM: 7, highway: "secondary", geometry: "line", minPoints: 2 },
  { id: "primary", label: "Highway", group: "road", color: "#ffe8a3", widthM: 9, highway: "primary", geometry: "line", minPoints: 2 },
  { id: "fence", label: "Fence", group: "barrier", color: "#6b7280", widthM: 1.2, barrier: "fence", geometry: "line", minPoints: 2 },
  { id: "wall", label: "Wall", group: "barrier", color: "#4b5563", widthM: 1.6, barrier: "wall", geometry: "line", minPoints: 2 },
  { id: "boundary", label: "School wall", group: "barrier", color: "#1f2937", widthM: 2.4, barrier: "wall", geometry: "line", minPoints: 2 },
  { id: "building", label: "Building", group: "building", color: "#e8e6e3", widthM: 0, geometry: "polygon", minPoints: 3 },
];

export function brushById(id: PaintKind): PaintBrush {
  return PAINT_BRUSHES.find(b => b.id === id) || PAINT_BRUSHES[0];
}
