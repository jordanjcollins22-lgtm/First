/**
 * Apex Shine Mobile Detailing quotes: the partner writes one with a P&L, and
 * the client gets a link to tick add-ons and pay.
 *
 * Pure functions only (no database, no Stripe), so the partner's editor, the
 * client's page and the server all work the numbers out the same way.
 *
 * Two fees sit on every sale and the partner can never change them: Stripe's
 * card fee and Jordan's commission (the partner's fee_bps, 5% by default).
 * Jordan's rule (2026-12-14): Apex keeps at least 50% gross after labor,
 * supplies, every expense and both fees, so a quote can't go out below that.
 */

export const STRIPE_PCT = 0.029;
export const STRIPE_FIXED_CENTS = 30;
export const TARGET_MARGIN = 0.5;

export type VehicleType = "Sedan" | "SUV" | "Truck" | "Van" | "Other";
export const VEHICLE_TYPES: VehicleType[] = [
  "Sedan",
  "SUV",
  "Truck",
  "Van",
  "Other",
];

/** Starting price per vehicle for a complete detail, from Apex's own quote ($425 truck + SUV). */
export const DEFAULT_VEHICLE_PRICE: Record<VehicleType, number> = {
  Sedan: 17500,
  SUV: 20000,
  Truck: 22500,
  Van: 22500,
  Other: 20000,
};

export interface DetailVehicle {
  key: string;
  name: string;
  type: VehicleType;
  /** A photo of the vehicle, when there is one. */
  photo?: string | null;
}

export interface DetailAddOn {
  key: string;
  label: string;
  /** What the client pays, per vehicle. */
  cents: number;
  /** What it costs Apex to do (labor + product), per vehicle. Worked out from minutes + products used. */
  costCents: number;
  /** Extra technician minutes this add-on takes, per vehicle. */
  minutes?: number;
  /** Products it uses, per vehicle. */
  uses?: ProductUse[];
}

/** A product Apex buys: what they pay for how much, and how much one detail uses. */
export interface DetailProduct {
  id: string;
  name: string;
  url: string;
  /** What they pay for one bottle/pack. */
  priceCents: number;
  /** How much is in it, in `unit` (e.g. 128 oz). */
  size: number;
  unit: string;
  /** How much one vehicle's standard detail uses, in `unit`. */
  perDetail: number;
}

export interface ProductUse {
  productId: string;
  amount: number;
}

/** What `amount` of a product costs, in cents (fractions kept). */
export function productUseCents(
  p: DetailProduct | undefined,
  amount: number,
): number {
  if (!p || !(p.size > 0) || !(amount > 0)) return 0;
  return (p.priceCents / p.size) * amount;
}

/** Supplies for one vehicle's standard detail, from the products list. */
export function suppliesFromProducts(
  products: DetailProduct[],
  markupPct = 0,
): number {
  return Math.round(
    products.reduce((sum, p) => sum + productUseCents(p, p.perDetail), 0) *
      (1 + markupPct / 100),
  );
}

/** An add-on's cost per vehicle: its extra minutes at the tech rate plus the products it uses. */
export function addOnCostFrom(
  a: Pick<DetailAddOn, "minutes" | "uses">,
  products: DetailProduct[],
  laborRateCents: number,
  markupPct = 0,
): number {
  const labor = ((a.minutes ?? 0) / 60) * laborRateCents;
  const product = (a.uses ?? []).reduce(
    (sum, u) =>
      sum +
      productUseCents(
        products.find((p) => p.id === u.productId),
        u.amount,
      ),
    0,
  );
  return Math.round(labor + product * (1 + markupPct / 100));
}

export interface DetailExpense {
  label: string;
  cents: number;
  /** Predicted from Settings; replaced when the vehicles change, until the partner edits it. */
  auto?: boolean;
}

