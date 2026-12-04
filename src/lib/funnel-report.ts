/**
 * Every booking funnel, page by page: how many people reached each page,
 * how many went on from it and how many stopped there. Shown on the owner's
 * Funnels page so the page where leads are lost is plain to see.
 *
 * Pure, so the counting is tested without a database. Each funnel is a chain
 * of pages, and each person (a booking visit, an estimate link, a proposal,
 * a sent link) is the time they first reached each page, or null.
 *
 * Reaching a later page counts as having got past the earlier ones, even when
 * the earlier one was never written down (a page that was not counted yet, a
 * link that lands part way in), so every funnel only ever narrows.
 */

export interface ChainPage {
  id: string;
  name: string;
  /** What the person does there, in a line. */
  what: string;
}

export interface ChainPerson {
  /** First time this person reached each page, in the chain's order (ms), or null. */
  reached: (number | null)[];
}

export interface ChainRow {
  page: ChainPage;
  /** Got to this page. */
  reached: number;
  /** Of those, went on to the next page. Null on the last page. */
  wentOn: number | null;
  /** Reached this page and went no further. */
  stopped: number;
  /** wentOn / reached, whole percent. */
  wentOnPct: number | null;
  /** reached / everyone who started, whole percent. */
  ofStartPct: number | null;
  /** Median minutes from reaching this page to reaching the next, where both times are known. */
  medianMinutes: number | null;
}

