/**
 * Salting priced off the client's own house.
 *
 * The flat list ($90 both / $80 driveway / $55 walks) was the median of what
 * past clients paid, so it is right for a middling house and wrong for the
 * rest: a 2,500 sq ft driveway and a townhouse pad paid the same. Here the
 * county's 2025 outlines of paved ground (see data/salt-measure.ts) give the
 * driveway, the walkways on the lot and the public sidewalk out front, and
 * the price follows the square feet the client actually ticks.
 *
 * The shape of the price is a stop fee plus a rate per hundred square feet.
 * The stop is the drive and getting out of the truck, which is the same for
 * every house; the rate is the spreading. Walks cost more per foot than a
 * driveway because they are done by hand with a scoop round steps and edges,
 * a driveway is one pass with a spreader.
 *
 * The numbers are set so a typical Harford house lands near the confirmed
 * flat prices: a 1,700 sq ft driveway comes to $85, 450 sq ft of walks to
 * $60, and both together to $100. Measured against the 2026 paid salting
 * jobs, it comes out a little under what those clients paid (median $85
 * against $90), never far over.
 */

/** The parts of a property a client can ask us to treat. */
export type SaltPart = "driveway" | "walkways" | "sidewalk";

export const SALT_PARTS: SaltPart[] = ["driveway", "walkways", "sidewalk"];

export const SALT_PART_LABEL: Record<SaltPart, { title: string; note: string }> = {
  driveway: { title: "Driveway", note: "So the car gets out safe in the morning." },
  walkways: { title: "Walkways and steps", note: "Front walk, steps and the path to the door." },
  sidewalk: { title: "Sidewalk out front", note: "The public sidewalk along your lot." },
};

/** Square feet of each part, as measured or as a typical house has them. */
export interface HouseSize {
  drivewaySqft: number;
  walkwaysSqft: number;
  sidewalkSqft: number;
  /** Which of the three came off the county map rather than being a typical size. */
  measured: Record<SaltPart, boolean>;
}

/** A house as the salt page measured it. */
export interface MeasuredHouse extends HouseSize {
  /** False when the address isn't on a Harford parcel (or the county didn't answer): every size is typical. */
  found: boolean;
  /** The county has no driveway on the lot and the lot is tiny: a townhouse, priced on a parking pad. */
  townhouse: boolean;
}

/** What one treatment costs before the area, in cents: the drive and the stop. */
export const STOP_CENTS = 4_000;
/** Per hundred square feet of driveway, in cents. */
export const DRIVEWAY_PER_100_CENTS = 250;
/** Per hundred square feet of walkway or sidewalk, in cents. Hand work, so dearer than the driveway. */
export const WALK_PER_100_CENTS = 400;
/** No treatment goes for less than this. */
export const MIN_TREATMENT_CENTS = 5_500;
/** Digging out and brushing off one car, each visit, in cents. */
export const CAR_CENTS = 2_000;
/** Most cars anybody can ask us to dig out. */
export const MAX_CARS = 4;

const ROUND_TO_CENTS = 500;

/**
 * Sizes for when the county map has nothing for a part: a typical
 * single-family Harford driveway and walk, and a townhouse pad when the house
 * is a townhouse (no driveway of its own on the county map).
 */
export const TYPICAL_SIZE: Omit<HouseSize, "measured"> = {
  drivewaySqft: 1_700,
  walkwaysSqft: 200,
  sidewalkSqft: 300,
};

/** A townhouse's parking pad, when the county shows no driveway on its lot. */
export const TOWNHOUSE_PAD_SQFT = 400;

/** Bounds a measurement is held inside, so one odd outline can't make a silly price. */
export const SIZE_LIMIT: Record<SaltPart, { min: number; max: number }> = {
  driveway: { min: 150, max: 6_000 },
  walkways: { min: 0, max: 1_500 },
  sidewalk: { min: 0, max: 1_500 },
};

export function sizeOf(size: HouseSize, part: SaltPart): number {
  if (part === "driveway") return size.drivewaySqft;
  if (part === "walkways") return size.walkwaysSqft;
  return size.sidewalkSqft;
}

/** A size held inside its part's bounds and rounded to ten square feet. */
export function clampSize(part: SaltPart, sqft: number): number {
  const { min, max } = SIZE_LIMIT[part];
  const n = Number.isFinite(sqft) ? sqft : 0;
  return Math.round(Math.min(max, Math.max(min, n)) / 10) * 10;
}

export interface HousePick {
  parts: SaltPart[];
  cars: number;
}

export interface HousePrice {
  /** One treatment, rounded, cars included. */
  perTreatmentCents: number;
  /** Of which, the cars. */
  carsCents: number;
  /** Square feet treated, all ticked parts together. */
  sqft: number;
  /** Which of the old three-way surfaces this is, for the order row. */
  surface: "driveway" | "sidewalks" | "both";
}

/** What one treatment costs for the parts ticked on this house. Null when nothing is ticked. */
export function priceHouse(size: HouseSize, pick: HousePick): HousePrice | null {
  const parts = SALT_PARTS.filter((p) => pick.parts.includes(p));
  if (parts.length === 0) return null;
  let raw = STOP_CENTS;
  let sqft = 0;
  for (const part of parts) {
    const area = clampSize(part, sizeOf(size, part));
    sqft += area;
    raw += (area / 100) * (part === "driveway" ? DRIVEWAY_PER_100_CENTS : WALK_PER_100_CENTS);
  }
  const area = Math.max(MIN_TREATMENT_CENTS, Math.round(raw / ROUND_TO_CENTS) * ROUND_TO_CENTS);
  const cars = Math.max(0, Math.min(MAX_CARS, Math.round(Number(pick.cars) || 0)));
  const carsCents = cars * CAR_CENTS;
  const hasDrive = parts.includes("driveway");
  const hasWalk = parts.includes("walkways") || parts.includes("sidewalk");
  return {
    perTreatmentCents: area + carsCents,
    carsCents,
    sqft,
    surface: hasDrive && hasWalk ? "both" : hasDrive ? "driveway" : "sidewalks",
  };
}

/** One line for the team and the job: what was bought and how big each part is. */
export function describePick(size: HouseSize, pick: HousePick): string {
  const parts = SALT_PARTS.filter((p) => pick.parts.includes(p)).map((p) => {
    const sqft = clampSize(p, sizeOf(size, p)).toLocaleString("en-US");
    return `${SALT_PART_LABEL[p].title.toLowerCase()} ${sqft} sq ft${size.measured[p] ? "" : " (typical size, check on site)"}`;
  });
  const cars = Math.max(0, Math.min(MAX_CARS, Math.round(Number(pick.cars) || 0)));
  if (cars > 0) parts.push(`dig out ${cars} car${cars === 1 ? "" : "s"}`);
  return parts.join(", ");
}

/** A typical house, every part marked as not measured. */
export function typicalHouse(): MeasuredHouse {
  return { ...TYPICAL_SIZE, measured: { driveway: false, walkways: false, sidewalk: false }, found: false, townhouse: false };
}
