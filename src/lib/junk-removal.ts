/**
 * JS Junk Removal: the booking funnel's rules (Jordan, Dec 1).
 *
 * Someone says what they want gone and adds photos; the photos are read for
 * how much of a load it is and anything that costs extra to dump; this file
 * turns that reading into a price and writes every message they get. No
 * database or network in here, so each rule is tested.
 *
 * The flow is in lib/data/junk-autopilot.ts, the page in app/junk.
 */

import { cleanWords } from "@/lib/lead-quote";

export const BRAND = "JS Junk Removal";
export const BRAND_PHONE = "(443) 819-1521";

/* --------------------------------------------------------------- prices */

/**
 * How much of a load it is. A full load is about 15 cubic yards: our dump
 * trailer heaped, or the back of a box truck. Prices waiting on Jordan's OK.
 */
export const LOADS = [
  { key: "item", label: "Single item", plain: "a single item or two (our minimum)", cubicYards: 1, priceCents: 12_500, crewHours: 0.5 },
  { key: "eighth", label: "1/8 load", plain: "about an eighth of a load (half a pickup truck bed)", cubicYards: 2, priceCents: 17_500, crewHours: 0.75 },
  { key: "quarter", label: "1/4 load", plain: "about a quarter of a load (a full pickup truck bed)", cubicYards: 4, priceCents: 27_500, crewHours: 1 },
  { key: "half", label: "1/2 load", plain: "about half a load (two pickup truck beds)", cubicYards: 7.5, priceCents: 42_500, crewHours: 1.5 },
  { key: "three_quarter", label: "3/4 load", plain: "about three quarters of a load", cubicYards: 11, priceCents: 57_500, crewHours: 2 },
  { key: "full", label: "Full load", plain: "a full load (about 15 cubic yards)", cubicYards: 15, priceCents: 72_500, crewHours: 2.5 },
] as const;

export type LoadKey = (typeof LOADS)[number]["key"];

/** Each full load past the first. */
export const EXTRA_LOAD_CENTS = 65_000;
export const EXTRA_LOAD_CREW_HOURS = 2;

/** Things the dump or recycler charges extra for, each. */
export const SURCHARGES = {
  mattresses: { label: "Mattress or box spring", cents: 4_000 },
  tires: { label: "Tire", cents: 1_500 },
  freonAppliances: { label: "Fridge, freezer, AC or dehumidifier (Freon)", cents: 5_000 },
  tvs: { label: "TV or computer monitor", cents: 2_500 },
} as const;

export type SurchargeKey = keyof typeof SURCHARGES;

/** Harford Waste Disposal Center, per ton (harfordcountymd.gov HWDC fees). */
export const DUMP_PER_TON_CENTS = 11_700;
/** Mixed household junk, loose: roughly 150 lb a cubic yard. */
export const POUNDS_PER_CUBIC_YARD = 150;
/** The crew rate every job is budgeted at (2 techs x $95). */
export const CREW_HOUR_CENTS = 19_000;

/* -------------------------------------------------------- the AI reading */

/** What the photos and their words say, read by the model. */
export interface JunkReading {
  load: LoadKey;
  extraFullLoads: number;
  /** Short, plain list: "sectional couch", "2 mattresses", "about 10 boxes". */
  items: string[];
  mattresses: number;
  tires: number;
  freonAppliances: number;
  tvs: number;
  /** Concrete, dirt, brick, rock, roofing shingles: priced by weight, by hand. */
  heavy: boolean;
  /** Paint, chemicals, fuel, propane, asbestos: we don't take it. */
  hazardous: boolean;
  /** The photos don't show the junk (or there's nothing to see). */
  unclear: boolean;
  /** Upstairs, basement, or a long carry: noted for the crew. */
  access: string | null;
}

