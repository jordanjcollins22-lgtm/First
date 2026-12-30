/**
 * When the closer follows up (Jordan, Dec 28-29: "follow up until we get a
 * yes or no"). Pure arithmetic: given what happened on one proposal, which
 * touch is due now, if any.
 *
 * The cadence is the drafted plan in "Follow up until yes or no"
 * (https://claude.ai/artifact/41aqJuv7a6QEmNAMmR4xEv):
 * - Phase 1, hot (days 0-3): T1 an hour after the first open, a call on day
 *   1 (text T2 if no answer), email E1 on day 3.
 * - Phase 2, warm (days 4-14): T3 day 5, call + T4 day 8, E2 day 11, T5 day
 *   14 ("reply 1, 2 or 3").
 * - Phase 3, weekly: days 21, 28, 35 and 45 (45 = the last "close it out?").
 * - Phase 4, monthly until they answer.
 * Never more than one automated message a day, only 8 AM to 8 PM ET, never
 * on Sundays or the big holidays. Any reply pauses it; it picks up again two
 * days after the reply, at the next step.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export type TouchChannel = "sms" | "email" | "call";

export type TouchKey =
  | "T1"
  | "CALL1"
  | "E1"
  | "T3"
  | "CALL2"
  | "E2"
  | "T5"
  | "W21"
  | "W28"
  | "W35"
  | "W45"
  | `M${number}`
  | "OBJ2"
  | "OBJ5"
  | "OBJ10"
  | "REOPEN"
  | "NEXT_YEAR"
  | "REACTIVATE";

export interface Touch {
  key: TouchKey;
  /** Days after the proposal was sent. */
  day: number;
  channel: TouchChannel;
}

/** The fixed part of the sequence (Phases 1-3). T1 is not here: it hangs off the first open. */
export const SEQUENCE: Touch[] = [
  { key: "CALL1", day: 1, channel: "call" },
  { key: "E1", day: 3, channel: "email" },
  { key: "T3", day: 5, channel: "sms" },
  { key: "CALL2", day: 8, channel: "call" },
  { key: "E2", day: 11, channel: "email" },
  { key: "T5", day: 14, channel: "sms" },
  { key: "W21", day: 21, channel: "sms" },
  { key: "W28", day: 28, channel: "email" },
  { key: "W35", day: 35, channel: "sms" },
  { key: "W45", day: 45, channel: "email" },
];

/** Phase 4: one a month after day 45, texts and emails in turn, until they answer. */
export function monthlyTouch(n: number): Touch {
  return { key: `M${n}`, day: 45 + 30 * n, channel: n % 2 === 1 ? "sms" : "email" };
}

/** The touches that end in "reply 1, 2 or 3". */
export const CLOSE_OUT_KEYS: TouchKey[] = ["T5", "W45"];

/** After an objection reply: a short track on days 2, 5 and 10, then back to the weekly/monthly rhythm. */
export const OBJECTION_TRACK: { key: TouchKey; day: number; channel: TouchChannel }[] = [
  { key: "OBJ2", day: 2, channel: "sms" },
  { key: "OBJ5", day: 5, channel: "email" },
  { key: "OBJ10", day: 10, channel: "sms" },
];

const etParts = (now: Date) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24, weekday: get("weekday") };
};

/** The calendar day in Maryland, as YYYY-MM-DD. */
export const etDate = (now: Date) => etParts(now).date;

/** New Year's Day, the Fourth of July, Christmas Eve and Christmas Day: no automated sales messages. */
const HOLIDAYS = ["01-01", "07-04", "12-24", "12-25"];

/** Thanksgiving: the fourth Thursday of November. */
function isThanksgiving(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  if (m !== 11) return false;
  const firstDow = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const firstThu = 1 + ((4 - firstDow + 7) % 7);
  return d === firstThu + 21;
}

/** May an automated message go out at this moment? 8 AM to 8 PM ET, not Sunday, not a holiday. */
export function isSendWindow(now: Date): boolean {
  const { date, hour, weekday } = etParts(now);
  if (weekday === "Sun") return false;
  if (HOLIDAYS.includes(date.slice(5)) || isThanksgiving(date)) return false;
  return hour >= 8 && hour < 20;
}

export interface CadenceFacts {
  sentAt: Date;
  /** First time the client opened the proposal (not counting the team). */
  firstOpenAt: Date | null;
  /** Latest open, and the one before it, to spot "came back after going quiet". */
  lastOpenAt: Date | null;
  /** Touches already done (sent, or in shadow: already decided). */
  done: Set<string>;
  /** When the last automated touch went (or would have gone). */
  lastTouchAt: Date | null;
  /** The last thing the client said to us, on any channel. */
  lastClientAt: Date | null;
  /** When an objection reply went, if one did; starts the short objection track. */
  objectionAt: Date | null;
  /** Christmas lights and anything else whose season has passed. */
  outOfSeason: boolean;
  expiresAt: Date | null;
}

export type CadenceStep =
  | { kind: "touch"; touch: Touch; reason: string }
  | { kind: "wait"; until: Date | null; reason: string }
  | { kind: "expired"; reason: string };

