/**
 * Where we take work.
 *
 * Harford County is home, but it is not the edge (Jordan, Dec 8: "We do
 * service outside of Harford County"). A Dundalk lights lead was told "we
 * only work in Harford County" by the autopilot, and before that Perry Hall,
 * Essex and northeast Baltimore leads were skipped the same way. So the area
 * is a radius round Bel Air that takes in Harford, eastern Baltimore County
 * (Perry Hall, Parkville, Towson, Essex, Dundalk), northeast Baltimore City
 * and western Cecil County (Rising Sun, North East, Elkton).
 *
 * Nobody is ever turned away by the code. Past the radius a person decides.
 */
import { insideHarford } from "@/lib/harford-shape";

/** Bel Air, the middle of Harford County. */
export const SERVICE_CENTRE = { lat: 39.5359, lng: -76.3483 };

/** How far from Bel Air we take work without asking. */
export const SERVICE_RADIUS_MILES = 30;

/** Straight-line miles from Bel Air. */
export function milesFromBelAir(lat: number, lng: number): number {
  const r = 3958.8;
  const rad = Math.PI / 180;
  const dLat = (lat - SERVICE_CENTRE.lat) * rad;
  const dLng = (lng - SERVICE_CENTRE.lng) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(SERVICE_CENTRE.lat * rad) * Math.cos(lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export type AreaZone =
  /** In Harford County: county map data, prices go out on their own. */
  | "harford"
  /** Outside Harford but near enough: we do the work, a travel charge may apply. */
  | "nearby"
  /** Past the radius: a person decides. Never an automatic no. */
  | "far";

export function serviceZone(lat: number, lng: number): AreaZone {
  if (insideHarford(lat, lng)) return "harford";
  return milesFromBelAir(lat, lng) <= SERVICE_RADIUS_MILES ? "nearby" : "far";
}

/** In Harford or near enough to it. */
export function insideServiceArea(lat: number, lng: number): boolean {
  return serviceZone(lat, lng) !== "far";
}
