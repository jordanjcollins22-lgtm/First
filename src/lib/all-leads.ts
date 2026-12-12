/**
 * Every lead in one list (Jordan, Dec 1): the app's own clients and
 * bookings, Facebook ad leads, leads that texted in through HighLevel, and
 * HighLevel's open opportunities. The same person from two places is one
 * lead, matched by phone, email, HighLevel contact or app client.
 */

import { isTestLead } from "@/lib/am-home";
import type { LeadCall } from "@/lib/lead-calls";

export type LeadStage = "lost" | "new" | "visit" | "proposal" | "sold" | "done";

const STAGE_RANK: Record<LeadStage, number> = {
  lost: 0,
  new: 1,
  visit: 2,
  proposal: 3,
  sold: 4,
  done: 5,
};

export const STAGE_LABEL: Record<LeadStage, string> = {
  lost: "Said no",
  new: "New",
  visit: "Visit booked",
  proposal: "Proposal sent",
  sold: "Sold",
  done: "Job done",
};

export interface LeadBooking {
  /** ISO instant, or a YYYY-MM-DD day for a crew work day. */
  at: string;
  kind: "visit" | "work";
  what: string;
}

/** One sighting of a lead in one place. */
export interface LeadSignal {
  source: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  address?: string | null;
  ghlContactId?: string | null;
  customerId?: string | null;
  cameIn: string;
  stage?: LeadStage;
  /** Words from the source itself, such as HighLevel's pipeline stage. */
  note?: string | null;
  bookings?: LeadBooking[];
  href?: string | null;
  /** HighLevel, texted-in and ad sightings: the app's own jobs say more about where someone is. */
  weak?: boolean;
  /** The job is going on now. */
  working?: boolean;
  /** Paid in full. */
  paid?: boolean;
  /** Said they're happy: a good rating or approved the finished job. */
  happy?: boolean;
  /** Only carries calls to this person; not a sighting of a lead by itself. */
  callsOnly?: boolean;
  calls?: LeadCall[];
}

export interface Lead {
  key: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  cameIn: string;
  sources: string[];
  stage: LeadStage;
  notes: string[];
  /** The next booking from today on, or null. */
  next: LeadBooking | null;
  /** The most recent booking before today, when there is no next one. */
  last: LeadBooking | null;
  href: string | null;
  ghlContactId: string | null;
  customerId: string | null;
  working: boolean;
  paid: boolean;
  happy: boolean;
  /** Calls to them, newest first. */
  calls: LeadCall[];
}

/**
 * The whole journey (Jordan, Dec 1): from the moment someone enters our
 * system to the job finished and them happy.
 */
export const JOURNEY = [
  { key: "new", label: "New lead" },
  { key: "booked", label: "Visit booked" },
  { key: "visited", label: "Visited, to price" },
  { key: "proposal", label: "Proposal sent" },
  { key: "won", label: "Won, needs a crew day" },
  { key: "scheduled", label: "Crew day set" },
  { key: "working", label: "Job going on" },
  { key: "done", label: "Done, to collect" },
  { key: "paid", label: "Paid" },
  { key: "happy", label: "Happy" },
  { key: "lost", label: "Said no" },
] as const;
export type Journey = (typeof JOURNEY)[number]["key"];

export function journeyOf(l: Pick<Lead, "stage" | "next" | "last" | "working" | "paid" | "happy" | "calls">): Journey {
  if (l.stage === "lost") return "lost";
  if (l.stage === "done") return l.happy ? "happy" : l.paid ? "paid" : "done";
  if (l.stage === "sold") return l.working ? "working" : l.next?.kind === "work" ? "scheduled" : "won";
  if (l.calls[0]?.outcome === "not_interested") return "lost";
  if (l.stage === "proposal") return "proposal";
  if (l.next?.kind === "visit") return "booked";
  if (l.stage === "visit" || l.last?.kind === "visit") return "visited";
  return "new";
}

/** The last ten digits, so +1 (443) 555-0100 and 4435550100 match. */
export function phoneKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

const emailKey = (email: string | null | undefined) => {
  const e = (email ?? "").trim().toLowerCase();
  return e.includes("@") ? e : null;
};

function keysOf(s: LeadSignal): string[] {
  const keys: string[] = [];
  const p = phoneKey(s.phone);
  if (p) keys.push(`p:${p}`);
  const e = emailKey(s.email);
  if (e) keys.push(`e:${e}`);
  if (s.ghlContactId) keys.push(`g:${s.ghlContactId}`);
  if (s.customerId) keys.push(`c:${s.customerId}`);
  return keys;
}

