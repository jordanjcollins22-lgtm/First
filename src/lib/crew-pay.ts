import { CREW_SPLIT, LABOR_PER_TECH_HOUR, TECH_FLOOR_PER_HOUR } from "@/lib/hiring/positions";

/** Every job is budgeted for a crew of two techs. */
export const BUDGET_TECHS = 2;

export interface CrewPayArea {
  /** What the client was quoted for this area, in cents. */
  priceCents: number | null | undefined;
  /** What the materials for it cost us, in cents. Never part of the crew's pay. */
  materialsCents: number;
  /** A partner business doing the area is not paid out of our crew's pool. */
  performedBy?: "own" | "partner";
  /** What the office set this area to pay the crew, in cents, in place of the 38%. */
  setCents?: number | null;
}

export interface CrewPay {
  /** The crew's whole pool for the job: 38% of the labor part of the price. */
  poolCents: number;
  /** Each area's share of the pool, in the same order as the areas given (0 for a partner's area). */
  areaCents: number[];
  /** Tech-hours the labor was budgeted for, at $95 a tech-hour. */
  budgetTechHours: number;
  /** Clock hours with the budgeted crew of two. */
  budgetCrewHours: number;
  /** Each tech's floor, an hour, whatever the split comes to. */
  floorPerHour: number;
}

/**
 * What a job pays the crew, from the signed proposal's areas.
 *
 * The crew shares 38% of the labor part of each area: the area's price less
 * what its materials cost. Materials are never part of their pay. When the
 * client was given a discount, the areas are scaled down to what was actually
 * agreed, so the crew is paid on the real price. An area the office set a
 * pay for by hand pays exactly that. Returns null when no area of
 * ours has a price, so the page says nothing rather than "$0".
 *
 * Only ever the crew's number: nothing here is the client's price.
 */
export function crewPay(areas: CrewPayArea[], agreedTotalCents?: number | null): CrewPay | null {
  const own = areas.map((a) => (a.performedBy === "partner" || !a.priceCents || a.priceCents <= 0 ? 0 : a.priceCents));
  const quoted = own.reduce((s, c) => s + c, 0);
  if (quoted <= 0 && !areas.some((a) => a.setCents != null)) return null;

  // A discount on the whole proposal comes off every area alike.
  const allQuoted = areas.reduce((s, a) => s + Math.max(0, a.priceCents ?? 0), 0);
  const scale = agreedTotalCents != null && agreedTotalCents > 0 && agreedTotalCents < allQuoted ? agreedTotalCents / allQuoted : 1;

  const areaCents = areas.map((a, i) => {
    if (a.setCents != null && a.setCents >= 0) return Math.round(a.setCents);
    if (!own[i]) return 0;
    const labor = Math.max(0, own[i] * scale - Math.max(0, a.materialsCents));
    return Math.round(labor * CREW_SPLIT);
  });
  const poolCents = areaCents.reduce((s, c) => s + c, 0);
  if (poolCents <= 0) return null;

  const laborDollars = poolCents / CREW_SPLIT / 100;
  const budgetTechHours = Math.round((laborDollars / LABOR_PER_TECH_HOUR) * 10) / 10;
  return {
    poolCents,
    areaCents,
    budgetTechHours,
    budgetCrewHours: Math.round((budgetTechHours / BUDGET_TECHS) * 10) / 10,
    floorPerHour: TECH_FLOOR_PER_HOUR,
  };
}

/** 20330 reads as "$203.30"; whole dollars drop the cents. */
export function payLabel(cents: number): string {
  const dollars = cents / 100;
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/**
 * Crew pay the office set by hand, by area name, from the proposal's options
 * (`crewPayByArea: { "Whole yard": 10000 }`, in cents).
 */
export function readSetPay(rawOptions: unknown): Map<string, number> {
  const out = new Map<string, number>();
  const raw = rawOptions && typeof rawOptions === "object" ? (rawOptions as { crewPayByArea?: unknown }).crewPayByArea : null;
  if (!raw || typeof raw !== "object") return out;
  for (const [name, cents] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof cents === "number" && Number.isFinite(cents) && cents >= 0) out.set(name, Math.round(cents));
  }
  return out;
}
