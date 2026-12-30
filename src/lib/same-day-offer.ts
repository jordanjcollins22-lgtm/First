/**
 * The same-day booking bonus on proposals.
 *
 * A client who accepts and pays on the same day the proposal reaches them
 * (the business's calendar day, Eastern time) gets 10% off and one free
 * salting treatment this winter. At midnight the offer ends and the page
 * goes back to the full price.
 *
 * Only proposals sent from SAME_DAY_OFFER_START on carry it: the ones
 * already out were sent at their price and stay at it.
 *
 * How it is kept: accepting while the offer is live takes the 10% off the
 * proposal's discount_amount (so the invoice, the pay page and every report
 * read the lower price with no change of their own) and writes a record
 * under options.sameDay. If the money has not started moving by midnight,
 * or they choose cash or check, the record is dropped and the 10% goes back
 * on. A record that is not dropped once the proposal is paid is the free
 * salting owed: the account manager sees it on the client's file and on
 * their home screen until it is marked used (saltingUsedAt).
 *
 * Pure, so it is tested without a database.
 */

import { dateKeyIn, zonedToUtc } from "@/lib/time-zone";

/** Proposals sent before this went out at their price, with no offer. */
export const SAME_DAY_OFFER_START = "2026-12-06T13:15:00Z";
export const SAME_DAY_PERCENT = 10;
export const SAME_DAY_FREE_SALTINGS = 1;
/** What one driveway-and-walks salting costs on its own, for the "worth" line. */
export const FREE_SALTING_VALUE_CENTS = 9000;

export interface SameDayRecord {
  percent: number;
  /** What came off, in cents. Put back if the offer is dropped. */
  discountCents: number;
  freeSaltings: number;
  acceptedAt: string;
  /** Midnight Eastern at the end of the day the proposal was sent. */
  endsAt: string;
  /** The discount reason before ours, so dropping restores it exactly. */
  previousReason: string | null;
  /** pending: taken, waiting on the money. dropped: they did not pay that day. */
  status: "pending" | "dropped";
  droppedAt?: string;
  droppedWhy?: "midnight" | "cash_check";
  /** When the free salting was done (or used up). Owed until then. */
  saltingUsedAt?: string;
}

/** The day after a "YYYY-MM-DD" key. */
function nextDayKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}

/** Midnight Eastern at the end of the day this instant falls on. */
export function endOfBusinessDay(at: Date): Date {
  return zonedToUtc(nextDayKey(dateKeyIn(at)), "00:00");
}

/** When the offer on a proposal sent at this moment ends, or null if it never had one. */
export function offerEndsAt(sentAt: string | null | undefined): Date | null {
  if (!sentAt) return null;
  const sent = new Date(sentAt);
  if (Number.isNaN(sent.getTime()) || sent.getTime() < Date.parse(SAME_DAY_OFFER_START)) return null;
  return endOfBusinessDay(sent);
}

/** The record on a proposal's options, or null. Anything malformed is null. */
export function readSameDay(rawOptions: unknown): SameDayRecord | null {
  if (!rawOptions || typeof rawOptions !== "object") return null;
  const r = (rawOptions as { sameDay?: unknown }).sameDay;
  if (!r || typeof r !== "object") return null;
  const s = r as Record<string, unknown>;
  const cents = Number(s.discountCents);
  if (!Number.isFinite(cents) || cents < 0) return null;
  if (s.status !== "pending" && s.status !== "dropped") return null;
  return {
    percent: Number(s.percent) || SAME_DAY_PERCENT,
    discountCents: Math.round(cents),
    // 0 is kept: an offer taken on a proposal with the salting switched off.
    freeSaltings: s.freeSaltings === 0 ? 0 : Number(s.freeSaltings) || SAME_DAY_FREE_SALTINGS,
    acceptedAt: typeof s.acceptedAt === "string" ? s.acceptedAt : "",
    endsAt: typeof s.endsAt === "string" ? s.endsAt : "",
    previousReason: typeof s.previousReason === "string" ? s.previousReason : null,
    status: s.status,
    ...(typeof s.droppedAt === "string" ? { droppedAt: s.droppedAt } : {}),
    ...(s.droppedWhy === "midnight" || s.droppedWhy === "cash_check" ? { droppedWhy: s.droppedWhy } : {}),
    ...(typeof s.saltingUsedAt === "string" ? { saltingUsedAt: s.saltingUsedAt } : {}),
  };
}

