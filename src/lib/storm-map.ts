/**
 * The roofer's storm map (Jordan 2026-12-19): a circle on every house, filled
 * by the biggest hail NOAA's radar put over it, outlined by whether we've
 * talked to them yet. Free NOAA MRMS hail data stands in for the $600/month
 * tool (Predictive Sales AI) the roofer pays for now.
 */

/** NOAA MRMS hail, cropped to Harford County: one 0.01° grid, storm days with half-inch hail or bigger. */
export type HailGrid = { north: number; west: number; dlat: number; dlon: number; rows: number; cols: number };
/** cells: [row, col, hail in mm]. */
export type StormDay = { date: string; maxMm: number; cells: [number, number, number][] };
export type HailData = { source: string; grid: HailGrid; days: StormDay[] };

export const MM_PER_INCH = 25.4;
export const inches = (mm: number) => Math.round((mm / MM_PER_INCH) * 100) / 100;

/** How big, in words people use for hail. */
export function hailWords(mm: number): string {
  const i = mm / MM_PER_INCH;
  if (i >= 2.75) return "baseball";
  if (i >= 1.75) return "golf ball";
  if (i >= 1.5) return "ping pong ball";
  if (i >= 1) return "quarter";
  if (i >= 0.75) return "penny";
  return "pea to marble";
}

/** Circle fill by hail size. Insurers start paying attention around 1". */
export const HAIL_STEPS: { minIn: number; color: string; label: string }[] = [
  { minIn: 0, color: "#e5e7eb", label: "No hail" },
  { minIn: 0.5, color: "#fde047", label: '½"–¾"' },
  { minIn: 0.75, color: "#fb923c", label: '¾"–1"' },
  { minIn: 1, color: "#ef4444", label: '1"–1¾"' },
  { minIn: 1.75, color: "#a21caf", label: '1¾"+' },
];

export function hailColor(mm: number): string {
  const i = mm / MM_PER_INCH;
  let color = HAIL_STEPS[0].color;
  for (const s of HAIL_STEPS) if (s.minIn > 0 && i >= s.minIn) color = s.color;
  return color;
}

/** The grid cell a point is in, or null outside the county box. */
export function cellOf(grid: HailGrid, lat: number, lng: number): [number, number] | null {
  const row = Math.floor((grid.north - lat) / grid.dlat);
  const col = Math.floor((lng - grid.west) / grid.dlon);
  if (row < 0 || col < 0 || row >= grid.rows || col >= grid.cols) return null;
  return [row, col];
}

