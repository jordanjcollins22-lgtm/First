/**
 * A price and a reply for a new lead, for a team member to say Yes or No to.
 *
 * Jordan, Nov 28: every lead gets a price within 5 minutes. A lead comes in
 * through HighLevel; the model reads what they sent (the form, their
 * texts, any photos) and says which of our services the work is and how
 * much of each, and writes the reply. The price itself is never the
 * model's: it comes from the business's own production rates (the same
 * arithmetic a proposal uses, lib/forward-pricing.ts), or the set prices
 * for Christmas lights and salting. The account manager gets a text with
 * all of it and answers Yes or No; nothing reaches the lead before that.
 *
 * Pure: the brief, the reading of the answer, the price and the texts, so
 * all of it is tested without the model, the database or HighLevel.
 */

import {
  crewRateCents,
  materialCentsFor,
  priceForward,
  pricePerUnitCents,
  productionService,
  type PriceLine,
  type PricingSetup,
  type ProductionService,
} from "@/lib/forward-pricing";
import { MINIMUM_TREATMENTS, type SaltPriceRow, type Surface } from "@/lib/salt";

/**
 * On a HighLevel contact while they have a project going on with us (an
 * approved or in-progress job): their texts are most likely about that
 * job, so they are priced only when they ask for new work.
 */
export const ACTIVE_PROJECT_TAG = "active-project";
export const ACTIVE_JOB_STATUSES = ["approved", "in_progress"] as const;

/**
 * HighLevel tag for people who said no (Jordan, Nov 28): no more outreach,
 * no scheduled texts, never priced as a lead.
 */
export const NO_OUTREACH_TAG = "no-outreach";

/**
 * A contact we texted this recently who writes back is answering us (a
 * campaign text, a follow-up), not reaching out first: the texts thread
 * handles it, it is not a new lead.
 */
export const REPLY_WINDOW_DAYS = 7;

export interface ThreadMessage {
  direction: "inbound" | "outbound";
  at: string;
}

/**
 * Whether the newest message they sent came within REPLY_WINDOW_DAYS of a
 * text we sent before it. Scheduled texts that haven't gone out are not
 * passed in.
 */