export function withSameDay(rawOptions: unknown, record: SameDayRecord): Record<string, unknown> {
  const base = rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions) ? (rawOptions as Record<string, unknown>) : {};
  return { ...base, sameDay: record };
}

/**
 * Whether a client looking at this proposal right now can still get the
 * offer by accepting. Not once it is answered, and not after midnight.
 */
export function offerLive(
  proposal: { status: string; sent_at?: string | null; options?: unknown },
  now: Date
): { endsAt: Date } | null {
  if (proposal.status !== "sent") return null;
  if (noSameDay(proposal.options)) return null;
  if (readSameDay(proposal.options)) return null;
  const endsAt = offerEndsAt(proposal.sent_at);
  if (!endsAt || now.getTime() >= endsAt.getTime()) return null;
  return { endsAt };
}

/**
 * Whether the free salting is switched off on this proposal
 * (options.noFreeSalting), for work outside the salting area such as a
 * subcontracted job in Elkton. The 10% still stands; only the salting goes.
 */
export function noFreeSalting(rawOptions: unknown): boolean {
  return Boolean(rawOptions && typeof rawOptions === "object" && (rawOptions as { noFreeSalting?: unknown }).noFreeSalting === true);
}

/**
 * Whether the same-day deal is switched off on this proposal
 * (options.noSameDay), for one that already carries another discount, such
 * as a slow-season pre-book price. Only one discount per proposal (Jordan,
 * Dec 13), so the page shows no same-day offer and accepting takes none.
 */
export function noSameDay(rawOptions: unknown): boolean {
  return Boolean(rawOptions && typeof rawOptions === "object" && (rawOptions as { noSameDay?: unknown }).noSameDay === true);
}

/** 10% of what they would pay, in cents. */
export function sameDayDiscountCents(owedCents: number): number {
  return Math.max(0, Math.round((owedCents * SAME_DAY_PERCENT) / 100));
}

/** What the reason on the price card reads once the 10% is on. */
export function sameDayReason(previous: string | null): string {
  const ours = `${SAME_DAY_PERCENT}% off for booking the same day`;
  return previous?.trim() ? `${previous.trim()}, plus ${ours}` : ours;
}

/** The record written when they accept while the offer is live. */
export function takeOffer(input: { owedCents: number; previousReason: string | null; endsAt: Date; now: Date; noSalting?: boolean }): SameDayRecord {
  return {
    percent: SAME_DAY_PERCENT,
    discountCents: sameDayDiscountCents(input.owedCents),
    freeSaltings: input.noSalting ? 0 : SAME_DAY_FREE_SALTINGS,
    acceptedAt: input.now.toISOString(),
    endsAt: input.endsAt.toISOString(),
    previousReason: input.previousReason,
    status: "pending",
  };
}

/** A pending record whose day is over: the money did not start moving in time. */
export function isOverdue(record: SameDayRecord | null, now: Date): boolean {
  if (!record || record.status !== "pending") return false;
  const ends = Date.parse(record.endsAt);
  return Number.isFinite(ends) && now.getTime() >= ends;
}

/** The discount and reason once the offer is dropped, and the record that says so. */
export function dropOffer(
  record: SameDayRecord,
  discountAmount: number,
  why: "midnight" | "cash_check",
  now: Date
): { discountAmount: number; reason: string | null; record: SameDayRecord } {
  return {
    discountAmount: Math.max(0, Math.round((discountAmount * 100 - record.discountCents)) / 100),
    reason: record.previousReason,
    record: { ...record, status: "dropped", droppedAt: now.toISOString(), droppedWhy: why },
  };
}

/** Whether the free salting is owed: the offer was kept and the job is paid. */
export function freeSaltingOwed(record: SameDayRecord | null, paid: boolean): boolean {
  return Boolean(record && record.status === "pending" && paid && record.freeSaltings > 0 && !record.saltingUsedAt);
}

