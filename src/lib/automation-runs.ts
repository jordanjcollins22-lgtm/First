/**
 * Every automation the business runs, and everyone who went through each
 * one: which steps they reached, when, and where it stopped. The owner's
 * Automations page (/admin/automations) is drawn from these shapes.
 *
 * Pure: the rows come in from lib/data/automation-runs.ts, so the rules for
 * what counts as a step, a failure or a broken automation are tested here
 * without a database.
 */

export type StepState = "done" | "failed" | "skipped";

export interface PassStep {
  label: string;
  at: string | null;
  state: StepState;
  /** Plain words: what was sent, why it was skipped, what went wrong. */
  note?: string;
}

export interface Passer {
  key: string;
  name: string;
  /** When they came into it. */
  startedAt: string;
  /** Only the steps they reached, in the automation's order. */
  steps: PassStep[];
  /** Where tapping their name goes, when there is a page for them. */
  href?: string;
  /** A page visitor who never left a name. */
  anonymous?: boolean;
  test?: boolean;
}

export type FlowStatus = "on" | "failing" | "off" | "setup" | "outside";

export type FlowGroup = "Hiring" | "Leads" | "Clients" | "Money" | "Team alerts" | "Behind the scenes" | "In HighLevel" | "Switched off";

export const GROUP_ORDER: FlowGroup[] = ["Hiring", "Leads", "Clients", "Money", "Team alerts", "Behind the scenes", "In HighLevel", "Switched off"];

export interface Flow {
  id: string;
  name: string;
  group: FlowGroup;
  /** One sentence: what starts it and what it does. */
  what: string;
  /** Every step, in order. */
  steps: string[];
  status: FlowStatus;
  /** Why it is off, failing or waiting on setup. */
  statusNote?: string;
  /** Null when this automation keeps no list of people. */
  people: Passer[] | null;
  /** Said where the people would be, when there are none to show. */
  peopleNote?: string;
}

export const STATUS_LABEL: Record<FlowStatus, string> = {
  on: "On",
  failing: "Failing",
  off: "Off",
  setup: "Needs setup",
  outside: "HighLevel",
};

const MINUTE = 60_000;

/** The time anything happened to them last. */
export function lastAt(p: Passer): string {
  let last = p.startedAt;
  for (const s of p.steps) if (s.at && s.at > last) last = s.at;
  return last;
}

/** The furthest step they reached, and how it went. */
export function furthest(p: Passer): PassStep | null {
  return p.steps.length ? p.steps[p.steps.length - 1] : null;
}

/** Whether anything went wrong for this person. */
export function hasFailure(p: Passer): boolean {
  return p.steps.some((s) => s.state === "failed");
}

/**
 * Failing when the newest five people (tests aside) all hit a failed step:
 * an automation that broke recently, not one that had one bad day long ago.
 */
export function flowStatus(base: FlowStatus, people: Passer[] | null, statusNote?: string): { status: FlowStatus; statusNote?: string } {
  if (base !== "on" || !people) return { status: base, statusNote };
  const real = people.filter((p) => !p.test).sort((a, b) => (lastAt(b) > lastAt(a) ? 1 : -1));
  const newest = real.slice(0, 5);
  if (newest.length >= 2 && newest.every(hasFailure)) {
    // The reason most of them share, not whichever came last.
    const tally = new Map<string, number>();
    for (const p of newest) {
      const note = p.steps.find((s) => s.state === "failed")?.note;
      if (note) tally.set(note, (tally.get(note) ?? 0) + 1);
    }
    const why = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { status: "failing", statusNote: why ? `The last ${newest.length} all failed: ${why}` : `The last ${newest.length} all failed.` };
  }
  return { status: base, statusNote };
}

/** How many people reached each step, and how many of those failed there. */
export function stepCounts(flow: Flow): { label: string; reached: number; failed: number; skipped: number }[] {
  const people = flow.people ?? [];
  return flow.steps.map((label) => {
    let reached = 0;
    let failed = 0;
    let skipped = 0;
    for (const p of people) {
      const s = p.steps.find((x) => x.label === label);
      if (!s) continue;
      if (s.state === "done") reached++;
      else if (s.state === "failed") failed++;
      else skipped++;
    }
    return { label, reached, failed, skipped };
  });
}

