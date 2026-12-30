/**
 * The closer (Jordan, Dec 29): "the lead capture comes in with all the data
 * and it goes to the closer, and the closer's job is to take the lead data and
 * close them. Once it's closed, it goes to operations."
 *
 * One closer per person. It works two kinds of case:
 * - a lead with no proposal yet: get what's missing (address, what they
 *   want, photos), then hand it to be priced, nudging on days 1, 3 and 7;
 * - a sent proposal: follow up on the cadence (cadence.ts) until a yes or a
 *   no, answer every reply, handle objections, and close it won (hand to
 *   operations) or lost.
 *
 * Pure: given one case and what the closer already did, the one next thing
 * to do. The runner (lib/data/closer.ts) loads cases, fits wording with the
 * AI where it helps, and saves decisions.
 */

import { CLOSE_OUT_KEYS, etDate, isSendWindow, nextTouch, type TouchChannel } from "./cadence";
import { cleanWording, fill, LEAD_TEXT, OBJECTION_KINDS, OBJECTION_TEXT, touchText, type ReplyKind } from "./messages";
import { sortReply } from "./sort-reply";

const DAY = 24 * 3600_000;

export type CloserAction =
  /** Send this message to the client. */
  | "send"
  /** Jace calls; if no answer, the message is the text that follows. */
  | "call_task"
  /** Something only a person can do: answer a question, price a job, refresh an expired price. */
  | "team_task"
  /** They said yes or paid: hand the job to operations. */
  | "close_won"
  /** A clear no (after the one objection try) or hired someone else. */
  | "close_lost"
  /** STOP / don't text me: everything ends, tag no-outreach. */
  | "stop"
  /** A reply that needs nothing back (ok, thanks, a thumbs up). */
  | "none";

export type Stage = "gathering" | "pricing" | "following_up" | "objection" | "nurture" | "won" | "lost" | "stopped";

export interface PastDecision {
  stepKey: string;
  at: Date;
  action: CloserAction;
  replyKind: ReplyKind | null;
}

export interface ClientMessage {
  id: string;
  at: Date;
  body: string;
  channel: string;
}

export interface CloserDecision {
  /** Unique per case: each step is decided once. */
  stepKey: string;
  action: CloserAction;
  stage: Stage;
  channel: TouchChannel | null;
  subject: string | null;
  message: string;
  replyKind: ReplyKind | null;
  forTeam: string;
  reason: string;
  /** The AI should fit the wording to what they said (objections, questions). */
  fitWithAi: boolean;
}

export interface ProposalCase {
  id: string;
  status: string;
  name: string | null;
  job: string | null;
  link: string;
  sentAt: Date;
  expiresAt: Date | null;
  firstOpenAt: Date | null;
  lastOpenAt: Date | null;
  outOfSeason: boolean;
  noOutreach: boolean;
  /** What the client said to us since the proposal went, oldest first. */
  clientMessages: ClientMessage[];
  past: PastDecision[];
}

export interface LeadCase {
  id: string;
  status: string;
  name: string | null;
  createdAt: Date;
  hasAddress: boolean;
  hasWhat: boolean;
  hasPhotos: boolean;
  /** Snow, salting and lights are priced without photos. */
  photosOptional: boolean;
  inServiceArea: boolean | null;
  /** The capture system already sent the first message. */
  firstTouchSent: boolean;
  noOutreach: boolean;
  replyChannel: TouchChannel;
  clientMessages: ClientMessage[];
  past: PastDecision[];
}

const latest = (past: PastDecision[], pred: (p: PastDecision) => boolean) =>
  past.filter(pred).sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null;

const isTouch = (p: PastDecision) => p.action === "send" || p.action === "call_task";