/** "3h 12m 05s" to the end, for the countdown. Empty once it is over. */
export function countdown(endsAtMs: number, nowMs: number): string {
  const left = Math.max(0, Math.floor((endsAtMs - nowMs) / 1000));
  if (left === 0) return "";
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}h ${pad(m)}m ${pad(s)}s` : `${m}m ${pad(s)}s`;
}

// ---------------------------------------------------------------------------
// The price bump that pays for the 10% (Jordan, Dec 6: "raise price by 10% so
// that we don't lose money on the discount"). Applied once, when a proposal
// is approved to go out: every price becomes old / 0.9, rounded up to $5, so the
// same-day price lands back on what it was priced at and anyone who books
// later pays the higher one. Marked in options.sameDayMarkup so it is never
// applied twice, and skipped on a proposal someone already raised by hand
// (the same mark).
// ---------------------------------------------------------------------------

export interface SameDayMarkup {
  percent: number;
  appliedAt: string;
  /** The total before the bump, in dollars. */
  fromTotal: number;
}

/** One price, bumped: old / 0.9, rounded up to $5. Zero or less stays as it is. */
export function markUpCents(cents: number): number {
  if (!Number.isFinite(cents) || cents <= 0) return cents;
  // Rounded up, so 10% off never lands below the old price.
  return Math.ceil(cents / (1 - SAME_DAY_PERCENT / 100) / 500 - 1e-9) * 500;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const bumpPrice = <T extends Obj>(o: T, key = "priceCents"): T =>
  typeof o[key] === "number" ? { ...o, [key]: markUpCents(o[key] as number) } : o;

/**
 * Every price on a proposal bumped for the same-day offer: the areas, the
 * total, packages and add-ons. Null when it was already done.
 */
export function markUpProposal(
  proposal: { total_cost: number | null; scope_snapshot: unknown; options: unknown },
  now: Date
): { total_cost: number | null; scope_snapshot: unknown; options: Obj } | null {
  const options: Obj = isObj(proposal.options) ? { ...proposal.options } : {};
  if (options.sameDayMarkup) return null;

  const zones = Array.isArray(proposal.scope_snapshot) ? (proposal.scope_snapshot as unknown[]) : [];
  const oldZoneSum = zones.reduce<number>((s, z) => s + (isObj(z) && typeof z.priceCents === "number" ? z.priceCents : 0), 0);
  const newZones = zones.map((z) => (isObj(z) ? bumpPrice(z) : z));
  const newZoneSum = newZones.reduce<number>((s, z) => s + (isObj(z) && typeof z.priceCents === "number" ? z.priceCents : 0), 0);

  const oldTotalCents = proposal.total_cost == null ? null : Math.round(Number(proposal.total_cost) * 100);
  // A total that is the sum of its areas stays the sum, so the lines add up.
  const newTotalCents =
    oldTotalCents == null ? null : oldZoneSum > 0 && Math.abs(oldZoneSum - oldTotalCents) < 1 ? newZoneSum : markUpCents(oldTotalCents);

  if (Array.isArray(options.options)) {
    options.options = (options.options as unknown[]).map((o) =>
      isObj(o)
        ? {
            ...bumpPrice(o, "totalCents"),
            ...(Array.isArray(o.areas) ? { areas: (o.areas as unknown[]).map((a) => (isObj(a) ? bumpPrice(a) : a)) } : {}),
          }
        : o
    );
  }
  if (Array.isArray(options.addons)) {
    options.addons = (options.addons as unknown[]).map((a) => {
      if (!isObj(a)) return a;
      if (Array.isArray(a.areas)) {
        const areas = (a.areas as unknown[]).map((x) => (isObj(x) ? bumpPrice(x) : x));
        const sum = areas.reduce<number>((s, x) => s + (isObj(x) && typeof x.priceCents === "number" ? x.priceCents : 0), 0);
        // The prices before the bump stay as the standard the next proposal
        // starts from, or every proposal would be bumped on top of the last.
        return { ...a, areas, priceCents: sum, areasBeforeBump: a.areas };
      }
      return bumpPrice(a);
    });
  }
  const mark: SameDayMarkup = { percent: SAME_DAY_PERCENT, appliedAt: now.toISOString(), fromTotal: proposal.total_cost == null ? 0 : Number(proposal.total_cost) };
  options.sameDayMarkup = mark;

  return { total_cost: newTotalCents == null ? null : newTotalCents / 100, scope_snapshot: newZones, options };
}

/** Whether a proposal's prices were already bumped for the same-day offer. */
export function readSameDayMarkup(rawOptions: unknown): boolean {
  return isObj(rawOptions) && Boolean(rawOptions.sameDayMarkup);
}