export function isReplyToUs(messages: ThreadMessage[]): boolean {
  const sorted = [...messages].filter((m) => !Number.isNaN(Date.parse(m.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const lastIn = [...sorted].reverse().find((m) => m.direction === "inbound");
  if (!lastIn) return false;
  const inAt = Date.parse(lastIn.at);
  const lastOutBefore = [...sorted].reverse().find((m) => m.direction === "outbound" && Date.parse(m.at) <= inAt);
  if (!lastOutBefore) return false;
  return inAt - Date.parse(lastOutBefore.at) <= REPLY_WINDOW_DAYS * 86_400_000;
}

/** Asked to be left alone: always a no. */
const OPT_OUT = [
  /\b(remove|take) (me|us)\b.*\b(off|from)\b/,
  /\b(stop|quit|don'?t) (texting|messaging|contacting|calling)\b/,
  /\bunsubscribe\b/,
  /\b(do not|don'?t) (text|contact|message) (me|us)\b/,
  /^(stop|stopall|unsubscribe|optout|opt out)[\s.!]*$/,
];

/** Turned the offer down: a no unless they go on to ask for something. */
const TURNED_DOWN = [
  /^(no|nope|nah)[\s,.!]*(thanks?|thank you|thx|ty)[\s.!]*$/,
  /\bno,? thank(s| you)\b/,
  /\bnot interested\b/,
  /\b(hired|found) (someone|somebody|another company|a company)\b/,
  /\balready (have|got|use) (someone|somebody|another company|a company)\b/,
];

/**
 * A reply that says no to what we offered ("No thanks", "Not interested",
 * "Remove me", "Already have someone"): cancel what's scheduled for them
 * and take them off outreach (Jordan, Nov 28). "No thanks, but can you do
 * the leaves?" is a lead, not a no, and a bare "No" is usually an answer
 * to a question ("Are you home?"), so it isn't one either.
 */
export function isNegativeReply(body: string): boolean {
  const text = body.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
  if (!text || text.length > 200) return false;
  if (OPT_OUT.some((re) => re.test(text))) return true;
  if (/\?|\bbut\b|\binstead\b|\bhow much\b/.test(text)) return false;
  return TURNED_DOWN.some((re) => re.test(text));
}

/** Christmas lights: per foot of lights, installed, taken down, theirs to keep. */
export const LIGHTS_CENTS_PER_FOOT = 700;
export const LIGHTS_MINIMUM_CENTS = 45_000;

export type Confidence = "high" | "medium" | "low";

export interface LeadReading {
  /** Town or neighbourhood, when it can be told. */
  area: string | null;
  /** The work in a few words: "Leaf cleanup, front and back yard". */
  summary: string;
  lines: PriceLine[];
  /** Christmas lights: feet of lights, when that is the ask. */
  lightsFeet: number | null;
  /** Salting: which surfaces, when that is the ask. */
  saltSurface: Surface | null;
  confidence: Confidence;
  /** What would firm the price up ("the address", "a photo of the back"). */
  missing: string | null;
  /** The reply, with {{PRICE}} where the price goes, or none when there is no price. */
  draft: string;
  /** False when an existing client is writing about work we're already doing or did, not asking for new work. */
  newWork: boolean;
}

export interface LeadPrice {
  cents: number | null;
  /** The price as it reads in a text: "$650", "$90 per application". */
  text: string | null;
  /** Where it came from, for the approver: "roofline ~90 ft x $7/ft". */
  basis: string;
}

export const PRICE_MARKER = "{{PRICE}}";

function dollars(cents: number): string {
  const d = cents / 100;
  return `$${Number.isInteger(d) ? d.toLocaleString("en-US") : d.toFixed(2)}`;
}

/** Up to the next $5: a quote reads as a price, not a calculation. */
export function roundPrice(cents: number): number {
  return Math.ceil(cents / 500) * 500;
}

function activeServices(services: ProductionService[]): ProductionService[] {
  return services.filter((s) => s.active !== false && s.pr != null);
}

/** The model's brief: our services and rates, the set prices, and how to write. */
export function leadQuoteSystemPrompt(setup: PricingSetup, salt: SaltPriceRow[]): string {
  const rows = activeServices(setup.services).map((s) => {
    const per = pricePerUnitCents(s, setup.equation);
    return `- ${s.key}: ${s.label}, per ${s.unit} (a 2-person crew does ${s.pr} ${s.unit} an hour${per != null ? `, about ${dollars(Math.round(per))} per ${s.unit}` : ""})`;
  });
  const saltRows = salt.map((r) => `- ${r.surface}: ${r.label}, ${dollars(r.perApplicationCents)} per application`);
  return [
    "You price new leads for JS Landscaping, a landscaping company in Harford County, Maryland (Bel Air, Abingdon, Forest Hill, Fallston, Edgewood, Joppa, Churchville, Jarrettsville, Aberdeen, Havre de Grace).",
    "You are given what a new lead sent us: the form they filled in, their messages, and any photos. Work out what they want done and how much of it, in our services' units, so the office can quote them in minutes.",
    "",
    `Our crew rate is ${dollars(crewRateCents(setup.equation))} a crew-hour. Our services (key: name, unit, speed, rough price per unit):`,
    ...rows,
    "",
    `Christmas lights are not a service above: they are ${dollars(LIGHTS_CENTS_PER_FOOT)} per foot of lights installed, ${dollars(LIGHTS_MINIMUM_CENTS)} minimum. For a lights lead set "lights_feet" (a typical rancher roofline is 80 to 120 ft, a two-story colonial front 100 to 160 ft) and leave "lines" empty.`,
    `Salting is priced per application, ${MINIMUM_TREATMENTS} applications minimum, prepaid. For a salting lead set "salt_surface" to one of these and leave "lines" empty:`,
    ...saltRows,
    "",
    "Estimating amounts: use what they told you and what the photos show. A typical Harford County lot is about 10,000 sq ft; front yard about 30% of it, back about 45%. Beds are usually 3 to 5 ft deep along the house. Mulch: 1 cubic yard covers about 100 sq ft at 3 inches. Be realistic, not low.",
    "",
    "Answer with one JSON object and nothing else:",
    "{",
    '  "area": "town or neighbourhood, or null",',
    '  "summary": "the work in a few words",',
    '  "lines": [{"key": "a service key from the list", "quantity": number, "note": "how you got the amount"}],',
    '  "lights_feet": number or null,',
    '  "salt_surface": "sidewalks" | "driveway" | "both" | null,',
    '  "confidence": "high" | "medium" | "low",',
    '  "missing": "what would firm up the price, or null",',
    '  "new_work": true or false,',
    '  "draft": "the text message reply"',
    "}",
    "",
    "new_work: an existing client (see \"Already a client\" and \"Project going on now\") is often writing about work we are doing or did: a question about the schedule, a thank-you, a payment, a complaint. Then set new_work to false (lines can be empty and draft can be \"-\"). Set it true only when they ask for work we have not quoted them yet. A brand-new lead is always true.",
    "",
    "If there is not enough to price at all (no idea what they want), leave lines empty, lights_feet and salt_surface null, and write a draft that asks for the address and what they would like done, with no price.",
    "",
    "Rules for the draft (a text message from Jace, our account manager):",
    `- Put ${PRICE_MARKER} exactly where the price goes, once. Never write a dollar figure yourself.`,
    "- Start with \"Hi <first name>,\" or \"Hi there,\" when there is no name.",
    "- Introduce yourself (\"This is Jace with JS Landscaping\") only to a brand-new lead. Someone who is already a client knows who we are: skip it.",
    "- Read their own message first and answer what they actually asked before anything else.",
    "- Short and friendly: 2 to 4 sentences, under 400 characters, no emojis, no em dashes.",
    "- Say what the price covers in plain words, then one clear next step (reply YES to get on the schedule, or send a photo or the address if something is missing).",
    "- If they say \"maybe later\" or \"in the future\", that is an objection, not a goodbye: say that works perfectly, mention we get booked up as the season picks up, and offer to get them priced now so they are pre-booked.",
    "- Never say \"free estimate\" or offer anything free.",
    "- Never mention a deposit without saying whether it is refundable.",
    "- For Christmas lights, do not say who keeps the lights or that takedown is included: those terms are not set yet.",
    "- Never use the word \"weed\" or \"weeds\": say \"overgrowth\".",
    "- Do not promise a date, a crew size or a time it will take.",
  ].join("\n");
}

function objectIn(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The model's answer, read strictly: unknown services and silly amounts are dropped. */
export function readLeadAnswer(raw: string, services: ProductionService[]): LeadReading | null {
  const o = objectIn(raw);
  if (!o) return null;
  const draft = text(o.draft);
  if (!draft) return null;
  const lines: PriceLine[] = [];
  for (const item of Array.isArray(o.lines) ? o.lines : []) {
    const l = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const key = text(l.key);
    const quantity = Number(l.quantity);
    const service = key ? productionService(key, services) : null;
    if (!service || service.active === false || !(quantity > 0) || !Number.isFinite(quantity)) continue;
    lines.push({ key: service.key, quantity, materialCents: materialCentsFor(service, quantity), note: text(l.note) });
  }
  const feet = Number(o.lights_feet);
  const surface = text(o.salt_surface);
  const confidence = text(o.confidence);
  return {
    area: text(o.area),
    summary: text(o.summary) ?? "New lead",
    lines,
    lightsFeet: Number.isFinite(feet) && feet > 0 ? Math.round(feet) : null,
    saltSurface: surface === "sidewalks" || surface === "driveway" || surface === "both" ? surface : null,
    confidence: confidence === "high" || confidence === "medium" ? confidence : "low",
    missing: text(o.missing),
    draft,
    newWork: o.new_work !== false,
  };
}

/** The price, from our rates: never the model's own figure. */
export function priceLead(reading: LeadReading, setup: PricingSetup, salt: SaltPriceRow[]): LeadPrice {
  if (reading.lightsFeet) {
    const raw = reading.lightsFeet * LIGHTS_CENTS_PER_FOOT;
    const cents = Math.max(raw, LIGHTS_MINIMUM_CENTS);
    const basis =
      raw < LIGHTS_MINIMUM_CENTS
        ? `~${reading.lightsFeet} ft of lights x ${dollars(LIGHTS_CENTS_PER_FOOT)}/ft = ${dollars(raw)}, so the ${dollars(LIGHTS_MINIMUM_CENTS)} minimum`
        : `~${reading.lightsFeet} ft of lights x ${dollars(LIGHTS_CENTS_PER_FOOT)}/ft`;
    return { cents, text: dollars(cents), basis };
  }
  if (reading.saltSurface) {
    const row = salt.find((r) => r.surface === reading.saltSurface);
    if (row) {
      return {
        cents: row.perApplicationCents,
        text: `${dollars(row.perApplicationCents)} per application (${MINIMUM_TREATMENTS} minimum, ${dollars(row.minimumCents)} prepaid)`,
        basis: `${row.label}, set salting price`,
      };
    }
  }
  if (reading.lines.length === 0) return { cents: null, text: null, basis: "Not enough to price yet" };
  const job = priceForward([reading.lines], setup.equation, setup.services);
  const cents = roundPrice(job.rCents);
  const parts = job.areas[0].lines.map((l) => `${l.label} ${Math.round(l.quantity * 10) / 10} ${l.unit} ${dollars(l.rCents)}`);
  return { cents, text: dollars(cents), basis: `${parts.join("; ")}; ${Math.round(job.plh * 10) / 10} crew-hrs with travel` };
}

/** "weed" is blocked by HighLevel (Jordan, Nov 17): always "overgrowth". */
export function cleanWords(message: string): string {
  return message
    .replace(/\bweed[- ]?(pulling|removal|control)\b/gi, "overgrowth removal")
    .replace(/\bweeding\b/gi, "overgrowth removal")
    .replace(/\bweeds?\b/gi, "overgrowth");
}

/** The reply as it will go: the price in, any stray marker out, the words cleaned. */
export function finalDraft(draft: string, price: LeadPrice): string {
  let out = draft;
  if (price.text) out = out.split(PRICE_MARKER).join(price.text);
  out = out.split(PRICE_MARKER).join("a price").replace(/\s+/g, " ").trim();
  return cleanWords(out);
}

export interface ApproverTextInput {
  name: string | null;
  source: string | null;
  area: string | null;
  address: string | null;
  summary: string;
  photoCount: number;
  ghlUrl: string;
  price: LeadPrice;
  confidence: Confidence;
  missing: string | null;
  draft: string;
  link: string;
  code: string;
  updated?: boolean;
}

/** The text to the account manager: who, where, photos, price, draft, Yes or No. */
export function approverText(i: ApproverTextInput): string {
  const who = i.name?.trim() || "A new lead";
  const where = i.area || i.address;
  const lines = [
    `${i.updated ? "UPDATED LEAD" : "NEW LEAD"}: ${who} reached out to us${i.source ? ` (${i.source})` : ""}.${where ? ` They're located in ${where}.` : " No address yet."}`,
    `Wants: ${i.summary}.`,
    i.photoCount > 0
      ? `They sent ${i.photoCount === 1 ? "a picture" : `${i.photoCount} pictures`}, check in HighLevel: ${i.ghlUrl}`
      : `HighLevel: ${i.ghlUrl}`,
    i.price.text
      ? `My recommended price: ${i.price.text} (${i.price.basis}; ${i.confidence} confidence${i.missing ? `, would firm up with ${i.missing}` : ""}).`
      : `No price yet: ${i.missing ?? "not enough to go on"}.`,
    `Draft: "${i.draft}"`,
    `Reply YES ${i.code} to send it or NO ${i.code} to skip. Edit first: ${i.link}`,
  ];
  return cleanWords(lines.join("\n"));
}

export interface ApproverReply {
  decision: "yes" | "no";
  code: string | null;
  reason: string | null;
}

/** "YES", "yes 4821", "No 4821 they want spring" from a team member's phone. */
export function readApproverReply(body: string): ApproverReply | null {
  const m = body.trim().match(/^(yes|y|no|n)\b[\s,.:!-]*(\d{4})?\b[\s,.:!-]*(.*)$/i);
  if (!m) return null;
  const decision = /^y/i.test(m[1]) ? "yes" : "no";
  const rest = m[3]?.trim() || null;
  // "yes please" is a yes; anything long after a yes is more likely a
  // sentence that happens to start with "yes", so it is left alone.
  if (decision === "yes" && rest && rest.length > 20) return null;
  return { decision, code: m[2] ?? null, reason: decision === "no" ? rest : null };
}

export function ghlContactUrl(locationId: string, contactId: string): string {
  return `https://app.gohighlevel.com/v2/location/${encodeURIComponent(locationId)}/contacts/detail/${encodeURIComponent(contactId)}`;
}