/** Client messages the closer hasn't answered yet: after its last reply decision. */
function unanswered(messages: ClientMessage[], past: PastDecision[], after: Date): ClientMessage[] {
  const answered = new Set(past.filter((p) => p.stepKey.startsWith("REPLY:")).map((p) => p.stepKey.slice(6)));
  const lastReply = latest(past, (p) => p.stepKey.startsWith("REPLY:"));
  const from = lastReply && lastReply.at > after ? lastReply.at : after;
  return messages.filter((m) => m.at > from && !answered.has(m.id));
}

/** What to do with a reply, the same for leads and proposals. */
function answerReply(
  c: { name: string | null; job: string | null; link: string | null; past: PastDecision[] },
  msgs: ClientMessage[],
  afterCloseOut: boolean,
  hasProposal: boolean,
): CloserDecision {
  const last = msgs[msgs.length - 1];
  const said = msgs.map((m) => m.body).join("\n");
  const kind = sortReply(last.body, { afterCloseOut }) === "other" ? sortReply(said, { afterCloseOut }) : sortReply(last.body, { afterCloseOut });
  const v = { name: c.name, job: c.job, link: c.link };
  const base = { stepKey: `REPLY:${last.id}`, channel: "sms" as TouchChannel, subject: null, replyKind: kind, fitWithAi: false };
  const quote = said.slice(0, 200);

  switch (kind) {
    case "opt_out":
      return { ...base, action: "stop", stage: "stopped", message: OBJECTION_TEXT.opt_out, forTeam: `Opted out ("${quote}"). Cancel every follow-up and tag no-outreach.`, reason: "STOP / don't text me" };
    case "yes":
      return hasProposal
        ? { ...base, action: "send", stage: "following_up", message: fill(OBJECTION_TEXT.yes, v), forTeam: `Said yes ("${quote}"). Pay link sent; closes won when they accept/pay.`, reason: "they said yes" }
        : { ...base, action: "team_task", stage: "pricing", message: "", forTeam: `Wants to go ahead ("${quote}") but has no proposal yet. Price it and send the proposal today.`, reason: "yes before a proposal" };
    case "later":
      return { ...base, action: "send", stage: "nurture", message: fill(OBJECTION_TEXT.later, v), forTeam: "", reason: "maybe later: pre-book them, then monthly" , fitWithAi: true };
    case "hired_other":
      return { ...base, action: "close_lost", stage: "lost", message: fill(OBJECTION_TEXT.hired_other, v), forTeam: `Hired someone else ("${quote}").`, reason: "hired someone else" };
    case "soft_no": {
      const tried = c.past.some((p) => p.replyKind === "soft_no" && p.action === "send");
      return tried
        ? { ...base, action: "close_lost", stage: "lost", message: "", forTeam: `Second no ("${quote}"). Closed lost, no more sales messages.`, reason: "second no: close" }
        : { ...base, action: "send", stage: "objection", message: fill(OBJECTION_TEXT.soft_no, v), forTeam: "", reason: "first soft no: the one objection try", fitWithAi: true };
    }
    case "ack":
      return { ...base, action: "none", stage: hasProposal ? "following_up" : "gathering", channel: null, message: "", forTeam: "", reason: "nothing to answer" };
    default:
      if (OBJECTION_KINDS.includes(kind))
        return { ...base, action: "send", stage: "objection", message: fill(OBJECTION_TEXT[kind], v), forTeam: "", reason: `objection: ${kind.replace("_", " ")}`, fitWithAi: true };
      // A question or anything else: the AI drafts, a person says YES.
      return { ...base, action: "team_task", stage: hasProposal ? "following_up" : "gathering", message: "", forTeam: `Replied: "${quote}". Needs an answer from Jace.`, reason: kind === "question" ? "a question" : "a reply the rules can't place", fitWithAi: true };
  }
}