export interface DetailQuote {
  id: string;
  slug: string;
  status: "draft" | "sent" | "paid";
  clientName: string;
  address: string;
  serviceDate: string;
  vehicles: DetailVehicle[];
  request: string;
  serviceTitle: string;
  serviceSubtitle: string;
  serviceBlurb: string;
  exterior: string[];
  interior: string[];
  /** What the client pays for the service, after any discount. */
  baseCents: number;
  /** The one discount on this quote, if any. */
  discount: QuoteDiscount | null;
  completionTime: string;
  addOns: DetailAddOn[];
  expenses: DetailExpense[];
  notes: string[];
  feeBps: number;
  /** The partner's cancellation policy, from Settings. */
  cancellation: CancellationPolicy;
  amountPaidCents: number | null;
  paidAt: string | null;
  createdAt: string;
  /** The day and start time the client picked after paying ("YYYY-MM-DD HH:MM", Eastern), or null. */
  bookedFor: string | null;
  /** The add-ons the client ticked, "<vehicle key>:<add-on key>". */
  picks: string[];
  /** When the partner works, from Settings, for the client's time picker. */
  booking: BookingSettings;
  /** "quote" = a normal one-time detail; "monthly" = one visit of a Monthly plan. */
  kind: "quote" | "monthly";
  /** When Apex marked the detail done. Turns the client's page into the after-detail page. */
  doneAt: string | null;
  /** The client's Monthly plan, once they've signed up from this quote's page. */
  plan: { status: "active" | "cancelled"; monthlyCents: number } | null;
  /** What the Monthly plan would cost these vehicles, from Settings. Null when it's switched off. */
  monthlyOffer: MonthlyOffer | null;
  /** Refer-a-friend amounts, from Settings. */
  referral: ReferralSettings;
  /** The client who sent this friend, when the quote came from a refer-a-friend link. */
  referredByName: string | null;
  /** When Apex gave the referrer their reward for this friend. */
  referralRewardGivenAt: string | null;
  /** The friend's phone, from the refer-a-friend form. */
  clientPhone: string;
  /** Photos the client sent with their request (signed links, partner screens only). */
  photos: string[];
  /** The affiliate who sent this client (their name), from ?ref= on the booking link. */
  affiliateName: string | null;
  /** "book" = came in through Apex's booking link; "friend" = a client's refer-a-friend link. */
  source: "book" | "friend" | null;
  /** Apex's own during/after photos of the job (signed links, partner screens only). */
  jobPhotos: JobPhoto[];
}

export interface JobPhoto {
  /** Storage path (kept so a photo can be removed). */
  path: string;
  /** A link to show it; empty until signed on the server. */
  url: string;
  kind: "during" | "after";
}

/** One finished job in the portfolio: its vehicles and photos, no client details. */
export interface PortfolioJob {
  id: string;
  title: string;
  during: string[];
  after: string[];
}

/** Someone who sends Apex clients through their own link (?ref=<code>). */
export interface DetailAffiliate {
  code: string;
  name: string;
}

export const DEFAULT_AFFILIATES: DetailAffiliate[] = [
  { code: "js", name: "JS Landscaping" },
];

/** "Ann Smith" -> "ann", unique against the codes already used. */
export function affiliateCode(name: string, taken: string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 12) || "partner";
  let code = base;
  for (let i = 2; taken.includes(code); i++) code = `${base}${i}`;
  return code;
}

export function mergeAffiliates(raw: unknown): DetailAffiliate[] {
  if (!Array.isArray(raw)) return DEFAULT_AFFILIATES;
  const seen = new Set<string>();
  const out: DetailAffiliate[] = [];
  for (const a of raw) {
    if (!a || typeof a.code !== "string" || typeof a.name !== "string")
      continue;
    const code = a.code
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 24);
    const name = a.name.trim().slice(0, 60);
    if (!code || !name || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, name });
  }
  return out.slice(0, 50);
}

// ---------------------------------------------------------------- after the detail

/**
 * Jordan 2026-12-19: once the first detail is done, try to move the client to
 * a monthly plan, and give them something for every friend they send.
 */
export interface MonthlyPlanSettings {
  enabled: boolean;
  title: string;
  /** Off the one-time price of the same vehicles, in percent. */
  pctOff: number;
  /** What a monthly visit includes, one line each. */
  includes: string[];
}

export const DEFAULT_MONTHLY: MonthlyPlanSettings = {
  enabled: true,
  title: "Monthly Shine",
  pctOff: 25,
  includes: [
    "One visit every month at your place",
    "Hand wash, wheels, tires and windows",
    "Vacuum, wipe-down and interior glass",
    "Same price every month, cancel anytime",
  ],
};

export interface ReferralSettings {
  enabled: boolean;
  /** Off the friend's first detail. */
  friendOffCents: number;
  /** What the client gets once their friend pays. */
  rewardCents: number;
}

export const DEFAULT_REFERRAL: ReferralSettings = {
  enabled: true,
  friendOffCents: 2000,
  rewardCents: 2000,
};

export interface MonthlyOffer {
  title: string;
  includes: string[];
  /** Per month, for all the quote's vehicles. */
  cents: number;
  /** The one-time price of the same vehicles, to show the saving. */
  oneTimeCents: number;
}

/**
 * The monthly price for these vehicles: their Settings price less pctOff,
 * rounded to $5, and never under what keeps Apex at 50% after the predicted
 * expenses and both fees.
 */
