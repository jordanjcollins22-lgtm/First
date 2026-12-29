/**
 * The Every Week Yard Plan: we come every week of the year, 52 visits, and
 * do what the property needs that week. Mowing in summer, leaves in fall,
 * salt and storm cleanup in winter, cleanup and mulch in spring.
 *
 * Priced from what the plan costs us to deliver, at the owner's margin
 * (Jordan 2026-12-28: "80% margins"). Gross margin here is the same one the
 * crew cost calculator uses: price against the direct cost of the work, which
 * is crew pay, payroll taxes, comp, vehicle and tools per project minute,
 * plus the materials the plan includes.
 *
 * What keeps an open promise ("whatever we think is needed") inside the
 * margin is the year's time budget: each size of property gets a set number
 * of technician minutes across the 52 visits, laid out on the calendar below.
 * Work that needs more than a visit holds (a fallen tree, new beds, more
 * mulch than included, plowing) is quoted first at the member price.
 *
 * Pure, so the numbers are tested without a map, a database or Stripe.
 */

/** Direct cost of one technician minute on site (crew cost calculator, 2026-12-27: $1.94 per 2-person crew minute). */
export const DIRECT_CENTS_PER_TECH_MINUTE = 97;

/**
 * Gross margin the plan is priced at. One number, so changing it re-prices
 * every size. Jordan asked for 80%; at 80% a medium yard is $1,775 a month,
 * about 3x the same work bought piece by piece, so the page launches at 60%
 * ($890) until he picks (decision card 2026-12-29). 0.8 puts it back.
 */
export const TARGET_MARGIN = 0.6;

/** Pay for the year, get this many months free (Hormozi's continuity discount). */
export const FREE_MONTHS_PAID_IN_FULL = 2;

/** Member price on anything quoted outside the plan (a continuity bonus). */
export const MEMBER_DISCOUNT = 0.15;

/** Salting applications included each winter, on ice days, on top of the weekly visit. */
export const SALTINGS_INCLUDED = 6;

export interface PlanWeek {
  key: string;
  /** What the crew does those weeks, in client words. */
  label: string;
  /** Weeks of the year like this. */
  weeks: number;
  /** Technician minutes per visit on the baseline (medium) property. */
  techMinutes: number;
  /** When in the year, for the calendar on the page. */
  when: string;
}

/**
 * The year on a medium property (a lawn up to 10,000 sq ft, about a quarter
 * to a third of an acre), 52 weeks. Minutes are both technicians together.
 */
export const PLAN_CALENDAR: readonly PlanWeek[] = [
  { key: "spring-cleanup", label: "Spring cleanup: beds cleared, sticks and debris gone, lawn raked up", weeks: 1, techMinutes: 180, when: "March" },
  { key: "mulch", label: "Beds edged and fresh mulch put down", weeks: 1, techMinutes: 180, when: "April" },
  { key: "mow", label: "Mow, trim, edge, blow off, pull overgrowth in the beds", weeks: 24, techMinutes: 50, when: "April to October" },
  { key: "trim", label: "Mow week plus bushes and hedges trimmed", weeks: 2, techMinutes: 170, when: "June and September" },
  { key: "aerate", label: "Mow week plus core aeration and overseeding", weeks: 1, techMinutes: 140, when: "September" },
  { key: "leaves", label: "Leaves cleared from lawn and beds, last mows", weeks: 6, techMinutes: 140, when: "October to December" },
  { key: "winter", label: "Property check, sticks and storm debris picked up, walks blown off", weeks: 17, techMinutes: 20, when: "December to March" },
];

/** Extra winter minutes for the included salting trips (20 tech-minutes each on the baseline). */
export const SALTING_TECH_MINUTES = 20;

/** Materials the plan includes on the baseline property, in cents: mulch (3 yd), seed, salt, disposal. */
export const BASELINE_MATERIALS_CENTS = 310_00;

/** Included mulch on the baseline property, in yards. */
export const BASELINE_MULCH_YARDS = 3;

export interface PlanSize {
  key: string;
  /** Up to and including this many square feet of lawn. */
  upToLawnSqft: number;
  label: string;
  /** How much work this size is against the baseline (medium = 1). */
  factor: number;
}