/** The next step on a sent proposal, or null when nothing is due. */
export function decideProposal(c: ProposalCase, now: Date): CloserDecision | null {
  if (c.noOutreach) return null;
  const done = new Set(c.past.map((p) => p.stepKey));
  if (["accepted", "approved", "paid"].includes(c.status) || c.past.some((p) => p.action === "close_won")) {
    if (done.has("WON")) return null;
    return { stepKey: "WON", action: "close_won", stage: "won", channel: null, subject: null, message: "", replyKind: null, forTeam: "Accepted. Hand to operations (schedule, materials, crew).", reason: "proposal accepted", fitWithAi: false };
  }
  if (c.past.some((p) => p.action === "close_lost" || p.action === "stop")) return null;
  if (c.status === "declined") {
    if (done.has("DECLINED")) return null;
    return { stepKey: "DECLINED", action: "close_lost", stage: "lost", channel: null, subject: null, message: "", replyKind: null, forTeam: "Declined on the proposal page.", reason: "declined", fitWithAi: false };
  }

  const v = { name: c.name, job: c.job, link: c.link };
  const lastTouch = latest(c.past, isTouch);
  const msgs = unanswered(c.clientMessages, c.past, c.sentAt);
  if (msgs.length) {
    const afterCloseOut = Boolean(lastTouch && CLOSE_OUT_KEYS.some((k) => lastTouch.stepKey === k));
    return answerReply({ ...v, past: c.past }, msgs, afterCloseOut, true);
  }
  // A person owes them an answer: no automated touch until it's given.
  const openTask = latest(c.past, (p) => p.stepKey.startsWith("REPLY:"));
  if (openTask?.action === "team_task" && now.getTime() - openTask.at.getTime() < 2 * DAY) return null;

  const nurtured = c.past.some((p) => p.replyKind === "later");
  const objection = latest(c.past, (p) => p.replyKind != null && (OBJECTION_KINDS.includes(p.replyKind) || p.replyKind === "soft_no") && p.action === "send");
  const lastClient = c.clientMessages[c.clientMessages.length - 1]?.at ?? null;
  const step = nextTouch(
    {
      sentAt: c.sentAt,
      firstOpenAt: c.firstOpenAt,
      lastOpenAt: c.lastOpenAt,
      // Maybe later skips straight to the monthly rhythm.
      done: nurtured ? new Set([...done, "T1", "CALL1", "E1", "T3", "CALL2", "E2", "T5", "W21", "W28", "W35", "W45"]) : done,
      lastTouchAt: latest(c.past, (p) => isTouch(p) || p.stepKey.startsWith("REPLY:"))?.at ?? null,
      lastClientAt: lastClient,
      objectionAt: objection?.at ?? null,
      outOfSeason: c.outOfSeason,
      expiresAt: c.expiresAt,
    },
    now,
  );
  if (step.kind === "expired") {
    if (done.has("EXPIRED")) return null;
    return { stepKey: "EXPIRED", action: "team_task", stage: "following_up", channel: null, subject: null, message: "", replyKind: null, forTeam: "Proposal expired with no answer. Refresh the price and resend it; follow-ups pick up again from the new one.", reason: step.reason, fitWithAi: false };
  }
  if (step.kind === "wait") return null;
  const t = step.touch;
  const words = touchText(t.key, now);
  const stepKey = t.key === "REOPEN" && c.lastOpenAt ? `REOPEN:${etDate(c.lastOpenAt)}` : t.key;
  const isCall = t.channel === "call";
  return {
    stepKey,
    action: isCall ? "call_task" : "send",
    stage: nurtured || t.key.startsWith("M") || t.key === "NEXT_YEAR" ? "nurture" : objection ? "objection" : "following_up",
    channel: isCall ? "sms" : t.channel,
    subject: words.subject ? fill(words.subject, v) : null,
    message: cleanWording(fill(words.body, v)),
    replyKind: null,
    forTeam: isCall ? `Call ${c.name ?? "them"} about the ${c.job ?? "proposal"} (4-6 PM). No answer: the text below goes.` : "",
    reason: step.reason,
    fitWithAi: false,
  };
}

