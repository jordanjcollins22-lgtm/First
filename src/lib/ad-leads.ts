/**
 * Facebook / Instagram lead form answers, closed on autopilot (Jordan,
 * Nov 30). The rules, with no database or network in them, so each one is
 * tested: reading Meta's answers, what they want, the price, the 50% floor,
 * and every message the lead gets.
 *
 * The whole flow is in lib/data/ad-lead-autopilot.ts.
 */

import { cleanWords } from "@/lib/lead-quote";

/* ------------------------------------------------------------- reading */

/** One lead, whatever brought it in (Meta's own answer, a HighLevel contact, a test). */
export interface AdLeadInput {
  source: "meta" | "ghl" | "test";
  externalId: string;
  formId?: string | null;
  formName?: string | null;
  adName?: string | null;
  campaignName?: string | null;
  submittedAt?: string | null;
  name: string | null;
  firstName: string | null;
  phone: string | null;
  email: string | null;
  /** Street, town, zip as given. Null when they left it off. */
  address: string | null;
  /** Every answer on the form, by question. */
  answers: Record<string, string>;
  ghlContactId?: string | null;
  isTest?: boolean;
}

type FieldData = { name?: string; values?: unknown[] }[];

const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Meta's question keys, read as words: "what_would_you_like_lit?" -> "what would you like lit". */
export function questionLabel(key: string): string {
  return key.replace(/[_?]+/g, " ").replace(/\s+/g, " ").trim();
}

