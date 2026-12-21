import "server-only";

import hail from "@/lib/data/harford-hail.json";
import wind from "@/lib/data/harford-wind.json";
import { db } from "@/lib/data/partner-booking-data";
import { centroidOf, ringsOf } from "@/lib/lot-map";
import { MAX_BOX_DEG, parcelAddress, parseAddressQuery, toDoorStatus, type DoorStatus, type HailData, type House, type WindData } from "@/lib/storm-map";

/** NOAA MRMS hail over Harford County since Oct 2020 (scripts/pull-harford-hail.py). */
export const HAIL = hail as unknown as HailData;

/** NWS wind damage reports in Harford since 2020 (scripts/pull-harford-wind.py). */
export const WIND = wind as unknown as WindData;

const PARCELS = "https://hcggis.harfordcountymd.gov/arcgis/rest/services/County_Data/Cadastral/MapServer/0/query";

export type Box = { west: number; south: number; east: number; north: number };

export function cleanBox(b: Box): Box | null {
  const ok = [b.west, b.south, b.east, b.north].every((n) => typeof n === "number" && Number.isFinite(n));
  if (!ok || b.east <= b.west || b.north <= b.south) return null;
  if (b.east - b.west > MAX_BOX_DEG * 1.6 || b.north - b.south > MAX_BOX_DEG) return null;
  return b;
}

/** Every parcel with a street address in the box, as one point each, straight from the county. */
export async function housesInBox(box: Box): Promise<House[]> {
  const url = new URL(PARCELS);
  url.searchParams.set("f", "json");
  url.searchParams.set("geometry", [box.west, box.south, box.east, box.north].join(","));
  url.searchParams.set("geometryType", "esriGeometryEnvelope");
  url.searchParams.set("inSR", "4326");
  url.searchParams.set("outSR", "4326");
  url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  url.searchParams.set("outFields", "MAPPARCEL,P_ST_NO,P_ST_DIREC,P_ST_NAME,P_ST_TYPE,P_CITY,YR_BUILT,OWN_1");
  url.searchParams.set("where", "P_ST_NO > 0");
  url.searchParams.set("returnGeometry", "true");
  url.searchParams.set("geometryPrecision", "6");
  url.searchParams.set("maxAllowableOffset", "0.00005");
  return parcelsToHouses(url);
}

/** Runs a county parcel query and turns each addressed parcel into one point. */
async function parcelsToHouses(url: URL): Promise<House[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!res.ok) throw new Error(`County map service answered ${res.status}`);
  const seen = new Set<string>();
  const out: House[] = [];
  for (const f of ringsOf(await res.json())) {
    const address = parcelAddress(f.attributes);
    if (!address) continue;
    const key = `${String(f.attributes.MAPPARCEL ?? "").trim()}|${address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [lng, lat] = centroidOf(f.ring);
    const yr = Number(f.attributes.YR_BUILT);
    const owner = typeof f.attributes.OWN_1 === "string" ? f.attributes.OWN_1.trim() : "";
    out.push({ key, address, lat, lng, yearBuilt: yr > 1700 && yr < 2100 ? yr : null, owner: owner || null });
  }
  return out;
}

/** Up to 8 Harford parcels matching a typed address like "19 Atwood Rd, Bel Air". */
export async function housesByAddress(query: string): Promise<House[]> {
  const parsed = parseAddressQuery(query);
  if (!parsed) return [];
  const url = new URL(PARCELS);
  url.searchParams.set("f", "json");
  url.searchParams.set("where", `P_ST_NO = ${parsed.number} AND P_ST_NAME LIKE '${parsed.street}%'`);
  url.searchParams.set("outSR", "4326");
  url.searchParams.set("outFields", "MAPPARCEL,P_ST_NO,P_ST_DIREC,P_ST_NAME,P_ST_TYPE,P_CITY,YR_BUILT,OWN_1");
  url.searchParams.set("returnGeometry", "true");
  url.searchParams.set("geometryPrecision", "6");
  url.searchParams.set("maxAllowableOffset", "0.00005");
  url.searchParams.set("resultRecordCount", "8");
  return parcelsToHouses(url);
}

export type Door = { key: string; status: DoorStatus; note: string; updatedAt: string };

/** What the roofer has logged for the houses in the box. */
export async function doorsInBox(partnerId: string, box: Box): Promise<Door[]> {
  const { data, error } = await db()
    .from("partner_doors")
    .select("parcel_key, status, note, updated_at")
    .eq("partner_id", partnerId)
    .gte("lat", box.south)
    .lte("lat", box.north)
    .gte("lng", box.west)
    .lte("lng", box.east);
  if (error) throw error;
  return ((data ?? []) as { parcel_key: string; status: string; note: string | null; updated_at: string }[]).map((r) => ({
    key: r.parcel_key,
    status: toDoorStatus(r.status),
    note: r.note ?? "",
    updatedAt: r.updated_at,
  }));
}