export interface Chain {
  rows: ChainRow[];
  started: number;
  finished: number;
  /** The page (not the last) that lost the most people, when anybody stopped. */
  worstPageId: string | null;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/** How far each person got: the last page reached, or -1 for nowhere. */
function furthest(person: ChainPerson): number {
  for (let i = person.reached.length - 1; i >= 0; i--) if (person.reached[i] != null) return i;
  return -1;
}

export function chainStats(pages: ChainPage[], people: ChainPerson[]): Chain {
  const far = people.map(furthest);
  const rows = pages.map((page, i): ChainRow => {
    const reached = far.filter((f) => f >= i).length;
    const last = i === pages.length - 1;
    const wentOn = last ? null : far.filter((f) => f >= i + 1).length;
    const minutes: number[] = [];
    if (!last) {
      for (const p of people) {
        const a = p.reached[i];
        const b = p.reached[i + 1];
        if (a != null && b != null && b >= a) minutes.push((b - a) / 60_000);
      }
    }
    return {
      page,
      reached,
      wentOn,
      stopped: reached - (wentOn ?? reached),
      wentOnPct: wentOn == null ? null : pct(wentOn, reached),
      ofStartPct: null,
      medianMinutes: median(minutes),
    };
  });
  const started = rows[0]?.reached ?? 0;
  for (const row of rows) row.ofStartPct = pct(row.reached, started);
  let worst: ChainRow | null = null;
  for (const row of rows.slice(0, -1)) if (row.stopped > 0 && (!worst || row.stopped > worst.stopped)) worst = row;
  return { rows, started, finished: rows[rows.length - 1]?.reached ?? 0, worstPageId: worst?.page.id ?? null };
}

// ---------------------------------------------------------------- booking

export type BookingStep =
  | "book_opened"
  | "details_shown"
  | "lead"
  | "map_opened"
  | "map_tapped"
  | "map_sent"
  | "estimate_viewed"
  | "pay_started"
  | "paid"
  | "schedule_viewed"
  | "visit_booked";

export interface StepEvent {
  step: BookingStep;
  visitId: string | null;
  jobId: string | null;
  at: string;
}

/** The booking page, from the address to the first day. */
export const BOOKING_PAGES: (ChainPage & { steps: BookingStep[] })[] = [
  { id: "address", name: "Address", what: "Opens the booking page and puts in the address.", steps: ["book_opened"] },
  { id: "details", name: "Your details", what: "Name, email and phone.", steps: ["details_shown"] },
  { id: "map", name: "Map", what: "Taps the spots they want done.", steps: ["lead", "map_opened"] },
  { id: "estimate", name: "Estimate", what: "Sees the price.", steps: ["map_sent", "estimate_viewed"] },
  { id: "checkout", name: "Card payment", what: "Stripe's card page.", steps: ["pay_started"] },
  { id: "paid", name: "Paid", what: "The money landed.", steps: ["paid", "schedule_viewed", "visit_booked"] },
];

/** An estimate link the team sent (a job made by us, not on the booking page). */
export const ESTIMATE_LINK_PAGES: (ChainPage & { steps: BookingStep[] })[] = [
  { id: "map", name: "Map opened", what: "Opens the link we sent.", steps: ["map_opened"] },
  { id: "tapped", name: "Tapped a spot", what: "Taps at least one spot on the map.", steps: ["map_tapped"] },
  { id: "estimate", name: "Estimate", what: "Sends the map and sees the price.", steps: ["map_sent", "estimate_viewed"] },
  { id: "checkout", name: "Card payment", what: "Stripe's card page.", steps: ["pay_started"] },
  { id: "paid", name: "Paid", what: "The money landed.", steps: ["paid", "schedule_viewed", "visit_booked"] },
];

function firstTimes(pages: { steps: BookingStep[] }[], times: Map<BookingStep, number>): (number | null)[] {
  return pages.map((page) => {
    let best: number | null = null;
    for (const s of page.steps) {
      const t = times.get(s);
      if (t != null && (best == null || t < best)) best = t;
    }
    return best;
  });
}

export interface BookingVisit {
  id: string;
  at: string;
  /** The sent link's code (booking_visits.referral_code). */
  linkCode: string | null;
  /** The affiliate's own slug (booking_visits.link_ref). */
  affiliateSlug: string | null;
}

export type BookingSource = "sent_link" | "personal_link" | "direct";

export const SOURCE_LABEL: Record<BookingSource, string> = {
  sent_link: "A link we sent or posted",
  personal_link: "Someone's personal link",
  direct: "Straight to the site",
};

export interface BookingPerson extends ChainPerson {
  visitId: string;
  jobId: string | null;
  source: BookingSource;
  linkCode: string | null;
}

/**
 * The people who came through the booking page. A person is their booking
 * visit, followed to their job by the "lead" step, which carries both.
 */
export function bookingPeople(visits: BookingVisit[], events: StepEvent[]): BookingPerson[] {
  const jobOfVisit = new Map<string, string>();
  for (const e of events) if (e.step === "lead" && e.visitId && e.jobId) jobOfVisit.set(e.visitId, e.jobId);
  const byVisit = new Map<string, Map<BookingStep, number>>();
  const byJob = new Map<string, Map<BookingStep, number>>();
  const note = (map: Map<string, Map<BookingStep, number>>, key: string, step: BookingStep, at: number) => {
    const times = map.get(key) ?? new Map<BookingStep, number>();
    const seen = times.get(step);
    if (seen == null || at < seen) times.set(step, at);
    map.set(key, times);
  };
  for (const e of events) {
    const at = Date.parse(e.at);
    if (Number.isNaN(at)) continue;
    if (e.jobId) note(byJob, e.jobId, e.step, at);
    else if (e.visitId) note(byVisit, e.visitId, e.step, at);
  }
  return visits.map((v) => {
    const times = new Map<BookingStep, number>(byVisit.get(v.id) ?? []);
    const opened = Date.parse(v.at);
    if (!Number.isNaN(opened)) times.set("book_opened", opened);
    const jobId = jobOfVisit.get(v.id) ?? null;
    if (jobId) for (const [step, at] of byJob.get(jobId) ?? []) if (!times.has(step) || at < times.get(step)!) times.set(step, at);
    const source: BookingSource = v.linkCode ? "sent_link" : v.affiliateSlug ? "personal_link" : "direct";
    return { visitId: v.id, jobId, source, linkCode: v.linkCode, reached: firstTimes(BOOKING_PAGES, times) };
  });
}

/**
 * Estimate links the team sent: every job that opened its map without having
 * come through the booking page. Jobs from the booking page are left out, so
 * nobody is counted in both.
 */
export function estimateLinkPeople(events: StepEvent[], bookedJobIds: Set<string>): ChainPerson[] {
  const fromBooking = new Set(bookedJobIds);
  for (const e of events) if (e.step === "lead" && e.jobId) fromBooking.add(e.jobId);
  const byJob = new Map<string, Map<BookingStep, number>>();
  for (const e of events) {
    if (!e.jobId || fromBooking.has(e.jobId)) continue;
    const at = Date.parse(e.at);
    if (Number.isNaN(at)) continue;
    const times = byJob.get(e.jobId) ?? new Map<BookingStep, number>();
    const seen = times.get(e.step);
    if (seen == null || at < seen) times.set(e.step, at);
    byJob.set(e.jobId, times);
  }
  return [...byJob.values()].filter((t) => t.has("map_opened")).map((t) => ({ reached: firstTimes(ESTIMATE_LINK_PAGES, t) }));
}

// ---------------------------------------------------------------- proposals

export const PROPOSAL_PAGES: ChainPage[] = [
  { id: "sent", name: "Sent", what: "The proposal link went to the client." },
  { id: "opened", name: "Opened", what: "The client opened the link." },
  { id: "price", name: "Saw the price", what: "Scrolled down to the price." },
  { id: "accepted", name: "Accepted", what: "Pressed accept." },
  { id: "pay_chosen", name: "Picked how to pay", what: "Card, pay over time or check." },
  { id: "paid", name: "Paid online", what: "Card or pay over time through the link. Checks aren't counted here." },
];

/** The proposal's sections, top to bottom, as the page tracks them. */
export const PROPOSAL_SECTIONS: { id: string; name: string }[] = [
  { id: "property-map", name: "Property map" },
  { id: "renderings", name: "Pictures" },
  { id: "scope", name: "Scope of work" },
  { id: "price", name: "Price" },
  { id: "addons", name: "Add-ons" },
  { id: "questions", name: "Questions" },
  { id: "settling-in", name: "Settling in" },
  { id: "terms", name: "Terms" },
  { id: "message", name: "Message box" },
];

export interface ProposalRow {
  id: string;
  status: string | null;
  sentAt: string | null;
  respondedAt: string | null;
  paymentPathAt: string | null;
  paidAt: string | null;
}

export interface ProposalSectionEvent {
  proposalId: string;
  kind: string;
  target: string;
  seconds: number | null;
  at: string;
}

export interface ProposalFunnel {
  chain: Chain;
  declined: number;
  /** Of the proposals opened: how many reached each section, and the median seconds spent on it. */
  sections: { id: string; name: string; reached: number; pctOfOpened: number | null; medianSeconds: number | null }[];
}

const ms = (s: string | null | undefined) => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};