/** Their steps, put in the automation's order, unknown ones last. */
export function ordered(steps: PassStep[], order: string[]): PassStep[] {
  const rank = (l: string) => {
    const i = order.indexOf(l);
    return i < 0 ? order.length : i;
  };
  return [...steps].sort((a, b) => rank(a.label) - rank(b.label) || String(a.at).localeCompare(String(b.at)));
}

/** The plain-words reason for a skipped or failed automated message. */
export function plainReason(reason: string | null | undefined): string | undefined {
  if (!reason) return undefined;
  const r = reason.trim();
  const known: Record<string, string> = {
    not_approved_in_time: "Waited for a yes that never came",
    no_provider: "No text or email service was connected",
    do_not_contact: "Client is marked do-not-contact",
    declined: "Turned down in approvals",
    moot: "Not needed any more (they already answered)",
    stale: "Too late to send by the time it ran",
    no_email: "No email address",
    no_phone: "No phone number",
    revoked: "Client said stop",
  };
  if (known[r]) return known[r];
  if (/^not approved in time\.?$/i.test(r)) return known.not_approved_in_time;
  if (/^declined by /i.test(r)) return `Turned down (${r.replace(/^declined by /i, "").replace(/\.$/, "")})`;
  if (/no text provider/i.test(r)) return "No texting service connected (Twilio keys missing)";
  if (/credit balance is too low/i.test(r)) return "AI pricing is out of credit (Anthropic account needs topping up)";
  if (/rate.?limit|429/i.test(r)) return "Too many at once, the service said slow down";
  if (/401|403|unauthori[sz]ed|forbidden/i.test(r)) return "A sign-in to another service stopped working";
  // Long technical errors are cut to something readable.
  return r.replace(/\s+/g, " ").slice(0, 140);
}

/** A row's time is inside the window. */
export function inWindow(at: string | null | undefined, since: Date | null): boolean {
  if (!at) return false;
  return !since || new Date(at) >= since;
}