/** A reply pauses the sequence for this long after the client's last word. */
export const PAUSE_AFTER_REPLY_MS = 2 * DAY;
/** Coming back to the proposal after this long quiet earns a quick "any questions?". */
export const REOPEN_QUIET_MS = 3 * DAY;

/**
 * The one touch due right now, or why nothing is. Only the earliest missed
 * touch is ever returned (a sequence that was off for a week catches up one a
 * day, not five at once), and only inside the send window.
 */
export function nextTouch(f: CadenceFacts, now: Date): CadenceStep {
  if (f.expiresAt && f.expiresAt.getTime() <= now.getTime()) return { kind: "expired", reason: "proposal expired: refresh the price and resend" };

  const quietSinceReply = f.lastClientAt ? now.getTime() - f.lastClientAt.getTime() : Infinity;
  if (f.lastClientAt && (!f.lastTouchAt || f.lastClientAt > f.lastTouchAt) && quietSinceReply < PAUSE_AFTER_REPLY_MS) {
    return { kind: "wait", until: new Date(f.lastClientAt.getTime() + PAUSE_AFTER_REPLY_MS), reason: "they replied: paused 2 days" };
  }
  if (f.lastTouchAt && etDate(f.lastTouchAt) === etDate(now)) return { kind: "wait", until: null, reason: "already one message today" };
  if (!isSendWindow(now)) return { kind: "wait", until: null, reason: "outside 8 AM-8 PM ET / Sunday / holiday" };

  const age = now.getTime() - f.sentAt.getTime();

  // Out of season (lights after Christmas): one "next year" note, then monthly.
  if (f.outOfSeason) {
    if (!f.done.has("NEXT_YEAR")) return { kind: "touch", touch: { key: "NEXT_YEAR", day: 0, channel: "sms" }, reason: "season is over: save their spot for next year" };
    return monthlyAfter(f, now, f.lastTouchAt ?? f.sentAt);
  }

  // Old proposals that never got the new sequence: one reactivation, then monthly.
  if (age > 60 * DAY && f.done.size === 0) {
    return { kind: "touch", touch: { key: "REACTIVATE", day: 0, channel: "sms" }, reason: "60+ days old: reactivation with a price check" };
  }
  if (f.done.has("REACTIVATE")) return monthlyAfter(f, now, f.lastTouchAt ?? f.sentAt);

  // Came back to the proposal after going quiet for 3+ days.
  if (
    f.lastOpenAt &&
    f.firstOpenAt &&
    f.lastOpenAt > f.firstOpenAt &&
    now.getTime() - f.lastOpenAt.getTime() < 2 * HOUR &&
    (!f.lastTouchAt || f.lastOpenAt.getTime() - f.lastTouchAt.getTime() >= REOPEN_QUIET_MS) &&
    !f.done.has(`REOPEN:${etDate(f.lastOpenAt)}`)
  ) {
    return { kind: "touch", touch: { key: "REOPEN", day: 0, channel: "sms" }, reason: "opened it again after 3+ quiet days" };
  }

  // The short track after an objection reply.
  if (f.objectionAt) {
    for (const t of OBJECTION_TRACK) {
      if (f.done.has(t.key)) continue;
      const at = f.objectionAt.getTime() + t.day * DAY;
      if (now.getTime() >= at) return { kind: "touch", touch: { ...t }, reason: `objection follow-up, day ${t.day}` };
      return { kind: "wait", until: new Date(at), reason: `objection follow-up day ${t.day}` };
    }
  }

  // T1: about an hour after the first open, in the first 3 days.
  if (f.firstOpenAt && !f.done.has("T1") && age < 3 * DAY) {
    const at = f.firstOpenAt.getTime() + HOUR;
    if (now.getTime() >= at) return { kind: "touch", touch: { key: "T1", day: 0, channel: "sms" }, reason: "an hour after they first opened it" };
  }

  for (const t of SEQUENCE) {
    if (f.done.has(t.key)) continue;
    // A touch whose moment passed more than a week ago is skipped, so a
    // sequence that was off doesn't send day-3 words on day 30.
    const at = f.sentAt.getTime() + t.day * DAY;
    const nextAt = SEQUENCE.find((n) => n.day > t.day);
    if (nextAt && now.getTime() >= f.sentAt.getTime() + nextAt.day * DAY) continue;
    if (now.getTime() >= at) return { kind: "touch", touch: t, reason: `day ${t.day}` };
    return { kind: "wait", until: new Date(at), reason: `${t.key} on day ${t.day}` };
  }
  return monthlyAfter(f, now, new Date(f.sentAt.getTime() + 45 * DAY));
}

function monthlyAfter(f: CadenceFacts, now: Date, from: Date): CadenceStep {
  let n = 1;
  while (f.done.has(`M${n}`)) n++;
  const last = n === 1 ? from : f.lastTouchAt ?? from;
  const at = last.getTime() + 30 * DAY;
  if (now.getTime() >= at) return { kind: "touch", touch: monthlyTouch(n), reason: "monthly, tied to the season" };
  return { kind: "wait", until: new Date(at), reason: `monthly touch ${n}` };
}