export function junkSystemPrompt(): string {
  return [
    "You estimate junk removal jobs from a customer's photos and description, for a small hauling company in Harford County, Maryland.",
    "A full load is about 15 cubic yards (a heaped dump trailer or the back of a box truck). A pickup truck bed is about 4 cubic yards.",
    "Pick the smallest load size that would hold everything they want removed, judged from the photos and their words together. When in doubt between two sizes, pick the larger one.",
    'Load sizes: "item" (1 or 2 single items, up to 1 cubic yard), "eighth" (2 cu yd), "quarter" (4 cu yd), "half" (7.5 cu yd), "three_quarter" (11 cu yd), "full" (15 cu yd). If it is more than one full load, use "full" and count the extra full loads.',
    "Count mattresses and box springs, tires, Freon appliances (fridges, freezers, window or portable AC units, dehumidifiers), and TVs or computer monitors.",
    "heavy = true if a meaningful part of it is concrete, dirt, rock, brick, roofing shingles, or similar dense material. hazardous = true if there is paint, chemicals, fuel, propane tanks, or possible asbestos.",
    "unclear = true if the photos don't show what they want removed well enough to size it.",
    "items: a short plain-English list of what you see that they want removed, at most 8 entries, no brand names.",
    "access: a few words if it is upstairs, in a basement, or a long carry; otherwise null.",
    'Answer with JSON only: {"load": ..., "extra_full_loads": 0, "items": [...], "mattresses": 0, "tires": 0, "freon_appliances": 0, "tvs": 0, "heavy": false, "hazardous": false, "unclear": false, "access": null}',
  ].join("\n");
}

export function junkBrief(what: string, photoCount: number): string {
  return `The customer's words: "${what.slice(0, 1500)}"\n\nThey sent ${photoCount} photo${photoCount === 1 ? "" : "s"} (above). Size the job.`;
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(50, Math.round(v)) : 0);

/** The model's answer, checked. Null when it isn't usable. */
export function readJunkReading(raw: string): JunkReading | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const load = LOADS.find((l) => l.key === j.load)?.key;
  if (!load) return null;
  const items = Array.isArray(j.items) ? j.items.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim().slice(0, 80)).slice(0, 8) : [];
  return {
    load,
    extraFullLoads: load === "full" ? Math.min(5, count(j.extra_full_loads)) : 0,
    items,
    mattresses: count(j.mattresses),
    tires: count(j.tires),
    freonAppliances: count(j.freon_appliances),
    tvs: count(j.tvs),
    heavy: j.heavy === true,
    hazardous: j.hazardous === true,
    unclear: j.unclear === true,
    access: typeof j.access === "string" && j.access.trim() ? j.access.trim().slice(0, 80) : null,
  };
}

/* ---------------------------------------------------------------- price */

export interface JunkPrice {
  totalCents: number;
  loadCents: number;
  loadLabel: string;
  loadPlain: string;
  extras: { key: SurchargeKey; label: string; count: number; cents: number }[];
  /** What it costs us at the crew rate plus the dump, for the team's alert. */
  costCents: number;
  dumpCents: number;
  crewHours: number;
  /** The proposal's scope of work: the work only. */
  scopeText: string;
  basis: string;
}

