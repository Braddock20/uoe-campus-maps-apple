/** Shared types for the UoE campus map app. */

export type Category =
  | "Food" | "Drinks" | "Nightlife" | "Accommodation" | "Attraction" | "Nature"
  | "Shopping" | "Healthcare" | "Education" | "Transport" | "Services" | "Campus";

export interface Poi {
  id: string;
  name: string;
  display_name: string;
  category: Category | string;
  subcategory: string;
  label: string;
  lat: number;
  lon: number;
  address: string;
  city: string;
  phone: string;
  website: string;
  opening_hours: string;
  source: string;
  verified: boolean;
  osm_type: string;
  osm_id: string;
  campus: boolean;
}

export interface Unit {
  id: string;
  name: string;
  level: "school" | "department";
  parent: string | null;
  source_url: string;
  location: [number, number] | null;
  verified: boolean;
  description?: string;
}

export interface Area {
  id: string;
  name: string;
  kind: string;
  label?: string;
  lat: number;
  lon: number;
  source: string;
}

export interface SearchHit {
  id: string;
  name: string;
  category: string;
  subcategory?: string;
  label?: string;
  lat: number | null;
  lon: number | null;
  address?: string;
  source: string;
  verified?: boolean;
  distance_m?: number | null;
  kind: "poi" | "unit" | "place";
  detail?: string;
  pending?: boolean;
}

export interface RouteStep {
  instruction: string;
  street: string;
  distance_m: number;
  time_s: number;
  maneuver_type: number;
  maneuver_modifier?: number;
  lon: number;
  lat: number;
}

export interface Route {
  geometry: [number, number][];
  steps: RouteStep[];
  distance_m: number;
  duration_s: number;
  costing: Costing;
  provider?: string;
  source: string;
}

export type Costing = "pedestrian" | "bicycle" | "auto";

export interface GpsPosition {
  lon: number;
  lat: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  at: number;
}

export type GpsStatus =
  | "idle" | "requesting" | "active" | "denied" | "unavailable" | "timeout" | "error";

export interface GpsState {
  status: GpsStatus;
  position: GpsPosition | null;
  message: string;
  method: "watch" | "coarse" | "manual" | null;
}
