import { GOOGLE_KEY } from "./data";
import type { Poi, SearchHit } from "./types";

/**
 * Optional Google Maps Platform enrichment.
 *
 * OpenStreetMap holds very little of Eldoret's business layer, so the app can
 * optionally ask Google Places for real business names, ratings, opening hours
 * and photos. This is the official Places API (New) and it only runs when the
 * deployment is built with VITE_GOOGLE_MAPS_API_KEY. Without a key the app
 * stays fully on open data and never calls Google.
 */
export function googleEnabled(): boolean {
  return Boolean(GOOGLE_KEY);
}

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.types",
  "places.primaryType",
  "places.rating",
  "places.userRatingCount",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.regularOpeningHours.openNow",
  "places.currentOpeningHours.openNow",
  "places.googleMapsUri",
  "places.businessStatus",
  "places.photos"
].join(",");

function placeTypeToCategory(types: string[]): string {
  const t = new Set(types.map(x => x.toLowerCase()));
  if (t.has("restaurant") || t.has("bakery") || t.has("meal_takeaway")) return "Food";
  if (t.has("bar") || t.has("night_club")) return "Nightlife";
  if (t.has("coffee_shop") || t.has("cafe")) return "Drinks";
  if (t.has("lodging") || t.has("hotel") || t.has("hostel") || t.has("guest_house")) return "Accommodation";
  if (t.has("tourist_attraction") || t.has("museum") || t.has("art_gallery")) return "Attraction";
  if (t.has("park") || t.has("natural_feature") || t.has("national_park")) return "Nature";
  if (t.has("store") || t.has("supermarket") || t.has("shopping_mall") || t.has("clothing_store")) return "Shopping";
  if (t.has("hospital") || t.has("pharmacy") || t.has("doctor")) return "Healthcare";
  if (t.has("school") || t.has("university") || t.has("library")) return "Education";
  if (t.has("bus_station") || t.has("transit_station") || t.has("airport") || t.has("parking")) return "Transport";
  return "Services";
}

export interface GooglePlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  category: string;
  types: string[];
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  hours: string[];
  googleMapsUri: string;
  photos: { name: string; width: number; height: number }[];
}

export async function googleTextSearch(
  textQuery: string,
  center: [number, number],
  radiusM = 8000,
  openNow = false
): Promise<GooglePlace[]> {
  if (!GOOGLE_KEY) return [];
  const body: any = {
    textQuery,
    maxResultCount: 20,
    locationBias: {
      circle: { center: { latitude: center[1], longitude: center[0] }, radius: radiusM }
    }
  };
  if (openNow) body.openNow = true;
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": GOOGLE_KEY,
      "X-Goog-FieldMask": FIELD_MASK
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data?.places ?? []).map((p: any) => ({
    id: p.id,
    name: p.displayName?.text ?? p.name ?? "Place",
    address: p.formattedAddress ?? "",
    lat: p.location?.latitude ?? 0,
    lon: p.location?.longitude ?? 0,
    category: placeTypeToCategory(p.types ?? []),
    types: p.types ?? [],
    rating: typeof p.rating === "number" ? p.rating : null,
    ratingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    openNow: p.currentOpeningHours?.openNow ?? p.regularOpeningHours?.openNow ?? null,
    hours: p.regularOpeningHours?.weekdayDescriptions ?? [],
    googleMapsUri: p.googleMapsUri ?? "",
    photos: (p.photos ?? []).map((x: any) => ({ name: x.name, width: x.width, height: x.height }))
  }));
}

export function googlePhotoUrl(photoName: string, maxWidth = 400): string {
  if (!GOOGLE_KEY) return "";
  return "https://places.googleapis.com/v1/" + photoName + "/media?maxWidthPx=" + maxWidth
    + "&skipHttpRedirect=true&key=" + GOOGLE_KEY;
}

export function googleToHit(p: GooglePlace, distanceM: number | null): SearchHit {
  return {
    id: "google-" + p.id,
    name: p.name,
    category: p.category,
    subcategory: p.types?.[0] ?? "",
    label: p.types?.[0] ?? "",
    lat: p.lat,
    lon: p.lon,
    address: p.address,
    source: "Google Places",
    verified: false,
    distance_m: distanceM,
    kind: "poi",
    detail: [p.rating ? p.rating.toFixed(1) + " stars" : "", p.openNow ? "Open now" : ""].filter(Boolean).join(" - ")
  };
}

export function googleToPoi(p: GooglePlace): Poi {
  return {
    id: "google-" + p.id,
    name: p.name,
    display_name: p.name,
    category: p.category,
    subcategory: p.types?.[0] ?? "",
    label: p.types?.[0] ?? "",
    lat: p.lat, lon: p.lon,
    address: p.address, city: "Eldoret",
    phone: "", website: p.googleMapsUri,
    opening_hours: p.hours.join("; "),
    source: "Google Places",
    verified: false,
    osm_type: "", osm_id: p.id,
    campus: false
  };
}