/** The next step on a lead that has no proposal yet, or null when nothing is due. */
export function decideLead(l: LeadCase, now: Date): CloserDecision | null {
  if (l.noOutreach || ["won", "lost", "not_a_lead", "handed_to_ops"].includes(l.status)) return null;
  if (l.past.some((p) => p.action === "close_lost" || p.action === "stop" || p.stepKey === "PRICE")) {
    // Once it's with the team to price, the proposal case takes over.
    const msgs = unanswered(l.clientMessages, l.past, l.createdAt);
    if (!msgs.length || l.past.some((p) => p.action === "close_lost" || p.action === "stop")) return null;
    return answerReply({ name: l.name, job: null, link: null, past: l.past }, msgs, false, false);
  }
  if (l.inServiceArea === false) {
    if (l.past.some((p) => p.stepKey === "OUT_OF_AREA")) return null;
    return { stepKey: "OUT_OF_AREA", action: "team_task", stage: "gathering", channel: null, subject: null, message: "", replyKind: null, forTeam: "Outside our area. Polite no unless Jordan says to take it.", reason: "outside Harford County", fitWithAi: false };
  }

  const msgs = unanswered(l.clientMessages, l.past, l.createdAt);
  if (msgs.length) {
    const kind = sortReply(msgs[msgs.length - 1].body);
    // Sending the address or photos isn't something to "answer": it moves the lead on.
    if (!["other", "question", "ack"].includes(kind)) return answerReply({ name: l.name, job: null, link: null, past: l.past }, msgs, false, false);
    if (kind === "question") return answerReply({ name: l.name, job: null, link: null, past: l.past }, msgs, false, false);
  }

  const v = { name: l.name, job: null, link: null };
  const ready = l.hasAddress && l.hasWhat && (l.hasPhotos || l.photosOptional);
  if (ready) {
    return { stepKey: "PRICE", action: "team_task", stage: "pricing", channel: null, subject: null, message: "", replyKind: null, forTeam: "Has the address, what they want and photos. Price it and send the proposal.", reason: "everything needed to price", fitWithAi: false };
  }
  if (!isSendWindow(now)) return null;
  const lastTouch = latest(l.past, isTouch);
  if (lastTouch && etDate(lastTouch.at) === etDate(now)) return null;
  // Waiting on their answer to our last ask.
  const lastClient = l.clientMessages[l.clientMessages.length - 1]?.at ?? null;
  const askKey = !l.hasAddress ? "ask_address" : !l.hasWhat ? "ask_what" : "ask_photos";
  const askedThis = l.past.some((p) => p.stepKey === `ASK:${askKey}`);
  const answeredSince = lastClient && lastTouch && lastClient > lastTouch.at;

  if (!askedThis && !(l.firstTouchSent && l.past.length === 0 && !answeredSince)) {
    return { stepKey: `ASK:${askKey}`, action: "send", stage: "gathering", channel: l.replyChannel, subject: null, message: cleanWording(fill(LEAD_TEXT[askKey], v)), replyKind: null, forTeam: "", reason: `missing ${askKey.replace("ask_", "")}`, fitWithAi: false };
  }
  // Nudges on days 1, 3 and 7 after the first ask, while they stay quiet.
  const firstAsk = l.past.filter((p) => p.stepKey.startsWith("ASK:")).sort((a, b) => a.at.getTime() - b.at.getTime())[0]?.at ?? l.createdAt;
  if (answeredSince) return null;
  for (const [day, key] of [[1, "nudge_1"], [3, "nudge_3"], [7, "nudge_7"]] as const) {
    if (l.past.some((p) => p.stepKey === `NUDGE:${day}`)) continue;
    if (now.getTime() < firstAsk.getTime() + day * DAY) return null;
    return { stepKey: `NUDGE:${day}`, action: "send", stage: day === 7 ? "nurture" : "gathering", channel: l.replyChannel, subject: null, message: cleanWording(fill(LEAD_TEXT[key], v)), replyKind: null, forTeam: "", reason: `no answer, day ${day}`, fitWithAi: false };
  }
  return null;
}