export function monthlyOffer(
  s: DetailSettings,
  vehicles: DetailVehicle[],
  feeBps: number,
): MonthlyOffer | null {
  if (!s.monthly.enabled || vehicles.length === 0) return null;
  const oneTimeCents = vehicles.reduce(
    (sum, v) => sum + s.vehicles[v.type].priceCents,
    0,
  );
  if (oneTimeCents <= 0) return null;
  const off =
    Math.round((oneTimeCents * (100 - s.monthly.pctOff)) / 100 / 500) * 500;
  const floor = servicePnl(
    Math.max(off, 1),
    predictExpenses(s, vehicles),
    feeBps,
  ).priceFor50Cents;
  return {
    title: s.monthly.title,
    includes: s.monthly.includes,
    cents: Math.max(off, floor),
    oneTimeCents,
  };
}

/** The discount a referred friend gets, as a quote discount Apex can't forget. */
export function referralDiscount(
  r: ReferralSettings,
  name: string,
): DetailDiscount {
  return {
    key: "referral",
    label: `Friend of ${name.trim().split(" ")[0] || "a client"}`,
    kind: "dollars",
    amount: r.friendOffCents,
  };
}

export function mergeMonthly(raw: unknown): MonthlyPlanSettings {
  const r = (
    raw && typeof raw === "object" ? raw : {}
  ) as Partial<MonthlyPlanSettings>;
  const pct = Number(r.pctOff);
  const includes = Array.isArray(r.includes)
    ? r.includes
        .filter((x) => typeof x === "string" && x.trim())
        .map((x) => x.trim().slice(0, 80))
        .slice(0, 10)
    : DEFAULT_MONTHLY.includes;
  return {
    enabled:
      typeof r.enabled === "boolean" ? r.enabled : DEFAULT_MONTHLY.enabled,
    title:
      typeof r.title === "string" && r.title.trim()
        ? r.title.trim().slice(0, 40)
        : DEFAULT_MONTHLY.title,
    pctOff:
      Number.isFinite(pct) && pct >= 0
        ? Math.min(90, pct)
        : DEFAULT_MONTHLY.pctOff,
    includes: includes.length ? includes : DEFAULT_MONTHLY.includes,
  };
}