/** "No name, (443) 602-8348" for someone we only have a number for. */
function nameless(phone: string | null, email: string | null): string {
  const p = phoneKey(phone);
  if (p) return `No name, (${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
  return email ? `No name, ${email}` : "No name";
}

/** The day a booking falls on in Maryland, for comparing with today. */
export function bookingDay(b: LeadBooking): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.at)) return b.at;
  return new Date(b.at).toLocaleDateString("en-CA", {
    timeZone: "America/New_York",
  });
}

/**
 * How soon a lead needs someone to act, smallest first (Jordan, Dec 1: the
 * ones that need the most action, soonest, at the top; no action at the
 * bottom). 0 a visit today or a call back due, 1 nobody has booked them yet, 2 a proposal is out
 * waiting on an answer, 3 a visit coming up, 4 sold with no crew day yet,
 * 5 sold and on the calendar or already done, 6 said no.
 */
export function actionRank(
  l: Pick<Lead, "stage" | "next" | "calls">,
  today: string,
): number {
  if (l.next && l.next.kind === "visit" && bookingDay(l.next) === today)
    return 0;
  const call = l.calls?.[0];
  const open = l.stage !== "sold" && l.stage !== "done" && l.stage !== "lost";
  if (open && call?.outcome === "not_interested") return 6;
  if (open && call?.callbackOn && call.callbackOn <= today) return 0;
  if (l.stage === "lost") return 6;
  if (l.stage === "done") return 5;
  if (l.stage === "sold") return l.next ? 5 : 4;
  if (l.stage === "proposal") return 2;
  if (l.next) return 3;
  return 1;
}

/**
 * Folds the signals into one lead per person, the ones that need action
 * soonest first (see actionRank).
 */
export function mergeLeads(signals: LeadSignal[], today: string): Lead[] {
  // Union-find over the shared keys.
  const parent = signals.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const owner = new Map<string, number>();
  signals.forEach((s, i) => {
    const keys = keysOf(s);
    if (keys.length === 0)
      keys.push(`n:${(s.name ?? "").trim().toLowerCase() || i}`);
    for (const k of keys) {
      const o = owner.get(k);
      if (o == null) owner.set(k, i);
      else parent[find(i)] = find(o);
    }
  });
  const groups = new Map<number, LeadSignal[]>();
  signals.forEach((s, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), s]);
  });

  const leads: Lead[] = [];
  for (const [root, all] of groups) {
    let group = all;
    const first = <T>(
      pick: (s: LeadSignal) => T | null | undefined,
    ): T | null => {
      for (const s of group) {
        const v = pick(s);
        if (v != null && v !== "") return v;
      }
      return null;
    };
    const calls = group
      .flatMap((s) => s.calls ?? [])
      .sort((a, b) => b.at.localeCompare(a.at));
    group = group.filter((s) => !s.callsOnly);
    if (group.length === 0) continue;
    // The app's own jobs say where someone is; a HighLevel or texted-in
    // sighting only counts when it's newer than all of them (a past client
    // asking for new work). Among those, a job still going wins over an old
    // one that's done or said no.
    const strong = group.filter((s) => !s.weak);
    const newestStrong = strong.map((s) => s.cameIn).sort().pop() ?? "";
    const counted = strong.length
      ? group.filter((s) => !s.weak || s.cameIn > newestStrong)
      : group;
    const going = counted.filter((s) => s.stage !== "done" && s.stage !== "lost");
    let stage: LeadStage = "new";
    let best = -1;
    for (const s of going.length ? going : counted) {
      const r = STAGE_RANK[s.stage ?? "new"];
      if (r > best) {
        best = r;
        stage = s.stage ?? "new";
      }
    }
    const seen = new Set<string>();
    const bookings: LeadBooking[] = [];
    for (const s of group)
      for (const b of s.bookings ?? []) {
        const k = `${b.kind}|${bookingDay(b)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        bookings.push(b);
      }
    bookings.sort((a, b) => a.at.localeCompare(b.at));
    const next = bookings.find((b) => bookingDay(b) >= today) ?? null;
    const last = next
      ? null
      : ([...bookings].reverse().find((b) => bookingDay(b) < today) ?? null);
    // A visit on the calendar is further along than a bare "new".
    if (next && next.kind === "visit" && STAGE_RANK[stage] < STAGE_RANK.visit)
      stage = "visit";
    leads.push({
      key: String(root),
      name:
        first((s) => s.name?.trim()) ??
        nameless(
          first((s) => s.phone),
          first((s) => s.email),
        ),
      phone: first((s) => s.phone),
      email: first((s) => s.email),
      address: first((s) => s.address),
      cameIn:
        group
          .map((s) => s.cameIn)
          .filter(Boolean)
          .sort()[0] ?? "",
      sources: [...new Set(group.map((s) => s.source))],
      stage,
      notes: [
        ...new Set(
          group.map((s) => s.note).filter((n): n is string => Boolean(n)),
        ),
      ],
      next,
      last,
      href: first((s) => s.href),
      ghlContactId: first((s) => s.ghlContactId),
      customerId: first((s) => s.customerId),
      working: group.some((s) => s.working),
      paid: group.some((s) => s.paid),
      happy: group.some((s) => s.happy),
      calls,
    });
  }
  return leads.sort((a, b) => {
    const r = actionRank(a, today) - actionRank(b, today);
    if (r) return r;
    // Within a group: the soonest booking first; else new leads newest first
    // (speed to lead) and proposals longest-waiting first.
    if (a.next && b.next) return a.next.at.localeCompare(b.next.at);
    if (a.stage === "proposal") return a.cameIn.localeCompare(b.cameIn);
    return b.cameIn.localeCompare(a.cameIn);
  });
}

