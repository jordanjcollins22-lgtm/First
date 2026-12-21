import {
  area as turfArea,
  booleanClockwise,
  buffer,
  difference,
  featureCollection,
  intersect,
  polygon,
  union,
} from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";

import { parseParcel, type LngLat } from "@/lib/lot-map";
import { clampSize, TOWNHOUSE_PAD_SQFT, typicalHouse, type MeasuredHouse } from "@/lib/salt-house";

/**
 * Measures a house for salting off Harford County's own maps: the property
 * line from the parcel layer, and the driveway and sidewalks from the
 * county's 2025 outlines of paved ground. No map for the client to tap: the
 * instant-estimate funnel lost nearly everybody at that step.
 *
 * Walkways are the county's sidewalk shapes inside the lot (the front walk
 * and path to the door); the sidewalk out front is the same layer in a strip
 * just past the lot line, which is where the public sidewalk runs.
 *
 * Never throws and never refuses: a part the county has nothing for comes
 * back at a typical size, marked as not measured, and the team checks it.
 */

const COUNTY = "https://hcggis.harfordcountymd.gov/arcgis/rest/services";
const PARCELS = `${COUNTY}/County_Data/Cadastral/MapServer/0/query`;
const IMPERVIOUS = `${COUNTY}/Hosted/Impervious_2025/FeatureServer/0/query`;

const SQFT_PER_M2 = 10.7639;
/** How far past the lot line the public sidewalk is looked for, in metres. */
const SIDEWALK_STRIP_M = 5;
/** The county's lines are a little off: a driveway edge just over the line still counts. */
const LOT_SLACK_M = 1;

type Poly = Feature<Polygon | MultiPolygon>;

async function countyQuery(layer: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(layer);
  url.searchParams.set("f", "json");
  url.searchParams.set("inSR", "4326");
  url.searchParams.set("outSR", "4326");
  url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  url.searchParams.set("returnGeometry", "true");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { signal: AbortSignal.timeout(7000), cache: "no-store" });
  if (!response.ok) throw new Error(`County map service answered ${response.status}`);
  return response.json();
}

function closed(ring: number[][]): number[][] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  return first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
}

/**
 * One county shape as a polygon. The county sends outer rings clockwise and
 * holes the other way, all in one list, so a sidewalk network that loops
 * round a block comes with the block as a hole that has to be cut back out.
 */
function shapeOf(rings: number[][][]): Poly | null {
  const usable = rings.filter((r) => r.length >= 4).map(closed);
  const outers = usable.filter((r) => booleanClockwise(r as LngLat[]));
  const holes = usable.filter((r) => !booleanClockwise(r as LngLat[]));
  if (outers.length === 0) return null;
  let shape: Poly | null =
    outers.length === 1
      ? polygon([outers[0]])
      : (union(featureCollection(outers.map((r) => polygon([r])))) as Poly | null);
  for (const hole of holes) {
    if (!shape) break;
    shape = difference(featureCollection([shape, polygon([hole])])) as Poly | null;
  }
  return shape;
}

function overlapSqft(a: Poly, b: Poly | null): number {
  if (!b) return 0;
  const both = intersect(featureCollection([a, b]));
  return both ? turfArea(both) * SQFT_PER_M2 : 0;
}

function envelope(ring: LngLat[], padMetres: number): string {
  const lat = ring[0][1];
  const dLng = padMetres / (Math.cos((lat * Math.PI) / 180) * 111320);
  const dLat = padMetres / 110574;
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return [Math.min(...lngs) - dLng, Math.min(...lats) - dLat, Math.max(...lngs) + dLng, Math.max(...lats) + dLat].join(",");
}

export type { MeasuredHouse };

export async function measureHouseForSalt(lat: number, lng: number): Promise<MeasuredHouse> {
  const typical = typicalHouse();
  try {
    const parcel = parseParcel(
      await countyQuery(PARCELS, {
        geometry: `${lng},${lat}`,
        geometryType: "esriGeometryPoint",
        outFields: "Shape_Acre,ST_SQ_FT,P_ST_NO,LANDUSE",
      }),
    );
    if (!parcel) return typical;

    const paved = (await countyQuery(IMPERVIOUS, {
      geometry: envelope(parcel.ring, SIDEWALK_STRIP_M + 10),
      geometryType: "esriGeometryEnvelope",
      where: "description IN ('DRIVEWAY','SIDEWALK')",
      outFields: "description",
    })) as { features?: { attributes?: { description?: string }; geometry?: { rings?: number[][][] } }[] };

    const lot = polygon([closed(parcel.ring)]);
    const lotLoose = buffer(lot, LOT_SLACK_M, { units: "meters" }) as Poly | undefined;
    const lotTight = buffer(lot, 0.5, { units: "meters" }) as Poly | undefined;
    const strip = buffer(lot, SIDEWALK_STRIP_M, { units: "meters" }) as Poly | undefined;
    const outFront = strip && lotTight ? (difference(featureCollection([strip, lotTight])) as Poly | null) : null;

    let driveway = 0;
    let walkways = 0;
    let sidewalk = 0;
    for (const feature of paved.features ?? []) {
      const shape = shapeOf(feature.geometry?.rings ?? []);
      if (!shape) continue;
      if (feature.attributes?.description === "DRIVEWAY") {
        driveway += lotLoose ? overlapSqft(shape, lotLoose) : 0;
      } else {
        walkways += lotTight ? overlapSqft(shape, lotTight) : 0;
        sidewalk += overlapSqft(shape, outFront);
      }
    }

    // A lot under a tenth of an acre with no driveway of its own is a
    // townhouse: the car sits on a pad or a shared lot the county draws as
    // parking, not as this home's driveway.
    const small = (parcel.lotSqft ?? Infinity) < 4_500;
    const hasDrive = driveway >= 100;
    const townhouse = !hasDrive && small;
    return {
      drivewaySqft: clampSize("driveway", hasDrive ? driveway : townhouse ? TOWNHOUSE_PAD_SQFT : typical.drivewaySqft),
      walkwaysSqft: clampSize("walkways", walkways),
      sidewalkSqft: clampSize("sidewalk", sidewalk),
      measured: { driveway: hasDrive, walkways: true, sidewalk: true },
      found: true,
      townhouse,
    };
  } catch (err) {
    console.error("couldn't measure the house for salt:", err);
    return typical;
  }
}