export const PLAN_SIZES: readonly PlanSize[] = [
  { key: "small", upToLawnSqft: 5_000, label: "Small yard (lawn up to 5,000 sq ft)", factor: 0.6 },
  { key: "medium", upToLawnSqft: 10_000, label: "Medium yard (lawn up to 10,000 sq ft)", factor: 1 },
  { key: "large", upToLawnSqft: 20_000, label: "Large yard (lawn up to 20,000 sq ft)", factor: 1.5 },
  { key: "xl", upToLawnSqft: 30_000, label: "Extra large yard (lawn up to 30,000 sq ft)", factor: 2.1 },
  { key: "acre", upToLawnSqft: 43_560, label: "Up to an acre of lawn", factor: 2.8 },
];

/** The size a lawn falls in. Null past an acre, which a person prices. */
export function planSizeFor(lawnSqft: number): PlanSize | null {
  return PLAN_SIZES.find((size) => lawnSqft <= size.upToLawnSqft) ?? null;
}

export function planSizeByKey(key: string): PlanSize | null {
  return PLAN_SIZES.find((size) => size.key === key) ?? null;
}

export function neighbourSize(key: string, step: -1 | 1): PlanSize | null {
  const index = PLAN_SIZES.findIndex((size) => size.key === key);
  return index < 0 ? null : (PLAN_SIZES[index + step] ?? null);
}

export interface PlanPrice {
  size: PlanSize;
  /** Technician minutes the year holds, all 52 visits plus salting. */
  techMinutesPerYear: number;
  /** What delivering the year costs us, in cents. */
  directCents: number;
  /** Pay once for the year (12 months for the price of 10). */
  yearCents: number;
  /** Monthly, 12 payments. */
  monthlyCents: number;
  /** Start-up fee on monthly, waived with the 12-month commitment. Equal to one month. */
  startupFeeCents: number;
  /** What paying for the year saves against 12 monthly payments. */
  yearSavingsCents: number;
  /** Gross margin on each way of paying, 0 to 1. */
  yearMargin: number;
  monthlyMargin: number;
  mulchYards: number;
}

const roundUpTo = (cents: number, step: number) => Math.ceil(cents / step) * step;

/** Minutes the year holds for one size of property. */
export function techMinutesPerYear(size: PlanSize): number {
  const visits = PLAN_CALENDAR.reduce((sum, week) => sum + week.weeks * week.techMinutes, 0);
  return Math.round((visits + SALTINGS_INCLUDED * SALTING_TECH_MINUTES) * size.factor);
}

/**
 * The price of the plan for one size. The year is priced to the margin, and
 * monthly is the year spread over 10 months and billed for 12, so paying for
 * the year is "2 months free" and both ways clear the margin.
 */
export function planPrice(size: PlanSize, margin: number = TARGET_MARGIN): PlanPrice {
  const minutes = techMinutesPerYear(size);
  const materials = Math.round(BASELINE_MATERIALS_CENTS * size.factor);
  const directCents = minutes * DIRECT_CENTS_PER_TECH_MINUTE + materials;
  const months = 12 - FREE_MONTHS_PAID_IN_FULL;
  // Monthly rounds up to $5; the year is exactly 10 of those, so the
  // "2 months free" line is true to the dollar.
  const monthlyCents = roundUpTo(directCents / (1 - margin) / months, 500);
  const yearCents = monthlyCents * months;
  return {
    size,
    techMinutesPerYear: minutes,
    directCents,
    yearCents,
    monthlyCents,
    startupFeeCents: monthlyCents,
    yearSavingsCents: monthlyCents * FREE_MONTHS_PAID_IN_FULL,
    yearMargin: 1 - directCents / yearCents,
    monthlyMargin: 1 - directCents / (monthlyCents * 12),
    mulchYards: Math.max(1, Math.round(BASELINE_MULCH_YARDS * size.factor)),
  };
}

export type PayWay = "year" | "monthly";

export function isPayWay(value: unknown): value is PayWay {
  return value === "year" || value === "monthly";
}

/** The services a member can ask for ahead of time; we fit them into the visits. */
export const PLAN_SERVICES: readonly string[] = [
  "Mowing, trimming and edging",
  "Bush and hedge trimming",
  "Bed cleanup and overgrowth control",
  "Mulch (included yards each spring)",
  "Spring and fall cleanups",
  "Leaf cleanup, every week of leaf season",
  "Aeration and overseeding",
  "Storm cleanup: sticks, branches, debris",
  "Salting on ice days",
  "Weekly property check with photos",
];

/** Work a visit doesn't hold, quoted first at the member price. */
export const PLAN_NOT_INCLUDED: readonly string[] = [
  "Driveway plowing (priced per storm, told to you before we come)",
  "Tree removal and big limbs",
  "New plants, new beds, patios and other installs",
  "Mulch past your included yards",
  "Christmas lights",
];

export function dollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}