export function proposalFunnel(
  proposals: ProposalRow[],
  firstViewAt: Map<string, string>,
  events: ProposalSectionEvent[]
): ProposalFunnel {
  const priceAt = new Map<string, number>();
  const secSeen = new Map<string, Set<string>>();
  const secSeconds = new Map<string, Map<string, number>>();
  const ids = new Set(proposals.map((p) => p.id));
  for (const e of events) {
    if (!ids.has(e.proposalId) || e.kind !== "section") continue;
    const at = ms(e.at);
    if (e.target === "price" && at != null && (!priceAt.has(e.proposalId) || at < priceAt.get(e.proposalId)!)) priceAt.set(e.proposalId, at);
    const seen = secSeen.get(e.target) ?? new Set<string>();
    seen.add(e.proposalId);
    secSeen.set(e.target, seen);
    const secs = secSeconds.get(e.target) ?? new Map<string, number>();
    secs.set(e.proposalId, (secs.get(e.proposalId) ?? 0) + Math.max(0, Number(e.seconds) || 0));
    secSeconds.set(e.target, secs);
  }
  const people: ChainPerson[] = proposals.map((p) => {
    const accepted = p.status === "accepted" || p.paymentPathAt != null || p.paidAt != null;
    return {
      reached: [
        ms(p.sentAt),
        ms(firstViewAt.get(p.id)),
        priceAt.get(p.id) ?? null,
        accepted ? ms(p.respondedAt) ?? ms(p.paymentPathAt) ?? ms(p.paidAt) ?? 0 : null,
        ms(p.paymentPathAt),
        ms(p.paidAt),
      ],
    };
  });
  // A proposal with no sent time that was still opened counts as sent.
  for (const person of people) if (person.reached[0] == null && furthest(person) > 0) person.reached[0] = person.reached.find((t) => t != null) ?? 0;
  const chain = chainStats(PROPOSAL_PAGES, people);
  const opened = chain.rows[1]?.reached ?? 0;
  return {
    chain,
    declined: proposals.filter((p) => p.status === "declined").length,
    sections: PROPOSAL_SECTIONS.map((s) => {
      const reached = secSeen.get(s.id)?.size ?? 0;
      return {
        ...s,
        reached,
        pctOfOpened: pct(reached, opened),
        medianSeconds: median([...(secSeconds.get(s.id)?.values() ?? [])]),
      };
    }).filter((s) => s.reached > 0),
  };
}