/** The window a page asks for: 7, 30 or 90 days, or everything. */
export function windowFor(days: string | undefined, now: Date): { days: number | null; since: Date | null } {
  const n = days === "all" ? null : [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  return { days: n, since: n ? new Date(now.getTime() - n * 24 * 60 * MINUTE) : null };
}

// ---------------------------------------------------------------- hiring

export interface InviteRow {
  id: string;
  name: string | null;
  position: string | null;
  status: string | null;
  detail: string | null;
  created_at: string;
  applicant_id: string | null;
  reminded_at: string | null;
}

export interface ApplicantRow {
  id: string;
  name: string | null;
  position: string | null;
  stage: string | null;
  source: string | null;
  created_at: string;
  video_submitted_at: string | null;
  reviewed_at: string | null;
  interview_at: string | null;
  decided_at: string | null;
}

export interface ApplicantEventRow {
  applicant_id: string;
  at: string;
  kind: string;
  detail?: unknown;
}

export const HIRING_STEPS = ["Indeed email in", "Link sent", "1-day reminder", "Applied", "Video in", "Reviewed", "Interview", "Offer", "Decision"];

const DECISION: Record<string, { note: string; state: StepState }> = {
  hired: { note: "Hired", state: "done" },
  not_a_fit: { note: "Not a fit", state: "skipped" },
  withdrawn: { note: "Withdrew", state: "skipped" },
  screened_out: { note: "Didn't pass the questions", state: "skipped" },
};

/**
 * One person through hiring: the Indeed email that brought them (if one
 * did), our link, the reminder, then their application from applying to a
 * decision.
 */
export function hiringPasser(invite: InviteRow | null, applicant: ApplicantRow | null, events: ApplicantEventRow[]): Passer {
  const steps: PassStep[] = [];
  if (invite) {
    steps.push({ label: "Indeed email in", at: invite.created_at, state: "done", note: invite.position ?? undefined });
    const failed = invite.status === "failed" || invite.status === "bounced";
    steps.push({
      label: "Link sent",
      at: invite.created_at,
      state: failed ? "failed" : invite.status === "skipped" ? "skipped" : "done",
      note: failed ? plainReason(invite.detail) ?? "The email didn't go through" : undefined,
    });
    if (invite.reminded_at) steps.push({ label: "1-day reminder", at: invite.reminded_at, state: "done" });
  }
  if (applicant) {
    const ev = (k: string) => events.filter((e) => e.kind === k).sort((a, b) => a.at.localeCompare(b.at));
    steps.push({ label: "Applied", at: applicant.created_at, state: "done", note: applicant.stage === "screened_out" ? "Didn't pass the questions" : undefined });
    const video = applicant.video_submitted_at ?? ev("video_submitted")[0]?.at ?? null;
    if (video) steps.push({ label: "Video in", at: video, state: "done" });
    const reviewed = applicant.reviewed_at ?? ev("reviewed")[0]?.at ?? null;
    if (reviewed) steps.push({ label: "Reviewed", at: reviewed, state: "done" });
    if (applicant.interview_at) steps.push({ label: "Interview", at: applicant.interview_at, state: "done" });
    const offer = ev("stage_changed").find((e) => (e.detail as { to?: string } | null)?.to === "offer_sent");
    const reply = ev("offer_reply")[0];
    if (offer || applicant.stage === "offer_sent" || reply) steps.push({ label: "Offer", at: offer?.at ?? reply?.at ?? applicant.decided_at, state: "done", note: reply ? "They replied" : undefined });
    const decided = DECISION[applicant.stage ?? ""];
    if (decided) steps.push({ label: "Decision", at: applicant.decided_at ?? (applicant.stage === "screened_out" ? applicant.created_at : null), state: decided.state, note: decided.note });
  }
  const name = applicant?.name?.trim() || invite?.name?.trim() || "Applicant";
  const position = applicant?.position ?? invite?.position;
  return {
    key: applicant?.id ?? invite!.id,
    name: position ? `${name} · ${position.replace(/[-_]/g, " ")}` : name,
    startedAt: invite?.created_at ?? applicant!.created_at,
    steps: ordered(steps, HIRING_STEPS),
    href: applicant ? `/admin/hiring/${applicant.id}` : undefined,
  };
}

// ---------------------------------------------------------- lead quotes

/** "Missed%20call" -> "Missed call". */
function readable(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export interface LeadQuoteRow {
  id: string;
  contact_name: string | null;
  phone: string | null;
  source: string | null;
  price_cents: number | null;
  status: string;
  error: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decline_reason: string | null;
  approver_texted_at: string | null;
  created_at: string;
}

export const LEAD_QUOTE_STEPS = ["Lead in", "Priced", "Jace texted", "Yes or No", "Reply sent"];

export function leadQuotePasser(q: LeadQuoteRow): Passer {
  const steps: PassStep[] = [{ label: "Lead in", at: q.created_at, state: "done", note: q.source ? readable(q.source) : undefined }];
  const why = plainReason(q.error);
  if (q.price_cents != null) steps.push({ label: "Priced", at: q.created_at, state: "done", note: `$${Math.round(q.price_cents / 100).toLocaleString("en-US")}` });
  else if (q.status === "failed") steps.push({ label: "Priced", at: q.created_at, state: "failed", note: why ?? "Couldn't price it" });
  if (q.approver_texted_at) steps.push({ label: "Jace texted", at: q.approver_texted_at, state: "done", note: q.price_cents == null ? "Texted to price it himself" : undefined });
  if (q.decided_at) steps.push({ label: "Yes or No", at: q.decided_at, state: q.status === "declined" ? "skipped" : "done", note: q.status === "declined" ? `No${q.decline_reason ? `: ${q.decline_reason}` : ""}` : `Yes${q.decided_by ? ` (${q.decided_by})` : ""}` });
  if (q.status === "sent") steps.push({ label: "Reply sent", at: q.decided_at, state: "done" });
  else if (q.status === "failed" && q.price_cents != null) steps.push({ label: "Reply sent", at: q.decided_at, state: "failed", note: why });
  return { key: q.id, name: q.contact_name?.trim() || q.phone || "New lead", startedAt: q.created_at, steps: ordered(steps, LEAD_QUOTE_STEPS) };
}

// ------------------------------------------------------------- ad leads

export interface AdLeadRow {
  id: string;
  source: string;
  name: string | null;
  phone: string | null;
  form_name: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  in_harford: boolean | null;
  status: string;
  price_cents: number | null;
  sms_sent: boolean;
  email_sent: boolean;
  accepted_notified_at: string | null;
  paid_notified_at: string | null;
  error: string | null;
  is_test: boolean;
}

export const AD_LEAD_STEPS = ["Lead in", "In Harford", "Priced", "Proposal sent", "Accepted", "Paid"];

export function adLeadPasser(l: AdLeadRow): Passer {
  const start = l.submitted_at ?? l.created_at;
  const steps: PassStep[] = [{ label: "Lead in", at: start, state: "done", note: l.form_name ?? undefined }];
  if (l.in_harford === false || l.status === "declined_area") steps.push({ label: "In Harford", at: l.created_at, state: "skipped", note: "Outside Harford, polite no sent" });
  else if (l.in_harford) steps.push({ label: "In Harford", at: l.created_at, state: "done" });
  if (l.price_cents != null) steps.push({ label: "Priced", at: l.created_at, state: "done", note: `$${Math.round(l.price_cents / 100).toLocaleString("en-US")}` });
  else if (l.status === "needs_human") steps.push({ label: "Priced", at: l.updated_at, state: "skipped", note: "Couldn't price it alone, Jace told" });
  else if (l.status === "needs_address") steps.push({ label: "Priced", at: l.updated_at, state: "skipped", note: "Asked for their street address first" });
  if (l.sms_sent || l.email_sent) steps.push({ label: "Proposal sent", at: l.updated_at, state: "done", note: [l.sms_sent && "text", l.email_sent && "email"].filter(Boolean).join(" + ") });
  if (l.status === "failed") steps.push({ label: l.price_cents != null ? "Proposal sent" : "Priced", at: l.updated_at, state: "failed", note: plainReason(l.error) ?? "Stopped with an error" });
  if (l.accepted_notified_at || l.status === "accepted" || l.status === "paid") steps.push({ label: "Accepted", at: l.accepted_notified_at ?? l.updated_at, state: "done" });
  if (l.paid_notified_at || l.status === "paid") steps.push({ label: "Paid", at: l.paid_notified_at ?? l.updated_at, state: "done" });
  if (l.status === "not_interested") steps.push({ label: "Accepted", at: l.updated_at, state: "skipped", note: "Not interested" });
  const seen = new Set<string>();
  const unique = ordered(steps, AD_LEAD_STEPS).filter((s) => {
    const k = `${s.label}:${s.state}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { key: l.id, name: l.name?.trim() || l.phone || "Lead", startedAt: start, steps: unique, test: l.is_test };
}

// ------------------------------------------------ automated client messages

export interface MessageLogRow {
  id: string;
  customer_id: string | null;
  channel: string;
  kind: string;
  reference_id: string | null;
  dedupe_key: string | null;
  status: string;
  skip_reason: string | null;
  detail: string | null;
  created_at: string;
}

const EVAL_STEP: Record<string, string> = {
  booked: "Booking confirmation",
  two_days: "2 days before",
  day_before: "Day before",
  morning_of: "Morning of",
  after: "Thank-you after",
};

export const EVAL_STEPS = ["Booking confirmation", "2 days before", "Day before", "Morning of", "Thank-you after"];

/** The automated client messages, one automation per family of message. */
export interface MessageFlowSpec {
  id: string;
  name: string;
  group: FlowGroup;
  what: string;
  /** The first part of the message's key. */
  prefixes: string[];
  /** The step a message is, from its key. */
  step: (parts: string[], channel: string) => string;
  /** Fixed steps; when absent, the steps are whatever was sent, in key order. */
  steps?: string[];
}

const channelWord = (c: string) => (c === "sms" ? "Text" : c === "email" ? "Email" : c);
const dayWord = (hours: string) => {
  const h = Number(hours);
  if (!Number.isFinite(h)) return hours;
  if (h < 0) return `${Math.abs(h)} hours before`;
  if (h % 24 === 0) return `Day ${h / 24}`;
  return `${h} hours`;
};

export const MESSAGE_FLOWS: MessageFlowSpec[] = [
  {
    id: "evaluation-emails",
    name: "Evaluation emails",
    group: "Clients",
    what: "When a visit is booked: a confirmation, then emails 2 days before, the day before, the morning of, and a thank-you after.",
    prefixes: ["evaluation_confirmed", "evaluation_sequence"],
    step: (p) => (p[0] === "evaluation_confirmed" ? "Booking confirmation" : EVAL_STEP[p[2]] ?? p[2]),
    steps: EVAL_STEPS,
  },
  {
    id: "proposal-follow-ups",
    name: "Proposal follow-ups",
    group: "Clients",
    what: "A proposal nobody has answered gets follow-ups a few days apart. Stops when they reply, accept, decline or it runs out.",
    prefixes: ["proposal_follow_up"],
    step: (p, ch) => `${dayWord(p[2])} ${channelWord(ch).toLowerCase()}`,
  },
  {
    id: "booking-unfinished",
    name: "Unfinished booking nudge",
    group: "Leads",
    what: "Somebody who started booking on the website and stopped gets a text and an email the next day to finish.",
    prefixes: ["booking_unfinished"],
    step: (_p, ch) => channelWord(ch),
    steps: ["Text", "Email"],
  },
  {
    id: "job-start-reminder",
    name: "Job start reminder",
    group: "Clients",
    what: "A text to the client before the crew is due to start their job.",
    prefixes: ["job_start_reminder"],
    step: (p) => `Text ${dayWord(p[2])}`,
  },
  {
    id: "measurements-request",
    name: "Measurements request",
    group: "Clients",
    what: "Asks the client for measurements of the areas we couldn't size from the map.",
    prefixes: ["measurements_request"],
    step: () => "Asked",
    steps: ["Asked"],
  },
  {
    id: "pre-eval-ask",
    name: "Before-visit questions",
    group: "Clients",
    what: "Before an evaluation, asks the client what they want looked at, so the visit is quicker.",
    prefixes: ["pre_eval_ask"],
    step: () => "Asked",
    steps: ["Asked"],
  },
];

/**
 * The people in one family of automated message: one person per thing it is
 * about (a visit, a proposal), with each message a step.
 */
export function messagePassers(spec: MessageFlowSpec, rows: MessageLogRow[], names: Map<string, string>): { people: Passer[]; steps: string[] } {
  const mine = rows.filter((r) => spec.prefixes.includes(String(r.dedupe_key ?? r.kind).split(":")[0]));
  const byRef = new Map<string, MessageLogRow[]>();
  for (const r of mine) {
    const ref = r.reference_id ?? r.customer_id ?? r.id;
    byRef.set(ref, [...(byRef.get(ref) ?? []), r]);
  }
  const seenSteps: string[] = [];
  const people: Passer[] = [];
  for (const [ref, list] of byRef) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const steps: PassStep[] = [];
    for (const r of list) {
      const parts = String(r.dedupe_key ?? r.kind).split(":");
      const label = spec.step(parts, r.channel);
      if (!seenSteps.includes(label)) seenSteps.push(label);
      const state: StepState = r.status === "sent" ? "done" : r.status === "failed" ? "failed" : "skipped";
      // The same step twice (a retry): the later one says how it ended.
      const prior = steps.findIndex((s) => s.label === label);
      const step = { label, at: r.created_at, state, note: state === "done" ? undefined : plainReason(r.skip_reason ?? r.detail) };
      if (prior >= 0) {
        if (steps[prior].state !== "done") steps[prior] = step;
      } else steps.push(step);
    }
    const first = list[0];
    people.push({
      key: ref,
      name: (first.customer_id && names.get(first.customer_id)) || "Client",
      startedAt: first.created_at,
      steps: ordered(steps, spec.steps ?? seenSteps),
    });
  }
  const steps = spec.steps ?? [...seenSteps].sort((a, b) => stepSortKey(a) - stepSortKey(b) || a.localeCompare(b));
  return { people: people.map((p) => ({ ...p, steps: ordered(p.steps, steps) })), steps };
}

/** "Day 3 email" sorts before "Day 7 text"; anything else keeps its place. */
function stepSortKey(label: string): number {
  const m = /^Day (\d+)/.exec(label) ?? /^Text Day (\d+)/.exec(label);
  if (m) return Number(m[1]);
  const before = /^(?:Text )?(\d+) hours before/.exec(label);
  return before ? -Number(before[1]) / 24 : 0;
}

// ------------------------------------------------------------ team alerts

export interface NotificationRow {
  id: string;
  profile_id: string | null;
  kind: string;
  reference_id: string | null;
  sent_at: string;
}

export const ALERT_NAMES: Record<string, { name: string; what: string }> = {
  appointment_reminders: { name: "Visit reminder to the evaluator", what: "Whoever is doing an evaluation is texted a reminder before it." },
  proposal_responses: { name: "Proposal answered: team told", what: "When a client accepts or declines a proposal, the team is told straight away." },
  client_messages: { name: "Client wrote in: team told", what: "A text or email from a client reaches the account manager the moment it comes in." },
  new_lead: { name: "New lead: team told", what: "A new lead from the booking page or a form is sent to the team." },
  team_messages: { name: "Team message alert", what: "A message in a team thread is sent to the people in it." },
  finder_stopped: { name: "Lead finder stopped", what: "The owner is told when the lead finder stops working." },
};

/** "applicant_video" -> "Applicant video". */
export function humanize(kind: string): string {
  const s = kind.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** One row per alert sent, named after who got it. */
export function alertPassers(rows: NotificationRow[], team: Map<string, string>): Passer[] {
  return rows.map((r) => ({
    key: r.id,
    name: (r.profile_id && team.get(r.profile_id)) || "Team member",
    startedAt: r.sent_at,
    steps: [{ label: "Sent", at: r.sent_at, state: "done" as const }],
  }));
}

// ----------------------------------------------------- booking page visits

export interface VisitRow {
  id: string;
  created_at: string;
  booked_at: string | null;
  booked_job_id: string | null;
  variant: string | null;
}

export interface FunnelEventRow {
  visit_id: string | null;
  job_id: string | null;
  step: string;
  created_at: string;
}

export const BOOKING_STEPS = ["Opened the page", "Filled in details", "Used the map", "Saw the price", "Became a lead", "Booked", "Paid"];

const FUNNEL_STEP: Record<string, string> = {
  details_shown: "Filled in details",
  map_opened: "Used the map",
  map_tapped: "Used the map",
  map_sent: "Used the map",
  estimate_viewed: "Saw the price",
  lead: "Became a lead",
  schedule_viewed: "Became a lead",
  visit_booked: "Booked",
  pay_started: "Booked",
  paid: "Paid",
};

/**
 * Everyone who opened the booking page, how far they got, named once they
 * left a name (a lead or a booking makes a job).
 */
export function bookingPassers(visits: VisitRow[], events: FunnelEventRow[], jobNames: Map<string, string>): Passer[] {
  const byVisit = new Map<string, FunnelEventRow[]>();
  for (const e of events) if (e.visit_id) byVisit.set(e.visit_id, [...(byVisit.get(e.visit_id) ?? []), e]);
  return visits.map((v) => {
    const evs = (byVisit.get(v.id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const steps: PassStep[] = [{ label: "Opened the page", at: v.created_at, state: "done" }];
    for (const e of evs) {
      const label = FUNNEL_STEP[e.step];
      if (label && !steps.some((s) => s.label === label)) steps.push({ label, at: e.created_at, state: "done" });
    }
    if (v.booked_at && !steps.some((s) => s.label === "Booked")) steps.push({ label: "Booked", at: v.booked_at, state: "done" });
    const jobId = v.booked_job_id ?? evs.find((e) => e.job_id)?.job_id ?? null;
    const name = jobId ? jobNames.get(jobId) : undefined;
    return {
      key: v.id,
      name: name ?? "Visitor (no name left)",
      anonymous: !name,
      startedAt: v.created_at,
      steps: ordered(steps, BOOKING_STEPS),
    };
  });
}