type Row = Record<string, unknown>;
const str = (x: unknown) => (typeof x === "string" ? x : "");

const SOURCE_NAMES: Record<string, string> = {
  facebook: "Facebook ad",
  "facebook ad": "Facebook ad",
  "booked online": "Booked online",
  "booked by phone": "Booked by phone",
  quickbooks: "QuickBooks",
};
const sourceName = (raw: string) =>
  SOURCE_NAMES[raw.trim().toLowerCase()] ?? (raw.trim() || "In the app");

/** A job row (with property.customer joined) as a lead, or null for a test, business or cancelled one. */
export function jobSignal(j: Row): LeadSignal | null {
  const prop = (j.property as Row | null) ?? {};
  const c = (prop.customer as Row | null) ?? {};
  const name = str(c.name);
  const status = str(j.status);
  if (status === "cancelled" || j.cancelled_at) return null;
  if (["business", "subcontractor"].includes(str(c.contact_type))) return null;
  if (
    isTestLead({
      customerName: name,
      email: str(c.email) || null,
      jobName: str(j.name) || null,
    })
  )
    return null;
  const visitOn =
    Boolean(j.evaluation_date) &&
    !["cancelled", "no_show"].includes(str(j.evaluation_status));
  const stage: LeadStage = j.declined_at
    ? "lost"
    : status === "completed"
      ? "done"
      : ["approved", "in_progress"].includes(status)
        ? "sold"
        : status === "quoted"
          ? "proposal"
          : visitOn
            ? "visit"
            : "new";
  const bookings: LeadBooking[] = [];
  if (visitOn)
    bookings.push({
      at: str(j.evaluation_date),
      kind: "visit",
      what: "Site visit",
    });
  if (j.project_start_date && stage === "sold")
    bookings.push({
      at: str(j.project_start_date).slice(0, 10),
      kind: "work",
      what: str(j.name) || "Crew work day",
    });
  return {
    source: sourceName(str(c.source)),
    name,
    phone: str(c.phone) || null,
    email: str(c.email) || null,
    address: str(prop.address) || null,
    ghlContactId: str(c.ghl_contact_id) || null,
    customerId: str(c.id) || null,
    cameIn: str(j.created_at),
    stage,
    bookings,
    href: c.id ? `/clients/${str(c.id)}` : `/jobs/${str(j.id)}`,
    working: status === "in_progress",
    paid: j._paid === true,
    happy: j._happy === true,
  };
}

/** A lead that texted or called in through HighLevel and got an AI price. */
export function textInSignal(q: Row): LeadSignal {
  return {
    source: "Texted in",
    name: str(q.contact_name) || null,
    phone: str(q.phone) || null,
    email: null,
    address: str(q.address) || str(q.area) || null,
    ghlContactId: str(q.ghl_contact_id) || null,
    cameIn: str(q.created_at),
    stage: str(q.status) === "declined" ? "lost" : "new",
    href: `/lead/${str(q.token)}`,
    weak: true,
  };
}