/** A phone number as HighLevel and the texts want it: +1 and ten digits. */
export function e164(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

function titleWord(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word;
}

/** "DEBBIE stuverud white" -> "Debbie". Names on forms come in every case. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = clean(name).split(" ")[0];
  return first ? titleWord(first) : null;
}

/** Meta's lead (GET /{lead-id}?fields=field_data,...) as one of ours. */
export function leadFromMeta(raw: {
  id: string;
  created_time?: string;
  form_id?: string;
  ad_name?: string;
  campaign_name?: string;
  field_data?: FieldData;
  is_organic?: boolean;
}, formName?: string | null): AdLeadInput {
  const answers: Record<string, string> = {};
  for (const f of raw.field_data ?? []) {
    if (!f?.name) continue;
    const value = (f.values ?? []).map(clean).filter(Boolean).join(", ");
    if (value) answers[f.name] = value;
  }
  const pick = (...patterns: RegExp[]) => {
    for (const re of patterns) for (const [k, v] of Object.entries(answers)) if (re.test(k)) return v;
    return null;
  };
  const first = pick(/^first_name$/i);
  const last = pick(/^last_name$/i);
  const name = pick(/^full_name$/i, /^name$/i) ?? ([first, last].filter(Boolean).join(" ") || null);
  const street = pick(/street_address/i, /^address$/i, /address/i);
  const city = pick(/^city$/i);
  const state = pick(/^state$/i, /province/i);
  const zip = pick(/zip/i, /post_code/i, /postal/i);
  const address = street ? [street, city, state ?? (zip ? "MD" : null), zip].filter(Boolean).join(", ") : zip ? null : null;
  return {
    source: "meta",
    externalId: raw.id,
    formId: raw.form_id ?? null,
    formName: formName ?? null,
    adName: raw.ad_name ?? null,
    campaignName: raw.campaign_name ?? null,
    submittedAt: raw.created_time ?? null,
    name: name ? clean(name) : null,
    firstName: firstNameOf(first ?? name),
    phone: e164(pick(/phone/i)),
    email: pick(/e-?mail/i)?.toLowerCase() ?? null,
    address,
    answers: zip && !street ? { ...answers, _zip_only: zip } : answers,
  };
}

/** The keys that are who and where, not what they want. */
const CONTACT_KEYS = /^(full_name|first_name|last_name|name|phone|phone_number|email|street_address|address|city|state|province|zip|zip_code|post_code|postal_code|_zip_only)$/i;

/** Only the answers about the work, as "question: answer" lines. */
export function workAnswers(answers: Record<string, string>): string[] {
  return Object.entries(answers)
    .filter(([k]) => !CONTACT_KEYS.test(k))
    .map(([k, v]) => `${questionLabel(k)}: ${v}`);
}

/* -------------------------------------------------------- what they want */

export type LightArea = "roofline" | "sides" | "back" | "door" | "bushes" | "trees" | "walkway";
export const LIGHT_AREAS: LightArea[] = ["roofline", "sides", "back", "door", "bushes", "trees", "walkway"];
export type CleanupWork = "leaves" | "branches" | "debris" | "storm" | "other";

export interface Wants {
  kind: "lights" | "cleanup" | "landscape" | "tree" | "other";
  lights: LightArea[];
  cleanup: CleanupWork[];
  /** They ticked "other" or wrote something we don't price by ourselves. */
  other: boolean;
  /** Their own words, for the message: "Christmas lights on your roofline". */
  phrase: string;
  /** Bulb color when they asked for one ("blue"); warm white otherwise. */
  color?: string | null;
}

const LIGHT_WORDS: [LightArea, RegExp][] = [
  ["roofline", /roof|gutter|eave|house outline|whole house/i],
  ["sides", /\bsides? of (the|my) house\b/i],
  ["back", /\bback of (the|my) house\b|\brear of (the|my) house\b/i],
  ["door", /door|porch|entry|front step|railing|column/i],
  ["bushes", /bush|shrub|hedge/i],
  ["trees", /tree/i],
  ["walkway", /walk|driveway|path|stake/i],
];

const CLEANUP_WORDS: [CleanupWork, RegExp][] = [
  ["leaves", /lea(f|ves)/i],
  ["branches", /branch|limb|stick|fallen tree|downed tree/i],
  ["debris", /debris|pile|brush/i],
  ["storm", /storm|wind/i],
];

function list(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

const LIGHT_PHRASE: Record<LightArea, string> = {
  roofline: "your roofline",
  sides: "the sides of your house",
  back: "the back of your house",
  door: "your front door and porch",
  bushes: "your bushes",
  trees: "your trees",
  walkway: "your walkway",
};

/** What they asked for, from the form's name and their answers. */
export function readWants(input: Pick<AdLeadInput, "answers" | "formName" | "adName" | "campaignName">): Wants {
  const work = workAnswers(input.answers).join(" | ");
  const context = [input.formName, input.adName, input.campaignName].filter(Boolean).join(" | ");
  const all = `${context} | ${work}`;
  const isLights = /light|christmas|holiday|c9/i.test(all);
  const isCleanup = /lea(f|ves)|storm|cleanup|clean up|clean-up|branch|limb|debris/i.test(all);
  // The spring landscape pre-book (Dec 21): a free design of their yard.
  const isLandscape = /landscap|yard design|free design|design visit|planting|flower bed|\bbeds?\b|walkway|edging|full yard|yard redo|sod\b|hardscape|patio/i.test(all);

  const answersOnly = Object.entries(input.answers)
    .filter(([k]) => !CONTACT_KEYS.test(k))
    .map(([, v]) => v)
    .join(" | ");
  const other = /\bother\b/i.test(answersOnly);

  // The after-Christmas tree haul-away ad (Dec 25): checked first, since "tree" and
  // "Christmas" would otherwise read as a lights lead.
  if (/tree haul|haul[- ]?away|tree pick ?up|tree removal/i.test(context)) {
    return { kind: "tree", lights: [], cleanup: [], other: false, phrase: "taking your tree away" };
  }
  // A landscape form wins even when they ticked landscape lighting as an add-on.
  if (isLandscape && /landscap|yard|design/i.test(context) && !/christmas|holiday/i.test(context)) {
    return { kind: "landscape", lights: [], cleanup: [], other, phrase: "a new look for your yard" };
  }
  if (isLights && (!isCleanup || /light/i.test(context))) {
    const lights = LIGHT_WORDS.filter(([, re]) => re.test(answersOnly)).map(([a]) => a);
    // A lights form with nothing ticked we know: the roofline is what nearly everyone means.
    const picked: LightArea[] = lights.length ? lights : ["roofline"];
    return { kind: "lights", lights: picked, cleanup: [], other, phrase: `Christmas lights on ${list(picked.map((a) => LIGHT_PHRASE[a]))}` };
  }
  if (isLandscape && !/lea(f|ves)|storm|cleanup|clean up/i.test(context)) {
    return { kind: "landscape", lights: [], cleanup: [], other, phrase: "a new look for your yard" };
  }
  if (isCleanup) {
    const cleanup = CLEANUP_WORDS.filter(([, re]) => re.test(answersOnly)).map(([a]) => a);
    const picked: CleanupWork[] = cleanup.length ? cleanup : ["leaves"];
    const words: string[] = [];
    if (picked.includes("leaves")) words.push("the leaves");
    if (picked.includes("branches")) words.push("the fallen branches");
    if (picked.includes("debris") || picked.includes("storm")) words.push(picked.includes("storm") ? "the storm cleanup" : "the debris");
    return { kind: "cleanup", lights: [], cleanup: picked, other, phrase: list(words.length ? words : ["the cleanup"]) };
  }
  return { kind: "other", lights: [], cleanup: [], other: true, phrase: "the work around your home" };
}

/* --------------------------------------------------------------- pricing */

/** Approved Nov 28: $7 a foot all in (C9 warm white LED, install, timer, takedown, theirs to keep), $450 minimum. */
export const LIGHTS_PER_FOOT_CENTS = 700;
export const LIGHTS_MINIMUM_CENTS = 45_000;
/** Cleanups: two techs at $95 an hour each. */
export const CREW_HOUR_CENTS = 19_000;
/** Jordan, Nov 30: never under 50% gross margin (price less materials and the techs' 38% of labor). */
export const MIN_GROSS_MARGIN = 0.5;
const TECH_SHARE = 0.38;

/** What we pay for materials (Nov 30 price check, /mnt/project-files/ad-leads/proposal-pnl-2026-11-30.md). */
export const MATERIALS = {
  /** C9 warm white LED bulbs + 12 in socket wire + clips, 10% extra for cuts and corners. */
  c9PerFootCents: 170,
  /** Warm white LED net, 4 x 6 ft, for bushes. */
  bushNetCents: 3500,
  /** Timer and outdoor cord, once a house. */
  timerCents: 3000,
  /** Dump fee for a cleanup. */
  dumpCents: 3500,
};

/** Feet of lights each area takes when nothing measures it. */
export const DEFAULT_FEET = { door: 30, walkway: 40, tree: 75, roofline: 70 };
const BUSH_NETS = 3;

export interface HouseSize {
  /** Width of the house along the street, in feet. Null when the county has no outline (a new build). */
  frontFeet: number | null;
  /** Two or more floors: a taller front with peaks takes more lights. */
  twoStory: boolean;
  /** The lot, in acres. */
  acres: number | null;
  /** Depth of the house from front to back, in feet, for the side rooflines. */
  depthFeet?: number | null;
}

export interface PricedArea {
  key: string;
  label: string;
  /** Short and visible on the map: "Zone 1: Christmas lights on the front roofline". */
  zoneName: string;
  scopeText: string;
  feet: number | null;
  priceCents: number;
  materialsCents: number;
}

export interface LeadPrice {
  areas: PricedArea[];
  /** Offered beside, to tick on the proposal: the roofline when they only asked for the door. */
  addon: PricedArea | null;
  totalCents: number;
  materialsCents: number;
  basis: string;
  /** 0.5 = 50%. */
  grossMargin: number;
  /** The 50% floor moved the price up from the rate. */
  raisedForMargin: boolean;
  /** No outline of the house: the roofline is our estimate, so we ask them for a photo. */
  needsPhoto: boolean;
}

const roundTo5 = (cents: number) => Math.round(cents / 500) * 500;

export function grossMargin(priceCents: number, materialsCents: number): number {
  if (priceCents <= 0) return 0;
  const labor = Math.max(0, priceCents - materialsCents);
  return (priceCents - materialsCents - labor * TECH_SHARE) / priceCents;
}

/** The least price that keeps the 50% floor with these materials. */
export function marginFloorCents(materialsCents: number, floor = MIN_GROSS_MARGIN): number {
  // p - m - 0.38(p - m) >= floor * p  =>  p >= 0.62 m / (0.62 - floor)
  const keep = 1 - TECH_SHARE;
  return Math.ceil((keep * materialsCents) / (keep - floor));
}

/** Feet of roofline across the front: the house's width, more for a second floor's peaks. */
export function rooflineFeet(house: HouseSize): number {
  if (!house.frontFeet) return DEFAULT_FEET.roofline;
  return Math.max(30, Math.round(house.frontFeet * (house.twoStory ? 1.6 : 1.3)));
}

/** "Warm white" or the color they asked for ("Blue"). */
export function bulbWords(color?: string | null): string {
  const c = (color ?? "").trim().toLowerCase();
  if (!c || /warm\s*white/.test(c)) return "Warm white";
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Feet of lights down both sides of the house: twice its depth, more for a second floor's gables. */
export function sidesFeet(house: HouseSize): number {
  const depth = house.depthFeet ?? 35;
  return Math.max(40, Math.round(depth * 2 * (house.twoStory ? 1.3 : 1.05)));
}

const SCOPE_END = "We hang them with clips so nothing is nailed or damaged and set them on a timer so they come on by themselves each evening. In January we come back and take everything down. The lights are yours to keep.";

function lightArea(area: LightArea, house: HouseSize, street: string, color?: string | null): Omit<PricedArea, "zoneName" | "priceCents"> & { rateCents: number } {
  const at = street ? ` at ${street}` : "";
  const bulbs = bulbWords(color);
  switch (area) {
    case "sides": {
      const feet = sidesFeet(house);
      return { key: "sides", label: "the sides of the house", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights along the rooflines on both sides of the house${at}. ${SCOPE_END}` };
    }
    case "back": {
      const feet = rooflineFeet(house);
      return { key: "back", label: "the back roofline", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights along the back roofline and gutters${at}. ${SCOPE_END}` };
    }
    case "roofline": {
      const feet = rooflineFeet(house);
      return { key: "roofline", label: "the front roofline", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights along the front roofline and gutters${at}. ${SCOPE_END}` };
    }
    case "door": {
      const feet = DEFAULT_FEET.door;
      return { key: "door", label: "the front door and porch", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights around the front door and porch${at}. ${SCOPE_END}` };
    }
    case "bushes":
      return { key: "bushes", label: "the bushes out front", feet: null, rateCents: BUSH_NETS * 15 * LIGHTS_PER_FOOT_CENTS, materialsCents: BUSH_NETS * MATERIALS.bushNetCents, scopeText: `${bulbs} Christmas lights on the bushes out front${at}. ${SCOPE_END}` };
    case "trees": {
      const feet = DEFAULT_FEET.tree;
      return { key: "trees", label: "the front tree", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights wrapped on the front tree${at}. ${SCOPE_END}` };
    }
    case "walkway": {
      const feet = DEFAULT_FEET.walkway;
      return { key: "walkway", label: "the front walkway", feet, rateCents: feet * LIGHTS_PER_FOOT_CENTS, materialsCents: feet * MATERIALS.c9PerFootCents, scopeText: `${bulbs} Christmas lights lining the front walkway${at}. ${SCOPE_END}` };
    }
  }
}

/** Crew-hours for a leaf or storm cleanup by lot size: about 1.5 to set up and haul, plus 4.5 an acre; 2 at least. */
export function cleanupHours(acres: number | null, work: CleanupWork[]): number {
  const base = acres == null ? 3 : 1.5 + 4.5 * Math.min(acres, 2);
  const extra = work.includes("branches") || work.includes("storm") ? 0.5 : 0;
  return Math.max(2, Math.round((base + extra) * 2) / 2);
}

/**
 * The price for what they asked, from the county's measurements. Lights at
 * $7 a foot with the $450 minimum, cleanups at $190 a crew-hour, and never
 * under the 50% gross margin floor.
 */
export function priceLead(wants: Wants, house: HouseSize, street: string, enforceMargin = true): LeadPrice | null {
  if (wants.kind === "lights") {
    const built = wants.lights.map((a) => lightArea(a, house, street, wants.color));
    const materials = built.reduce((s, a) => s + a.materialsCents, 0) + MATERIALS.timerCents;
    const rate = Math.max(LIGHTS_MINIMUM_CENTS, built.reduce((s, a) => s + a.rateCents, 0));
    const floor = enforceMargin ? marginFloorCents(materials) : 0;
    const total = roundTo5(Math.max(rate, floor));
    // Shared out by each area's own rate, so the areas add up to the total.
    const rateSum = built.reduce((s, a) => s + a.rateCents, 0) || 1;
    let left = total;
    const areas: PricedArea[] = built.map((a, i) => {
      const share = i === built.length - 1 ? left : roundTo5((total * a.rateCents) / rateSum);
      left -= share;
      return { key: a.key, label: a.label, feet: a.feet, materialsCents: a.materialsCents, scopeText: a.scopeText, priceCents: share, zoneName: `Zone ${i + 1}: Christmas lights on ${a.label}` };
    });
    // Asked for the door or bushes but not the roofline: offer the roofline beside it.
    let addon: PricedArea | null = null;
    if (!wants.lights.includes("roofline")) {
      const r = lightArea("roofline", house, street, wants.color);
      const addMaterials = r.materialsCents;
      const addFloor = enforceMargin ? marginFloorCents(addMaterials) : 0;
      addon = { key: "roofline", label: r.label, feet: r.feet, materialsCents: addMaterials, scopeText: r.scopeText, priceCents: roundTo5(Math.max(r.rateCents, addFloor)), zoneName: "Roofline / gutters" };
    }
    const feet = built.map((a) => (a.feet ? `${a.label} about ${a.feet} ft` : a.label)).join(", ");
    return {
      areas,
      addon,
      totalCents: total,
      materialsCents: materials,
      basis: `Lights: ${feet} at $7/ft, $450 minimum${total > rate ? `, raised to $${(total / 100).toFixed(0)} for the 50% margin floor` : ""}.`,
      grossMargin: grossMargin(total, materials),
      raisedForMargin: total > roundTo5(rate),
      needsPhoto: house.frontFeet == null && wants.lights.includes("roofline"),
    };
  }
  if (wants.kind === "cleanup") {
    const hours = cleanupHours(house.acres, wants.cleanup);
    const materials = MATERIALS.dumpCents;
    const rate = hours * CREW_HOUR_CENTS;
    const total = roundTo5(Math.max(rate, enforceMargin ? marginFloorCents(materials) : 0));
    const at = street ? ` at ${street}` : "";
    const work: string[] = [];
    if (wants.cleanup.includes("leaves")) work.push("blow and rake the leaves from the lawn and beds");
    if (wants.cleanup.includes("branches") || wants.cleanup.includes("storm")) work.push("pick up the fallen branches and storm debris");
    if (wants.cleanup.includes("debris") && !wants.cleanup.includes("storm")) work.push("clear the debris piles");
    if (work.length === 0) work.push("clean up the yard");
    const scope = `Fall and storm cleanup${at}: we ${list(work)}, and haul it all away.`;
    return {
      areas: [{ key: "cleanup", label: "the yard", feet: null, materialsCents: materials, scopeText: scope, priceCents: total, zoneName: "Zone 1: Leaf and storm cleanup, the whole yard" }],
      addon: null,
      totalCents: total,
      materialsCents: materials,
      basis: `Cleanup: ${house.acres != null ? `${house.acres.toFixed(2)} acre lot, ` : ""}about ${hours} crew-hours at $190.`,
      grossMargin: grossMargin(total, materials),
      raisedForMargin: total > roundTo5(rate),
      needsPhoto: false,
    };
  }
  return null;
}

/* ------------------------------------------------------------- the deal */

export interface Deal {
  /** "Cyber Monday", or null for the plain "held until" deadline. */
  name: string | null;
  endsAt: Date;
}

/**
 * The deadline on the proposal and in the message. AD_LEAD_DEAL_NAME and
 * AD_LEAD_DEAL_ENDS (an ISO time) set a named deal; otherwise Cyber Monday
 * through midnight Nov 30 Eastern, and after that the price is held three
 * days, to the end of that day.
 */
export function currentDeal(now: Date, env: { name?: string | null; endsAt?: string | null } = {}): Deal {
  if (env.name && env.endsAt) {
    const ends = new Date(env.endsAt);
    if (Number.isFinite(ends.getTime()) && ends > now) return { name: env.name, endsAt: ends };
  }
  const cyberMondayEnds = new Date("2026-12-01T04:59:00Z");
  if (now < cyberMondayEnds && now > new Date("2026-11-27T05:00:00Z")) return { name: "Cyber Monday", endsAt: cyberMondayEnds };
  // Three days on, at 11:59 PM Eastern.
  const eastern = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const offsetMs = now.getTime() - eastern.getTime();
  const end = new Date(eastern);
  end.setDate(end.getDate() + 3);
  end.setHours(23, 59, 0, 0);
  return { name: null, endsAt: new Date(end.getTime() + offsetMs) };
}

function dayName(at: Date, now: Date): string {
  const opts = { timeZone: "America/New_York" } as const;
  const same = at.toLocaleDateString("en-US", opts) === now.toLocaleDateString("en-US", opts);
  if (same) return "midnight tonight";
  return `${at.toLocaleDateString("en-US", { ...opts, weekday: "long" })} night`;
}

/* -------------------------------------------------------------- messages */

/** A seasonal hello for the time of year. */
export function seasonalGreeting(now: Date): string {
  const eastern = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const m = eastern.getMonth() + 1;
  const d = eastern.getDate();
  if ((m === 11 && d >= 26) || (m === 12 && d <= 2)) return "I hope you had a great Thanksgiving weekend!";
  if (m === 12 && d <= 26) return "I hope you're having a great holiday season!";
  if (m === 12 || (m === 1 && d <= 3)) return "Happy New Year!";
  return "I hope you're having a great week!";
}

export interface MessageInput {
  firstName: string | null;
  /** First message to somebody new: "this is Jace with J's Landscaping". Not for clients who know us. */
  isNew: boolean;
  now: Date;
}

function hello(m: MessageInput): string {
  const hi = m.firstName ? `Hi ${m.firstName}` : "Hi there";
  return m.isNew ? `${hi}, this is Jace with J's Landscaping. ${seasonalGreeting(m.now)}` : `${hi}! ${seasonalGreeting(m.now)}`;
}

export interface Outgoing {
  text: string;
  emailSubject: string;
  emailBody: string;
}

const SIGN_OFF = "Thanks,\nJace Burgess\nJ's Landscaping";

function asEmail(text: string, subject: string): Outgoing {
  const body = cleanWords(text.replace(/\btext me\b/gi, "reply with").replace(/\btext\b/gi, "send"));
  return { text: cleanWords(text), emailSubject: subject, emailBody: `${body}\n\n${SIGN_OFF}` };
}

/**
 * The first message: the proposal link written out on its own line, no
 * price, short paragraphs (Jordan, Nov 29/30).
 */
export function proposalMessage(input: MessageInput & { wants: Wants; link: string; price: LeadPrice; deal: Deal }): Outgoing {
  const { wants, price, deal } = input;
  const paragraphs = [hello(input), `Thanks for asking about ${wants.phrase}. I put together your proposal here:`, input.link];
  const held = deal.name ? `Your ${deal.name} price is held until ${dayName(deal.endsAt, input.now)}.` : `Your price is held until ${dayName(deal.endsAt, input.now)}.`;
  if (wants.kind === "lights") {
    paragraphs.push(
      price.needsPhoto
        ? "Your home is new enough that it isn't on the satellite map yet, so could you text me a quick photo of the front of the house? I'll make sure everything lines up and send it back to you all lit up."
        : "If you text me a photo of the front of your house, I'll send it back to you all lit up so you can see exactly how it will look."
    );
    if (price.addon) paragraphs.push("If you'd like the roofline done too, you can tick it on the same page before you accept.");
    paragraphs.push(
      `We supply the lights, hang them, put them on a timer and take them down in January, and the lights are yours to keep. We order your lights as soon as you book and give you the next open install day. ${held} Just accept on that page to book it.`
    );
    return asEmail(paragraphs.join("\n\n"), "Your Christmas lights proposal");
  }
  const otherLine = wants.other ? ` You also marked "other" on the form, so let me know what else you want cleared and I'll add it.` : "";
  paragraphs.push(`It covers ${wants.phrase} together for one price. All you have to do is accept, and once payment comes in we book your day. ${held}${otherLine}`);
  return asEmail(paragraphs.join("\n\n"), "Your cleanup proposal");
}

/**
 * Lights, with a picture of their own house lit up (Street View or their
 * photo): the picture goes with the text, the price lives on the page
 * (Jordan, Dec 7: photo there -> picture + price right away).
 */
export function litUpMessage(input: MessageInput & { wants: Wants; link: string; deal: Deal; fromTheirPhoto: boolean }): Outgoing {
  const held = input.deal.name ? `Your ${input.deal.name} price is held until ${dayName(input.deal.endsAt, input.now)}.` : `Your price is held until ${dayName(input.deal.endsAt, input.now)}.`;
  const opener = input.fromTheirPhoto
    ? "Thanks for the photo! Here's your house with the lights on. Your price and the picture are on this page:"
    : `Thanks for asking about ${input.wants.phrase}. Here's your house with the lights on. Your price and the picture are on this page:`;
  const paragraphs = [
    input.fromTheirPhoto ? `Hi ${input.firstName ?? "there"}!` : hello(input),
    opener,
    input.link,
    `We supply the lights, hang them, put them on a timer and take them down in January, and the lights are yours to keep. ${held} Just accept on that page to book your install day.`,
  ];
  return asEmail(paragraphs.join("\n\n"), "Your house with the lights on");
}

/** Lights, no photo of the house anywhere online: ask for one first (Jordan, Dec 7). */
export function askPhotoMessage(input: MessageInput & { wants: Wants; street: string }): Outgoing {
  const text = [
    hello(input),
    `Thanks for asking about ${input.wants.phrase} for ${input.street}! Google doesn't have a street photo of your house, so we can't pull a picture of it online. Could you text us a photo of the front of your house? We'll send it back to you all lit up, with your price, the same day.`,
  ].join("\n\n");
  return asEmail(text, "A photo of your house for your Christmas lights");
}

/**
 * Landscape (spring pre-book, free design): their yard photos come first.
 * The design picture and Good / Better / Best prices follow from them.
 */
export function askYardPhotoMessage(input: MessageInput & { wants: Wants }): Outgoing {
  const text = [
    hello(input),
    "Thanks for asking about a free design for your yard! Text me 2 or 3 photos of the area you want redone (front, back, side, whatever you have in mind). We'll send you back a picture of your yard redone, with Good, Better and Best options and prices.",
    "Anything you already know you want, like new beds, plants, a walkway or lighting, just tell me in the same text.",
  ].join("\n\n");
  return asEmail(text, "Your free yard design");
}

/** Their photo came back as a first design: the picture now, the prices right behind it. */
export function yardDesignMessage(input: { firstName: string | null }): Outgoing {
  const text = [
    `Hi ${input.firstName ?? "there"}! Thanks for the photos. Here's a first look at your yard redone.`,
    "We're putting your Good, Better and Best prices together now and will send them over today. If you want anything changed in the picture (more color, a walkway, lighting, less lawn), just reply and tell me.",
  ].join("\n\n");
  return asEmail(text, "A first look at your new yard");
}

/** Photos in but no picture made: still answered at once, a person makes it. */
export function yardPhotosThanksMessage(input: { firstName: string | null }): Outgoing {
  const text = `Hi ${input.firstName ?? "there"}! Got your photos, thank you. We're drawing up your yard design with Good, Better and Best prices and will send it over today.`;
  return asEmail(text, "Your yard design is on the way");
}

/** No street address on the form: no price before the address (Jordan, Nov 29). */
export function askAddressMessage(input: MessageInput & { wants: Wants }): Outgoing {
  if (input.wants.kind === "landscape") {
    const text = [
      hello(input),
      "Thanks for asking about a free design for your yard! What's the street address of the home? Then just text me 2 or 3 photos of the area you want redone and we'll send back a picture of it redone, with Good, Better and Best prices.",
    ].join("\n\n");
    return asEmail(text, "Your free yard design");
  }
  const text = [
    hello(input),
    `Thanks for asking about ${input.wants.phrase}. I can put your price together from the county's satellite map today. What's the street address of the home?`,
  ].join("\n\n");
  return asEmail(text, input.wants.kind === "lights" ? "Your Christmas lights quote" : "Your cleanup quote");
}

/** Something we can't price by ourselves: say we have it, Jace prices it by hand. */
export function holdingMessage(input: MessageInput & { wants: Wants }): Outgoing {
  if (input.wants.kind === "tree") {
    const text = [
      hello(input),
      "Thanks for asking about taking your tree away. It's $89 a tree ($129 if it's 10 ft or taller), and we carry it out, sweep up the needles and haul it off. I'll text you your pickup day and a pay link shortly.",
    ].join("\n\n");
    return asEmail(text, "Your tree pickup from J's Landscaping");
  }
  const text = [
    hello(input),
    `Thanks for reaching out about ${input.wants.phrase}. I'm putting your proposal together now and I'll send it over shortly. If you have a photo or two of the area, feel free to text them here.`,
  ].join("\n\n");
  return asEmail(text, "Your proposal from J's Landscaping");
}

/** The town from "520 Beards Hill Rd, Aberdeen, Maryland 21001, United States". */
export function townOf(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[1].replace(/\s+\d{5}.*$/, "") || null;
  return null;
}

/** "633 Hickory Overlook Dr, Bel Air, ..." -> "633 Hickory Overlook Dr". */
export function streetOfAddress(address: string | null): string {
  return (address ?? "").split(",")[0]?.trim() ?? "";
}

/* ------------------------------------------------------------- replies */

/** What we say to the common questions (Jordan, Nov 30). The reply drafter answers from these and nothing else. */
export const SAVED_ANSWERS = [
  "Bulbs: we supply brand-new commercial C9 LED bulbs (not mini lights); we don't hang the client's own lights. Warm white unless they want a color, and we can do colors like blue or multicolor.",
  "Burned-out bulbs: we replace any that burn out for free for the first year.",
  "Wind or weather blowing lights down: that's a paid service call to rehang them.",
  "The lights are theirs to keep. If they want us to store them until next year, storage is $75 a year.",
  "Next year: they only pay for hanging (no light cost since they own the lights). We don't have a set rate for next year yet because prices change.",
  "Sales tax: none, it's a service.",
  "Takedown: we come back in January and take everything down. Included.",
  "Timer: included, so they come on by themselves every evening.",
  "Install timing: we order the lights as soon as they book and get them up as soon as we can; Jace confirms the exact day.",
  "Payment: on their proposal page they can pay straight from their bank for free (link: the proposal link + /pay), or drop off a check at 835 Flanagan Way, Aberdeen.",
  "Booking: they accept on the proposal page; once payment comes in we book their day. Never tell them they're \"on the schedule\".",
  "Prices come from Harford County's satellite property data, so they're as accurate as we can get without seeing it in person. If anything's different on site we tell them before we start.",
  "Area: Harford County and nearby (eastern Baltimore County like Perry Hall, Parkville, Towson, Essex and Dundalk, northeast Baltimore City, and Cecil County). Yes, we come to them; a small travel charge can apply outside Harford.",
  "Cleanups: two-person crew, everything hauled away, one price for the whole job.",
];

export const REPLY_INTENTS = ["question", "hesitation", "decline", "accept", "payment", "photo", "stop", "other"] as const;
export type ReplyIntent = (typeof REPLY_INTENTS)[number];

export function replySystemPrompt(): string {
  return [
    "You write text message replies for Jace, the account manager at J's Landscaping in Harford County, Maryland, to a homeowner who filled out a Facebook ad form and got a proposal link from us.",
    "Answer ONLY from these saved answers. Never make up a price, a discount, a date or a promise that is not here:",
    ...SAVED_ANSWERS.map((a) => `- ${a}`),
    "",
    "How to answer:",
    "- Answer EVERY question they asked, each in a short sentence, from the saved answers. Then point them back to the proposal link to accept.",
    "- They want more lit (the sides of the house, the back, the front door, bushes, trees, the walkway) or a different bulb color: you can change their proposal. Put the change in \"change\" and tell them you've updated their proposal with it and the new total is on the same link. Never say the price. Only add what they asked for. Asking how much something costs counts as wanting it priced, so add it.",
    "- Hesitation (thinking about it, maybe later, need to ask my spouse): that works perfectly; say we get booked up as the season goes and their price is held until the deadline given, then the link.",
    "- A decline (no thanks, too expensive, went with someone else) the FIRST time: be gracious and ask one question: was it the price, or what was included? Nothing else.",
    "- They already declined once after we asked, or they say stop / remove me / don't text: intent stop, reply empty.",
    "- They accept or say yes: thank them, tell them to accept on the proposal page if they haven't, and how to pay (bank link or check).",
    "- Payment questions: the free bank payment on the /pay link, or a check at 835 Flanagan Way, Aberdeen.",
    "- They sent a photo or their address: thank them and say we'll update the proposal if anything changes.",
    "- A part you can't answer from the saved answers or a proposal change: answer everything else, then say Jace will get back to them on that one part. If nothing else was answerable, set intent other.",
    "- Always talk TO them (\"you\", \"your\"), never about them.",
    "Style: warm, plain, short. No price in the message. Write links as plain text on their own line. Never open with \"this is Jace with J's Landscaping\" (they know us now). Never use the word weed.",
    "",
    'Answer with only JSON: {"intent": one of question|hesitation|decline|accept|payment|photo|stop|other, "reply": "the text to send, or empty for stop", "change": null or {"add": [areas from sides|back|roofline|door|bushes|trees|walkway], "color": null or the bulb color they want, like "blue"}}',
  ].join("\n");
}

export function replyBrief(input: {
  firstName: string | null;
  wants: string;
  link: string | null;
  priceText: string | null;
  deal: Deal;
  now: Date;
  thread: { from: "us" | "them"; text: string }[];
  /** What their proposal has on it now: "the front roofline", and the bulb color. */
  onProposal?: { areas: string[]; color: string | null } | null;
}): string {
  return [
    `Their first name: ${input.firstName ?? "unknown"}`,
    `They asked about: ${input.wants}`,
    ...(input.onProposal ? [`On their proposal now: ${input.onProposal.areas.join(", ") || "unknown"}, ${bulbWords(input.onProposal.color).toLowerCase()} bulbs`] : []),
    `Their proposal link: ${input.link ?? "none yet"}`,
    `Their price (for your reference only, never put it in the message): ${input.priceText ?? "unknown"}`,
    `Deadline: ${input.deal.name ? `${input.deal.name} price` : "price"} held until ${dayName(input.deal.endsAt, input.now)}`,
    "Conversation, oldest first:",
    ...input.thread.map((m) => `${m.from === "us" ? "US" : "THEM"}: ${m.text}`),
  ].join("\n");
}

export interface ProposalChange {
  add: LightArea[];
  color: string | null;
}

export interface DraftedReply {
  intent: ReplyIntent;
  reply: string;
  change?: ProposalChange | null;
}

function readChange(raw: unknown): ProposalChange | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { add?: unknown; color?: unknown };
  const add = Array.isArray(r.add) ? [...new Set(r.add.filter((a): a is LightArea => (LIGHT_AREAS as string[]).includes(String(a))))] : [];
  const color = typeof r.color === "string" && r.color.trim() && r.color.trim().length <= 30 ? r.color.trim().toLowerCase() : null;
  return add.length || color ? { add, color } : null;
}

export function readReply(raw: string): DraftedReply | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { intent?: string; reply?: string; change?: unknown };
    const intent = (REPLY_INTENTS as readonly string[]).includes(parsed.intent ?? "") ? (parsed.intent as ReplyIntent) : "other";
    return { intent, reply: cleanWords((parsed.reply ?? "").trim()), change: readChange(parsed.change) };
  } catch {
    return null;
  }
}

/** When the drafter can't run: the one answer we can give without it. */
export function fallbackReply(firstName: string | null, negative: boolean): DraftedReply | null {
  if (!negative) return null;
  return { intent: "decline", reply: `No problem at all${firstName ? `, ${firstName}` : ""}. Just so I know, was it the price, or what was included?` };
}

/* ------------------------------------------------- the house, measured */

type LngLatPt = [number, number];

/**
 * The house's width along the street, from the county's outline: the
 * outline's spread across the line from the house to the road. Two floors
 * when the living area is well over the outline's area.
 */
export function houseSizeFromLot(lot: { ring: LngLatPt[]; footprint: LngLatPt[] | null; front: LngLatPt | null; lotSqft: number | null; structureSqft: number | null } | null): HouseSize {
  const acres = lot?.lotSqft ? Math.round((lot.lotSqft / 43_560) * 100) / 100 : null;
  if (!lot?.footprint || lot.footprint.length < 3) return { frontFeet: null, twoStory: false, acres };
  const [lng0, lat0] = lot.footprint[0];
  const mx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const my = 110_574;
  const pts = lot.footprint.map(([lng, lat]) => [(lng - lng0) * mx, (lat - lat0) * my] as const);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  // Area by the shoelace, in square metres.
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  const areaSqft = (Math.abs(area) / 2) * 10.7639;

  let ux = 0;
  let uy = -1;
  if (lot.front) {
    const fx = (lot.front[0] - lng0) * mx - cx;
    const fy = (lot.front[1] - lat0) * my - cy;
    const len = Math.hypot(fx, fy);
    if (len > 0.5) {
      ux = fx / len;
      uy = fy / len;
    }
  }
  // Across the front: square to the way the house faces.
  const vx = -uy;
  const vy = ux;
  const across = pts.map((p) => (p[0] - cx) * vx + (p[1] - cy) * vy);
  const widthM = Math.max(...across) - Math.min(...across);
  const frontFeet = Math.round(widthM * 3.28084);
  const along = pts.map((p) => (p[0] - cx) * ux + (p[1] - cy) * uy);
  const depthFeet = Math.round((Math.max(...along) - Math.min(...along)) * 3.28084);
  const twoStory = Boolean(lot.structureSqft && areaSqft > 0 && lot.structureSqft / areaSqft >= 1.3);
  return { frontFeet: frontFeet > 10 ? frontFeet : null, twoStory, acres, depthFeet: depthFeet > 10 ? depthFeet : null };
}

/** A round dot, as the proposal map's zones are drawn: Jordan, Nov 30: "just put a dot that says zone 1". */
export function dotPoints(x: number, y: number, r = 30): { x: number; y: number }[] {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * 2 * Math.PI;
    return { x: Math.round((x + r * Math.cos(a)) * 10) / 10, y: Math.round((y + r * Math.sin(a)) * 10) / 10 };
  });
}