// ---------------------------------------------------------------- sent links

export const LINK_PAGES: ChainPage[] = [
  { id: "sent", name: "Link sent", what: "Posted, commented or texted." },
  { id: "clicked", name: "Clicked", what: "Somebody opened it (crawlers not counted)." },
  { id: "booking", name: "Booking page", what: "The booking page loaded for them." },
  { id: "details", name: "Gave their details", what: "Name, email and phone sent: a lead." },
  { id: "paid", name: "Paid", what: "The money landed." },
];

export interface OutreachLink {
  id: string;
  code: string;
  senderName: string;
  kind: string | null;
  platform: string | null;
  createdAt: string;
  firstClickAt: string | null;
}

export interface LinkFunnel {
  chain: Chain;
  /** One line per group (who sent it, or where it went): links, clicked, leads, paid. */
  bySender: LinkGroup[];
  byKind: LinkGroup[];
}

export interface LinkGroup {
  label: string;
  links: number;
  clicked: number;
  leads: number;
  paid: number;
}

const KIND_LABEL: Record<string, string> = {
  comment: "Comments",
  post: "Posts",
  dm: "Direct messages",
  flyer: "Flyers",
  sign: "Signs",
  other: "Other",
};

const PLATFORM_LABEL: Record<string, string> = { facebook: "Facebook", nextdoor: "Nextdoor", instagram: "Instagram" };

export function linkFunnel(links: OutreachLink[], clickAt: Map<string, string>, people: BookingPerson[]): LinkFunnel {
  const byCode = new Map<string, BookingPerson[]>();
  for (const p of people) if (p.linkCode) byCode.set(p.linkCode, [...(byCode.get(p.linkCode) ?? []), p]);
  const earliest = (list: BookingPerson[], page: number) => {
    let best: number | null = null;
    for (const p of list) {
      const far = furthest(p);
      if (far < page) continue;
      const t = p.reached[page] ?? p.reached.find((x) => x != null) ?? null;
      if (t != null && (best == null || t < best)) best = t;
    }
    return best;
  };
  const rows = links.map((l) => {
    const visits = byCode.get(l.code) ?? [];
    const booking = earliest(visits, 0);
    const lead = earliest(visits, 2); // reached the map: details were sent
    const paid = earliest(visits, BOOKING_PAGES.length - 1);
    const clicked = ms(clickAt.get(l.id)) ?? ms(l.firstClickAt);
    return { link: l, person: { reached: [ms(l.createdAt), clicked, booking, lead, paid] } as ChainPerson };
  });
  const group = (labelOf: (l: OutreachLink) => string): LinkGroup[] => {
    const groups = new Map<string, LinkGroup>();
    for (const { link, person } of rows) {
      const label = labelOf(link);
      const g = groups.get(label) ?? { label, links: 0, clicked: 0, leads: 0, paid: 0 };
      const far = furthest(person);
      g.links += 1;
      if (far >= 1) g.clicked += 1;
      if (far >= 3) g.leads += 1;
      if (far >= 4) g.paid += 1;
      groups.set(label, g);
    }
    return [...groups.values()].sort((a, b) => b.links - a.links || a.label.localeCompare(b.label));
  };
  return {
    chain: chainStats(LINK_PAGES, rows.map((r) => r.person)),
    bySender: group((l) => l.senderName),
    byKind: group((l) => {
      const kind = KIND_LABEL[l.kind ?? "other"] ?? "Other";
      const platform = l.platform ? PLATFORM_LABEL[l.platform] : null;
      return platform ? `${kind} on ${platform}` : kind;
    }),
  };
}

/** Booking page people, grouped by where they came from. */
export function bookingBySource(people: BookingPerson[]): { source: BookingSource; label: string; opened: number; leads: number; paid: number }[] {
  const order: BookingSource[] = ["sent_link", "personal_link", "direct"];
  return order
    .map((source) => {
      const list = people.filter((p) => p.source === source);
      const far = list.map(furthest);
      return {
        source,
        label: SOURCE_LABEL[source],
        opened: list.length,
        leads: far.filter((f) => f >= 2).length,
        paid: far.filter((f) => f >= BOOKING_PAGES.length - 1).length,
      };
    })
    .filter((s) => s.opened > 0);
}