export function mergeReferral(raw: unknown): ReferralSettings {
  const r = (
    raw && typeof raw === "object" ? raw : {}
  ) as Partial<ReferralSettings>;
  const c = (v: unknown, d: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0
      ? Math.min(100000, Math.round(v))
      : d;
  return {
    enabled:
      typeof r.enabled === "boolean" ? r.enabled : DEFAULT_REFERRAL.enabled,
    friendOffCents: c(r.friendOffCents, DEFAULT_REFERRAL.friendOffCents),
    rewardCents: c(r.rewardCents, DEFAULT_REFERRAL.rewardCents),
  };
}

/** A discount Apex offers, set in Settings. */
export interface DetailDiscount {
  key: string;
  label: string;
  kind: "percent" | "dollars";
  /** Percent off, or cents off. */
  amount: number;
}

/** A discount as applied to one quote: what it was and how much it took off. */
export interface QuoteDiscount extends DetailDiscount {
  /** The service price before the discount. */
  beforeCents: number;
  /** Cents taken off. */
  cents: number;
}

/** How much a discount takes off a price, never more than the price. */
export function discountOff(d: DetailDiscount, priceCents: number): number {
  const off =
    d.kind === "percent"
      ? Math.round((priceCents * Math.min(100, Math.max(0, d.amount))) / 100)
      : Math.round(Math.max(0, d.amount));
  return Math.min(priceCents, off);
}

export function discountLabel(d: DetailDiscount): string {
  return d.kind === "percent"
    ? `${d.amount}% off`
    : `${shortMoney(d.amount)} off`;
}

export const DEFAULT_EXTERIOR = [
  "Hand wash & dry",
  "Wheel & tire cleaning",
  "Bug and road grime removal",
  "Exterior window cleaning",
  "Tire dressing",
];

export const DEFAULT_INTERIOR = [
  "Thorough vacuuming",
  "Seat and carpet cleaning",
  "Floor mat cleaning",
  "Dashboard & console detailing",
  "Door panel cleaning",
  "Interior window cleaning",
  "Final wipe down",
];

/** Apex's add-on menu. Cost = extra minutes at the tech rate + the products it uses (set in Settings). */
export const DEFAULT_ADD_ONS: DetailAddOn[] = [
  {
    key: "pet-hair",
    label: "Pet Hair Removal",
    cents: 2500,
    costCents: 1000,
    minutes: 30,
    uses: [],
  },
  {
    key: "carpet",
    label: "Carpet Extraction / Shampoo",
    cents: 4000,
    costCents: 1500,
    minutes: 45,
    uses: [],
  },
  {
    key: "odor",
    label: "Odor Treatment",
    cents: 4000,
    costCents: 667,
    minutes: 20,
    uses: [],
  },
  {
    key: "headlights",
    label: "Headlight Restoration",
    cents: 4000,
    costCents: 1000,
    minutes: 30,
    uses: [],
  },
  {
    key: "ceramic",
    label: "Wax Spray",
    cents: 4000,
    costCents: 667,
    minutes: 20,
    uses: [],
  },
  {
    key: "engine-bay",
    label: "Engine Bay Cleaning",
    cents: 4000,
    costCents: 1000,
    minutes: 30,
    uses: [],
  },
  {
    key: "leather",
    label: "Leather Conditioning",
    cents: 2500,
    costCents: 667,
    minutes: 20,
    uses: [],
  },
];

export function defaultExpenses(vehicleCount: number): DetailExpense[] {
  const n = Math.max(1, vehicleCount);
  const hours = Math.max(3, Math.round(n * 3.5));
  return [
    { label: `Technician pay (${hours} hrs × $20/hr)`, cents: hours * 2000 },
    { label: `Supplies & chemicals (${n} × $20)`, cents: n * 2000 },
    { label: "Gas / travel", cents: 1500 },
  ];
}

// ---------------------------------------------------------------- money

export function money(cents: number): string {
  const neg = cents < 0;
  const s = (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${neg ? "-" : ""}$${s}`;
}

export function shortMoney(cents: number): string {
  return money(cents).replace(/\.00$/, "");
}

/** "$12.50" or "12.5" -> 1250. Null when it isn't a number. */
export function parseDollars(input: string): number | null {
  const n = Number(String(input).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

// ---------------------------------------------------------------- P&L

export interface Pnl {
  priceCents: number;
  stripeCents: number;
  feeCents: number;
  expensesCents: number;
  grossCents: number;
  /** 0..1 */
  margin: number;
  ok: boolean;
  /** The lowest price (rounded up to $5) that clears 50%. */
  priceFor50Cents: number;
}

export function stripeFee(cents: number): number {
  return cents > 0 ? Math.round(cents * STRIPE_PCT) + STRIPE_FIXED_CENTS : 0;
}

export function commission(cents: number, feeBps: number): number {
  return Math.round((cents * feeBps) / 10000);
}

/** What's left per dollar after both fees and the 50% Apex keeps. */
function room(feeBps: number): number {
  return 1 - TARGET_MARGIN - STRIPE_PCT - feeBps / 10000;
}

function roundUp5(cents: number): number {
  return Math.ceil(cents / 500) * 500;
}

/** The P&L of the main service (one card charge, so it carries Stripe's 30¢). */
export function servicePnl(
  baseCents: number,
  expenses: DetailExpense[],
  feeBps: number,
): Pnl {
  const expensesCents = expenses.reduce((s, e) => s + Math.max(0, e.cents), 0);
  const stripeCents = stripeFee(baseCents);
  const feeCents = commission(baseCents, feeBps);
  const grossCents = baseCents - stripeCents - feeCents - expensesCents;
  const margin = baseCents > 0 ? grossCents / baseCents : 0;
  return {
    priceCents: baseCents,
    stripeCents,
    feeCents,
    expensesCents,
    grossCents,
    margin,
    ok: baseCents > 0 && margin >= TARGET_MARGIN - 1e-9,
    priceFor50Cents: roundUp5(
      (expensesCents + STRIPE_FIXED_CENTS) / room(feeBps),
    ),
  };
}

/** The P&L of one add-on on one vehicle (rides on the same charge, so no 30¢). */
export function addOnPnl(addOn: DetailAddOn, feeBps: number): Pnl {
  const priceCents = addOn.cents;
  const stripeCents = Math.round(priceCents * STRIPE_PCT);
  const feeCents = commission(priceCents, feeBps);
  const grossCents = priceCents - stripeCents - feeCents - addOn.costCents;
  const margin = priceCents > 0 ? grossCents / priceCents : 0;
  return {
    priceCents,
    stripeCents,
    feeCents,
    expensesCents: addOn.costCents,
    grossCents,
    margin,
    ok: priceCents > 0 && margin >= TARGET_MARGIN - 1e-9,
    priceFor50Cents: roundUp5(addOn.costCents / room(feeBps)),
  };
}

/** Why a quote can't go out yet. Empty when it can. */
export function blockers(
  q: Pick<
    DetailQuote,
    "baseCents" | "expenses" | "addOns" | "feeBps" | "vehicles" | "address"
  >,
): string[] {
  const out: string[] = [];
  if (!q.address.trim()) out.push("Add the address of the detail.");
  if (q.vehicles.length === 0) out.push("Add at least one vehicle.");
  const s = servicePnl(q.baseCents, q.expenses, q.feeBps);
  if (!s.ok)
    out.push(
      `The main price keeps ${Math.round(s.margin * 100)}%. Raise it to ${shortMoney(s.priceFor50Cents)} to keep 50%.`,
    );
  for (const a of q.addOns) {
    const p = addOnPnl(a, q.feeBps);
    if (!p.ok)
      out.push(
        `${a.label} keeps ${Math.round(p.margin * 100)}%. Raise it to ${shortMoney(p.priceFor50Cents)} or lower its cost.`,
      );
  }
  return out;
}

// ---------------------------------------------------------------- client picks

/** A pick is "<vehicle key>:<add-on key>". */
export type DetailPick = string;

export interface PricedPick {
  vehicle: DetailVehicle;
  addOn: DetailAddOn;
}

/** Only picks this quote actually offers, each once. Anything else is dropped. */
export function pricePicks(
  quote: Pick<DetailQuote, "vehicles" | "addOns">,
  picks: DetailPick[],
): PricedPick[] {
  const seen = new Set<string>();
  const out: PricedPick[] = [];
  for (const pick of picks) {
    if (typeof pick !== "string" || seen.has(pick)) continue;
    const [vehicleKey, addOnKey] = pick.split(":");
    const vehicle = quote.vehicles.find((v) => v.key === vehicleKey);
    const addOn = quote.addOns.find((a) => a.key === addOnKey);
    if (!vehicle || !addOn) continue;
    seen.add(pick);
    out.push({ vehicle, addOn });
  }
  return out;
}

export function totalCents(
  quote: Pick<DetailQuote, "baseCents">,
  picks: PricedPick[],
): number {
  return quote.baseCents + picks.reduce((sum, p) => sum + p.addOn.cents, 0);
}

export function vehicleSummary(vehicles: DetailVehicle[]): string {
  return vehicles.map((v) => v.name || v.type).join(" + ") || "No vehicles yet";
}

// ---------------------------------------------------------------- booking

/**
 * Jordan 2026-12-15: once a client pays, the page asks them to pick a day and
 * start time, and the job lands on Apex's schedule. One job per start time.
 * Times are Eastern (Apex works in Maryland). Slots are "YYYY-MM-DD HH:MM".
 */
export interface BookingSettings {
  /** Days of the week they work, 0 = Sunday. */
  days: number[];
  /** Start times, "HH:MM" 24-hour. */
  times: string[];
  /** How far ahead a client can book, in days. */
  daysAhead: number;
  /** Who gets an email the moment a client books. */
  notifyEmail: string;
}

export const DEFAULT_BOOKING: BookingSettings = {
  days: [1, 2, 3, 4, 5, 6],
  times: ["08:00", "13:00"],
  daysAhead: 21,
  notifyEmail: "jace@apexshinemobile.com",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_RE = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/;

export function isSlot(v: unknown): v is string {
  return typeof v === "string" && SLOT_RE.test(v);
}

export function mergeBooking(raw: unknown): BookingSettings {
  const r = (
    raw && typeof raw === "object" ? raw : {}
  ) as Partial<BookingSettings>;
  const days = Array.isArray(r.days)
    ? [
        ...new Set(
          r.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
        ),
      ].sort()
    : DEFAULT_BOOKING.days;
  const times = Array.isArray(r.times)
    ? [
        ...new Set(
          r.times.filter((t) => typeof t === "string" && TIME_RE.test(t)),
        ),
      ]
        .sort()
        .slice(0, 12)
    : DEFAULT_BOOKING.times;
  const ahead = Number(r.daysAhead);
  return {
    days,
    times,
    daysAhead:
      Number.isFinite(ahead) && ahead >= 1
        ? Math.min(90, Math.round(ahead))
        : DEFAULT_BOOKING.daysAhead,
    notifyEmail:
      typeof r.notifyEmail === "string" && EMAIL_RE.test(r.notifyEmail.trim())
        ? r.notifyEmail.trim().slice(0, 200)
        : DEFAULT_BOOKING.notifyEmail,
  };
}

/** "13:00" -> "1:00 PM". */
export function timeLabel(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function utcNoon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** "2026-12-19" -> "Sat, Dec 19". */
export function dayLabel(date: string): string {
  const d = utcNoon(date);
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "2026-12-19 08:00" -> "Sat, Dec 19 at 8:00 AM". */
export function slotLabel(slot: string): string {
  const [date, time] = slot.split(" ");
  return `${dayLabel(date)} at ${timeLabel(time)}`;
}

/** Today's date in Maryland, "YYYY-MM-DD". */
export function easternToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** The date `n` days after `date`. */
export function addDays(date: string, n: number): string {
  const d = utcNoon(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return utcNoon(date).getUTCDay();
}

export interface OpenDay {
  date: string;
  label: string;
  times: string[];
}

/** Working days from tomorrow on, each with the start times nobody has booked yet. */
export function openDays(
  booking: BookingSettings,
  taken: string[],
  now = new Date(),
): OpenDay[] {
  const takenSet = new Set(taken);
  const today = easternToday(now);
  const out: OpenDay[] = [];
  for (let i = 1; i <= booking.daysAhead; i++) {
    const date = addDays(today, i);
    if (!booking.days.includes(weekday(date))) continue;
    const times = booking.times.filter((t) => !takenSet.has(`${date} ${t}`));
    if (times.length) out.push({ date, label: dayLabel(date), times });
  }
  return out;
}

// ---------------------------------------------------------------- settings

/**
 * The partner's own price list, set once on their Settings page. A quote only
 * picks the vehicles; its price, add-ons and predicted expenses all come from
 * here. Jordan 2026-12-14: "service pricing and add-ons are done through
 * settings; expenses are the only thing added on the quote".
 */
/**
 * Jordan 2026-12-14: cancellations go on every quote, set in Settings.
 * Same day (or no-show) is charged in full; inside lateHours is latePct;
 * earlier than that is free.
 */
export interface CancellationPolicy {
  sameDayPct: number;
  lateHours: number;
  latePct: number;
}

export const DEFAULT_CANCELLATION: CancellationPolicy = {
  sameDayPct: 100,
  lateHours: 24,
  latePct: 50,
};

export function cancellationLines(c: CancellationPolicy): string[] {
  const out = [
    `More than ${c.lateHours} hours' notice: free. Full refund or move to another day.`,
  ];
  if (c.latePct > 0)
    out.push(
      `Less than ${c.lateHours} hours' notice: ${c.latePct}% of the price is charged.`,
    );
  out.push(
    c.sameDayPct > 0
      ? `Same-day cancellation or no-show (vehicle not there or not reachable): ${c.sameDayPct === 100 ? "the full price" : `${c.sameDayPct}% of the price`} is charged.`
      : "Same-day cancellation or no-show: free.",
  );
  return out;
}

export interface DetailSettings {
  serviceTitle: string;
  serviceSubtitle: string;
  serviceBlurb: string;
  exterior: string[];
  interior: string[];
  /** Price and hours of work for each kind of vehicle. */
  vehicles: Record<VehicleType, { priceCents: number; hours: number }>;
  laborRateCents: number;
  /** Worked out from `products` (never typed in). */
  suppliesPerVehicleCents: number;
  products: DetailProduct[];
  /** Added on top of what products cost (tax, shipping, waste), in percent. */
  materialMarkupPct: number;
  travelCents: number;
  addOns: DetailAddOn[];
  /** Discounts Apex can put on a quote (one per quote). */
  discounts: DetailDiscount[];
  cancellation: CancellationPolicy;
  /** Which days and start times clients can book after paying. */
  booking: BookingSettings;
  /** The Monthly plan offered once a detail is done. */
  monthly: MonthlyPlanSettings;
  /** Refer-a-friend amounts. */
  referral: ReferralSettings;
  /** People with their own booking link, and what they earn on a paid job. */
  affiliates: DetailAffiliate[];
  /** Percent of what the client paid, owed to the affiliate who sent them. */
  affiliatePct: number;
}

export const DEFAULT_SETTINGS: DetailSettings = {
  serviceTitle: "Complete Detail",
  serviceSubtitle: "Interior & Exterior",
  serviceBlurb:
    "A deep clean inside and out to restore, refresh, and protect your vehicle.",
  exterior: DEFAULT_EXTERIOR,
  interior: DEFAULT_INTERIOR,
  vehicles: {
    Sedan: { priceCents: 17500, hours: 2.5 },
    SUV: { priceCents: 20000, hours: 3 },
    Truck: { priceCents: 22500, hours: 3 },
    Van: { priceCents: 22500, hours: 3.5 },
    Other: { priceCents: 20000, hours: 3 },
  },
  laborRateCents: 2000,
  suppliesPerVehicleCents: 0,
  products: [],
  materialMarkupPct: 50,
  travelCents: 1500,
  addOns: DEFAULT_ADD_ONS,
  discounts: [],
  cancellation: DEFAULT_CANCELLATION,
  booking: DEFAULT_BOOKING,
  monthly: DEFAULT_MONTHLY,
  referral: DEFAULT_REFERRAL,
  affiliates: DEFAULT_AFFILIATES,
  affiliatePct: 4,
};

/** Saved settings over the defaults, so a missing field never breaks a quote. */
export function mergeSettings(raw: unknown): DetailSettings {
  const r = (
    raw && typeof raw === "object" ? raw : {}
  ) as Partial<DetailSettings>;
  const vehicles = { ...DEFAULT_SETTINGS.vehicles };
  for (const t of VEHICLE_TYPES) {
    const v = r.vehicles?.[t];
    if (v && Number.isFinite(v.priceCents) && Number.isFinite(v.hours))
      vehicles[t] = { priceCents: v.priceCents, hours: v.hours };
  }
  const num = (v: unknown, d: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d;
  const products: DetailProduct[] = (
    Array.isArray(r.products) ? r.products : []
  )
    .filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
    .map((p) => ({
      id: p.id,
      name: p.name,
      url: typeof p.url === "string" ? p.url : "",
      priceCents: num(p.priceCents, 0),
      size: num(p.size, 0),
      unit: typeof p.unit === "string" ? p.unit : "",
      perDetail: num(p.perDetail, 0),
    }));
  return withCosts({
    serviceTitle: r.serviceTitle || DEFAULT_SETTINGS.serviceTitle,
    serviceSubtitle: r.serviceSubtitle ?? DEFAULT_SETTINGS.serviceSubtitle,
    serviceBlurb: r.serviceBlurb ?? DEFAULT_SETTINGS.serviceBlurb,
    exterior: Array.isArray(r.exterior)
      ? r.exterior
      : DEFAULT_SETTINGS.exterior,
    interior: Array.isArray(r.interior)
      ? r.interior
      : DEFAULT_SETTINGS.interior,
    vehicles,
    laborRateCents: num(r.laborRateCents, DEFAULT_SETTINGS.laborRateCents),
    suppliesPerVehicleCents: 0,
    travelCents: num(r.travelCents, DEFAULT_SETTINGS.travelCents),
    products,
    materialMarkupPct: Math.min(
      500,
      num(r.materialMarkupPct, DEFAULT_SETTINGS.materialMarkupPct),
    ),
    addOns: (Array.isArray(r.addOns) ? r.addOns : DEFAULT_SETTINGS.addOns).map(
      (a) => {
        const d = DEFAULT_ADD_ONS.find((x) => x.key === a.key);
        return {
          ...a,
          minutes: num(
            a.minutes,
            a.minutes == null && !a.uses ? (d?.minutes ?? 0) : 0,
          ),
          uses: Array.isArray(a.uses)
            ? a.uses.filter(
                (u) =>
                  u &&
                  typeof u.productId === "string" &&
                  Number.isFinite(u.amount) &&
                  u.amount > 0,
              )
            : [],
        };
      },
    ),
    discounts: (Array.isArray(r.discounts) ? r.discounts : [])
      .filter(
        (d) => d && typeof d.key === "string" && typeof d.label === "string",
      )
      .map((d) => ({
        key: d.key,
        label: d.label,
        kind:
          d.kind === "dollars" ? ("dollars" as const) : ("percent" as const),
        amount: num(d.amount, 0),
      })),
    cancellation: {
      sameDayPct: Math.min(
        100,
        num(r.cancellation?.sameDayPct, DEFAULT_CANCELLATION.sameDayPct),
      ),
      lateHours: Math.min(
        168,
        num(r.cancellation?.lateHours, DEFAULT_CANCELLATION.lateHours),
      ),
      latePct: Math.min(
        100,
        num(r.cancellation?.latePct, DEFAULT_CANCELLATION.latePct),
      ),
    },
    booking: mergeBooking(r.booking),
    monthly: mergeMonthly(r.monthly),
    referral: mergeReferral(r.referral),
    affiliates: mergeAffiliates(r.affiliates),
    affiliatePct: Math.min(
      50,
      num(r.affiliatePct, DEFAULT_SETTINGS.affiliatePct),
    ),
  });
}

/** Supplies per vehicle and every add-on's cost, worked out from products + minutes. */
export function withCosts(s: DetailSettings): DetailSettings {
  return {
    ...s,
    suppliesPerVehicleCents: suppliesFromProducts(
      s.products,
      s.materialMarkupPct,
    ),
    addOns: s.addOns.map((a) => ({
      ...a,
      costCents: addOnCostFrom(
        a,
        s.products,
        s.laborRateCents,
        s.materialMarkupPct,
      ),
    })),
  };
}

function hoursLabel(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

/** What the settings predict this job costs: labor, supplies, gas. */
export function predictExpenses(
  s: DetailSettings,
  vehicles: DetailVehicle[],
): DetailExpense[] {
  if (vehicles.length === 0) return [];
  const hours = vehicles.reduce((sum, v) => sum + s.vehicles[v.type].hours, 0);
  const n = vehicles.length;
  return [
    {
      label: `Technician pay (${hoursLabel(hours)} hrs × ${shortMoney(s.laborRateCents)}/hr)`,
      cents: Math.round(hours * s.laborRateCents),
      auto: true,
    },
    {
      label:
        s.suppliesPerVehicleCents > 0
          ? `Supplies (${n} × ${shortMoney(s.suppliesPerVehicleCents)}${s.materialMarkupPct > 0 ? `, incl. ${s.materialMarkupPct}% markup` : ""})`
          : "Supplies (add your products in Settings)",
      cents: n * s.suppliesPerVehicleCents,
      auto: true,
    },
    { label: "Gas / travel", cents: s.travelCents, auto: true },
  ];
}

export function completionTime(
  s: DetailSettings,
  vehicles: DetailVehicle[],
): string {
  const h = Math.round(
    vehicles.reduce((sum, v) => sum + s.vehicles[v.type].hours, 0),
  );
  if (h <= 0) return "";
  return h <= 2 ? `${h} – ${h + 1} Hours` : `${h - 1} – ${h + 1} Hours`;
}

export interface QuotePrice {
  /** What the settings list these vehicles at. */
  listCents: number;
  /** What the client is charged: the list price, or more if that's what keeps 50%. */
  baseCents: number;
  raised: boolean;
}

/** The job's price: the settings price, raised just enough to keep 50% when the expenses call for it. */
export function quotePrice(
  s: DetailSettings,
  vehicles: DetailVehicle[],
  expenses: DetailExpense[],
  feeBps: number,
): QuotePrice {
  const listCents = vehicles.reduce(
    (sum, v) => sum + s.vehicles[v.type].priceCents,
    0,
  );
  if (listCents <= 0) return { listCents, baseCents: 0, raised: false };
  const pnl = servicePnl(listCents, expenses, feeBps);
  if (pnl.ok) return { listCents, baseCents: listCents, raised: false };
  return {
    listCents,
    baseCents: Math.max(listCents, pnl.priceFor50Cents),
    raised: true,
  };
}

/** Add-ons that don't keep 50%, so Settings can't be saved with them. */
export function settingsProblems(s: DetailSettings, feeBps: number): string[] {
  return s.addOns
    .filter((a) => a.label.trim() && a.cents > 0)
    .map((a) => ({ a, p: addOnPnl(a, feeBps) }))
    .filter(({ p }) => !p.ok)
    .map(
      ({ a, p }) =>
        `${a.label} keeps ${Math.round(p.margin * 100)}%. Raise it to ${shortMoney(p.priceFor50Cents)} or lower its cost.`,
    );
}

export interface DiscountedPrice {
  baseCents: number;
  discount: QuoteDiscount | null;
  /** The discount takes Apex under 50%. */
  tooBig: boolean;
  /** The most this job can take off and still keep 50%. */
  maxOffCents: number;
}

/** Apply one discount to the job's price and check it still keeps 50%. */
export function applyDiscount(
  beforeCents: number,
  d: DetailDiscount | null | undefined,
  expenses: DetailExpense[],
  feeBps: number,
): DiscountedPrice {
  const floor =
    beforeCents > 0
      ? servicePnl(beforeCents, expenses, feeBps).priceFor50Cents
      : 0;
  const maxOffCents = Math.max(0, beforeCents - floor);
  if (!d || beforeCents <= 0)
    return {
      baseCents: beforeCents,
      discount: null,
      tooBig: false,
      maxOffCents,
    };
  const cents = discountOff(d, beforeCents);
  const baseCents = beforeCents - cents;
  return {
    baseCents,
    discount: { ...d, beforeCents, cents },
    tooBig: cents > 0 && !servicePnl(baseCents, expenses, feeBps).ok,
    maxOffCents,
  };
}