/** Every storm that put hail on this spot, newest first. */
export function hailHistory(data: HailData, lat: number, lng: number): { date: string; mm: number }[] {
  const cell = cellOf(data.grid, lat, lng);
  if (!cell) return [];
  const out: { date: string; mm: number }[] = [];
  for (const day of data.days) {
    const hit = day.cells.find((c) => c[0] === cell[0] && c[1] === cell[1]);
    if (hit) out.push({ date: day.date, mm: hit[2] });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Wind (Jordan 2026-12-19): National Weather Service reports of trees, wires and
 * roofs blown down, plus measured gusts (scripts/pull-harford-wind.py). Model gust
 * maps undercount thunderstorm wind here, so a house's wind = reports near it.
 */
export type WindReport = {
  date: string;
  utc: string;
  lat: number;
  lng: number;
  /** mph: measured, or estimated from the damage; null when not given. */
  mph: number | null;
  measured: boolean;
  kind: "Wind" | "Tornado";
  place: string;
  text: string;
};
export type WindData = { source: string; reports: WindReport[] };

/** A report counts for a house when it was within this many miles. */
export const WIND_NEAR_MILES = 1;
/** The house sheet also lists reports out to this distance. */
export const WIND_LIST_MILES = 2;

export function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 69.05;
  const dLng = (lng2 - lng1) * 69.17 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

/** Wind reports within `miles` of a spot, newest first, with how far away each was. */
export function windNear(data: WindData, lat: number, lng: number, miles = WIND_LIST_MILES): (WindReport & { miles: number })[] {
  const out: (WindReport & { miles: number })[] = [];
  for (const r of data.reports) {
    const d = milesBetween(lat, lng, r.lat, r.lng);
    if (d <= miles) out.push({ ...r, miles: Math.round(d * 10) / 10 });
  }
  return out.sort((a, b) => (a.utc < b.utc ? 1 : -1));
}

/** Strength of a report for coloring: tornado counts as the top step; no number = damaging (58). */
export const windMph = (r: Pick<WindReport, "mph" | "kind">) => (r.kind === "Tornado" ? 90 : r.mph ?? 58);

/** Circle fill by wind. The NWS calls 58 mph and up "severe", where shingles start to go. */
export const WIND_STEPS: { minMph: number; color: string; label: string }[] = [
  { minMph: 1, color: "#93c5fd", label: "Under 58 mph" },
  { minMph: 58, color: "#3b82f6", label: "58–69 mph" },
  { minMph: 70, color: "#1e3a8a", label: "70+ mph or tornado" },
];

export function windColor(mph: number): string {
  let color = HAIL_STEPS[0].color;
  for (const s of WIND_STEPS) if (mph >= s.minMph) color = s.color;
  return color;
}

export function windWords(r: Pick<WindReport, "mph" | "kind" | "measured">): string {
  if (r.kind === "Tornado") return "Tornado";
  if (r.mph == null) return "Damaging wind";
  return `${r.mph} mph ${r.measured ? "measured" : "est."}`;
}

/** Where we are with a house. "none" = nobody has knocked yet. */
export const DOOR_STATUSES = [
  { value: "none", label: "Not yet", color: "#ffffff" },
  { value: "not_home", label: "Not home", color: "#94a3b8" },
  { value: "talked", label: "Talked", color: "#2563eb" },
  { value: "interested", label: "Interested", color: "#16a34a" },
  { value: "booked", label: "Booked", color: "#9333ea" },
  { value: "no", label: "Not interested", color: "#111827" },
] as const;
export type DoorStatus = (typeof DOOR_STATUSES)[number]["value"];

export const toDoorStatus = (v: unknown): DoorStatus =>
  DOOR_STATUSES.some((s) => s.value === v) ? (v as DoorStatus) : "none";
export const doorColor = (s: DoorStatus) => DOOR_STATUSES.find((d) => d.value === s)!.color;

/** A house on the map. key = county map/parcel + address, so it survives county re-numbering of rows. */
export type House = {
  key: string;
  address: string;
  lat: number;
  lng: number;
  yearBuilt: number | null;
  owner: string | null;
};

const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** "19 Atwood Rd, Bel Air" from the county's parcel fields. Null for land with no street number. */
export function parcelAddress(a: Record<string, unknown>): string | null {
  const no = typeof a.P_ST_NO === "number" && a.P_ST_NO > 0 ? String(a.P_ST_NO) : null;
  const name = typeof a.P_ST_NAME === "string" ? a.P_ST_NAME.trim() : "";
  if (!no || !name) return null;
  const parts = [a.P_ST_DIREC, name, a.P_ST_TYPE].filter((p): p is string => typeof p === "string" && p.trim() !== "");
  const city = typeof a.P_CITY === "string" && a.P_CITY.trim() ? `, ${title(a.P_CITY.trim())}` : "";
  return `${no} ${title(parts.join(" "))}${city}`;
}

/** Houses are only fetched this close in: a whole town is thousands of parcels. */
export const HOUSE_MIN_ZOOM = 15;
/** The box the map may ask for, about 1.5 km a side. */
export const MAX_BOX_DEG = 0.02;

const DIRECTIONS = new Set(["N", "S", "E", "W", "NORTH", "SOUTH", "EAST", "WEST", "NE", "NW", "SE", "SW"]);

/**
 * "19 Atwood Rd, Bel Air" -> { number: 19, street: "ATWOOD" }: the house
 * number and the first word of the street name, which is what the county's
 * parcel records match on. Only letters and digits get through to the query.
 */
export function parseAddressQuery(q: string): { number: number; street: string } | null {
  const words = q.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const i = words.findIndex((w) => /^\d{1,6}$/.test(w));
  if (i < 0) return null;
  const rest = words.slice(i + 1);
  const street = rest.find((w, j) => !(j === 0 && DIRECTIONS.has(w) && rest.length > 1));
  if (!street) return null;
  return { number: Number(words[i]), street: street.slice(0, 22) };
}