/** Why it can't be priced by itself, or null when it can. */
export function needsHandPrice(reading: JunkReading | null): string | null {
  if (!reading) return "The photos couldn't be read.";
  if (reading.hazardous) return "Looks like paint, chemicals, fuel or propane in it.";
  if (reading.heavy) return "Heavy material (concrete, dirt, brick or shingles) is priced by weight.";
  if (reading.unclear) return "The photos don't show the junk well enough to size it.";
  return null;
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

export function priceJunk(reading: JunkReading): JunkPrice {
  const load = LOADS.find((l) => l.key === reading.load) ?? LOADS[0];
  const extraLoads = reading.load === "full" ? reading.extraFullLoads : 0;
  const loadCents = load.priceCents + extraLoads * EXTRA_LOAD_CENTS;
  const extras = (Object.keys(SURCHARGES) as SurchargeKey[])
    .map((key) => ({ key, label: SURCHARGES[key].label, count: reading[key], cents: reading[key] * SURCHARGES[key].cents }))
    .filter((e) => e.count > 0);
  const totalCents = loadCents + extras.reduce((s, e) => s + e.cents, 0);

  const yards = load.cubicYards + extraLoads * 15;
  const dumpCents = Math.round(((yards * POUNDS_PER_CUBIC_YARD) / 2000) * DUMP_PER_TON_CENTS);
  const crewHours = load.crewHours + extraLoads * EXTRA_LOAD_CREW_HOURS;
  const costCents = Math.round(crewHours * CREW_HOUR_CENTS) + dumpCents;

  const loadLabel = extraLoads ? `${extraLoads + 1} full loads` : load.label;
  const loadPlain = extraLoads ? `${extraLoads + 1} full loads` : load.plain;
  const lines = [
    reading.items.length ? `Remove and haul away: ${reading.items.join(", ")}.` : "Remove and haul away everything shown in your photos.",
    `Size: ${loadPlain}.`,
    ...extras.map((e) => `${e.label}${e.count > 1 ? ` x${e.count}` : ""}: ${money(e.cents)} disposal fee included.`),
    "Includes loading, hauling, dump and recycling fees, and a sweep-up of the area when we're done.",
    "Priced from your photos. If there's noticeably more on the day, we'll show you the difference before we load it.",
  ];
  const basis = `${loadLabel} ${money(loadCents)}${extras.map((e) => ` + ${e.count} ${e.key} ${money(e.cents)}`).join("")}`;
  return { totalCents, loadCents, loadLabel, loadPlain, extras, costCents, dumpCents, crewHours, scopeText: lines.join("\n"), basis };
}

/* ------------------------------------------------------------- messages */

export interface JunkMessageInput {
  firstName: string | null;
  /** First message to somebody new: say who we are. */
  isNew: boolean;
}

export interface JunkOutgoing {
  text: string;
  emailSubject: string;
  emailBody: string;
}

const SIGN_OFF = `Thanks,\nJace Burgess\n${BRAND}\n${BRAND_PHONE}`;

function hello(m: JunkMessageInput): string {
  const hi = m.firstName ? `Hi ${m.firstName}` : "Hi there";
  return m.isNew ? `${hi}, this is Jace with ${BRAND}.` : `${hi}!`;
}

function asEmail(text: string, subject: string): JunkOutgoing {
  const body = cleanWords(text.replace(/\btext me\b/gi, "reply with").replace(/\btext\b/gi, "send"));
  return { text: cleanWords(text), emailSubject: subject, emailBody: `${body}\n\n${SIGN_OFF}` };
}

/** The proposal: the link on its own line, no price in the message. */
export function junkProposalMessage(input: JunkMessageInput & { link: string }): JunkOutgoing {
  const text = [
    hello(input),
    "Thanks for sending the photos. Your junk removal price is ready here:",
    input.link,
    "Just accept on that page and we'll get you on the schedule. If anything's missing from the photos, reply here and I'll add it.",
  ].join("\n\n");
  return asEmail(text, "Your junk removal price");
}

/** Something we price by hand (heavy, hazardous, unclear photos, or the AI was down). */
export function junkHoldingMessage(input: JunkMessageInput): JunkOutgoing {
  const text = [hello(input), "Thanks for sending the photos. I'm putting your junk removal price together now and I'll send it over shortly."].join("\n\n");
  return asEmail(text, "Your junk removal price");
}

/** Outside Harford County: a polite no. */
export function junkDeclineAreaMessage(input: JunkMessageInput & { town: string | null }): JunkOutgoing {
  const where = input.town ? `${input.town} is just outside our area` : "your address is just outside our area";
  const text = [hello(input), `Thanks for reaching out about junk removal. We only work in Harford County, so ${where}. Sorry we can't help this time!`].join("\n\n");
  return asEmail(text, "Thanks for reaching out");
}
