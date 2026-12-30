/**
 * What the closer says: the sequence messages, the objection replies and the
 * lead-stage asks, from the drafted plan "Follow up until yes or no". Each
 * one says something new. Jordan's wording rules apply to all of them: never
 * the word for weeds (say overgrowth), never "on the schedule", no price in a
 * text (the price lives on the proposal), no "it's Jace with JS Landscaping"
 * for existing clients, links on their own line.
 *
 * {first} = first name, {job} = short job name, {link} = proposal link.
 */

import type { TouchKey } from "./cadence";

export type ReplyKind =
  | "opt_out"
  | "yes"
  | "later"
  | "soft_no"
  | "hired_other"
  | "price"
  | "think"
  | "spouse"
  | "other_quotes"
  | "too_much"
  | "question"
  | "ack"
  | "other";

export const OBJECTION_KINDS: ReplyKind[] = ["price", "think", "spouse", "other_quotes", "too_much"];

export const TOUCH_TEXT: Record<string, { subject?: string; body: string }> = {
  T1: { body: "Hi {first}, just wanted to make sure the proposal for the {job} came through OK. Any questions I can answer?" },
  CALL1: { body: "Hi {first}, tried giving you a quick call about the {job}. Anything you'd like changed on the proposal? Here it is again:\n{link}" },
  E1: {
    subject: "Here's what your {job} will look like",
    body: "Hi {first},\n\nHere's a job like yours we finished recently. We show up, do the work, haul everything away and clean up before we leave.\n\nReply with any question, or accept here:\n{link}",
  },
  T3: { body: "Hi {first}, if the whole {job} is more than you want to take on right now, we can start with the part that matters most and do the rest later. Want me to put that together?" },
  CALL2: { body: "Hi {first}, we're filling up the next few weeks. If you'd like the {job} done soon, accepting this week gets you one of the earlier start dates.\n{link}" },
  E2: {
    subject: "What's included in your {job}",
    body: "Hi {first},\n\nA quick note on what's included: we're insured, all haul-away is included, we clean up at the end, our work is guaranteed, and paying from your bank is free.\n\nHere's your proposal:\n{link}",
  },
  T5: { body: "Hi {first}, I don't want to keep bugging you about the {job}. Just reply with a number:\n1 - Yes, let's do it\n2 - Not right now, check back later\n3 - No thanks" },
  W21: { body: "Hi {first}, we're booking spring cleanups now and the early spots go first. Want me to hold one for the {job}?" },
  W28: { subject: "Your {job}", body: "Hi {first},\n\nSpring will be here before we know it. Want to lock in the {job} before the rush?\n\n{link}" },
  W35: { body: "Hi {first}, still thinking about the {job}? Happy to change anything on the proposal so it fits better." },
  W45: { subject: "Should I close out your proposal?", body: "Hi {first},\n\nI don't want to keep reminding you about the {job}. Just reply with a number:\n1 - Yes, let's do it\n2 - Not right now, check back later\n3 - No thanks" },
  MONTHLY_WINTER: { body: "Hi {first}, we're booking spring cleanups now and the early spots go first. Want me to hold one for the {job}?" },
  MONTHLY_SPRING: { body: "Hi {first}, spring is busy and we're filling up. Want us to get the {job} done this season?" },
  MONTHLY_SUMMER: { body: "Hi {first}, we still have your proposal for the {job}. Want to get it done before fall?" },
  MONTHLY_FALL: { body: "Hi {first}, leaf season is booking up. Want us to fit the {job} in before winter?" },
  OBJ2: { body: "Hi {first}, did that help with the {job}? Happy to change anything on the proposal." },
  OBJ5: { subject: "Your {job}", body: "Hi {first},\n\nJust following up on the {job}. If something on the proposal still isn't right, tell me what and I'll fix it.\n\n{link}" },
  OBJ10: { body: "Hi {first}, want me to keep the {job} open for you, or close it out for now?" },
  REOPEN: { body: "Hi {first}, any questions I can answer on the proposal? Happy to change anything." },
  NEXT_YEAR: { body: "Hi {first}, Christmas came up fast this year. Want me to save your spot for next year's lights so you're first in line? We're also doing snow removal and salting this winter if you need it." },
  REACTIVATE: { body: "Hi {first}, we still have your proposal for the {job}. Prices may have changed since then, so want me to check it and send you a fresh one?" },
};

/** The monthly message for the season we're in (ET month). */
export function monthlyKey(now: Date): string {
  const m = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric" }).format(now));
  if (m === 12 || m <= 2) return "MONTHLY_WINTER";
  if (m <= 5) return "MONTHLY_SPRING";
  if (m <= 8) return "MONTHLY_SUMMER";
  return "MONTHLY_FALL";
}

export const OBJECTION_TEXT: Record<string, string> = {
  price: "Totally fair, {first}. A lot of people feel that way at first, and most tell us afterward it was worth it. Two things could help: we can trim it down to the parts that matter most, or you can pay over time. Which would help more?",
  think: "Of course. Usually when someone wants to think it over, it's the price, the timing, or a question about the work. Which one is it for you? Happy to help with any of them.",
  spouse: "Makes sense. Want me to send a couple of pictures and a short summary you can show them? Or I can do a quick 10-minute call with both of you.",
  other_quotes: "Smart move. When you compare, check that they're insured, that haul-away and cleanup are included, and what they guarantee. If you get a lower number, send it over and I'll tell you honestly what's different.",
  later: "That works perfectly. We get pretty booked up as the season picks up: when snow falls, when the leaves finish dropping, and in spring when the overgrowth pops up. I can get you pre-booked now so you're covered.",
  too_much: "No problem. Tell me which part matters most and I'll redo the proposal with just that.",
  hired_other: "Thanks for letting me know, {first}, and good luck with the project. If anything falls through, I'm one text away.",
  soft_no: "No problem at all, {first}, thanks for letting me know. Can I ask what made it a no? Price, timing, or something else? If it's something we can fix, I'd like the chance.",
  yes: "Great, {first}! Here's the link to accept and pay:\n{link}",
  opt_out: "You're unsubscribed and won't get more texts from us.",
};

/** Asks for a lead that has no proposal yet: what's missing before it can be priced. */
export const LEAD_TEXT = {
  ask_address: "Hi {first}, thanks for reaching out! What's the address for the work? That's all we need to get you a price.",
  ask_photos: "Hi {first}, could you send a few photos of the area? That lets us price it right without a visit.",
  ask_what: "Hi {first}, thanks for reaching out! What would you like done? A few photos help too.",
  nudge_1: "Hi {first}, just checking you saw my last message. Happy to get you a price as soon as I have the details.",
  nudge_3: "Hi {first}, still want a price on this? Send the address and a couple of photos whenever you're ready.",
  nudge_7: "Hi {first}, I'll close this out for now so I don't keep bugging you. If you still want it done, just reply here any time.",
} as const;

const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** Fill {first}, {job} and {link}. A missing first name drops "Hi {first}, " cleanly. */
export function fill(template: string, v: { name: string | null; job: string | null; link: string | null }): string {
  const first = firstName(v.name);
  let out = template;
  if (!first) out = out.replace(/^Hi \{first\},\s*/, "").replace(/,? \{first\}/g, "").replace(/\{first\}/g, "");
  out = out
    .replace(/\{first\}/g, first)
    .replace(/\{job\}/g, v.job || "project")
    .replace(/\{link\}/g, v.link ?? "");
  if (!first) out = out.charAt(0).toUpperCase() + out.slice(1);
  return out.replace(/\n+$/g, "").trim();
}

/** The words for a sequence touch. */
export function touchText(key: TouchKey | string, now: Date): { subject?: string; body: string } {
  const base = key.startsWith("M") && /^M\d+$/.test(key) ? monthlyKey(now) : key.split(":")[0];
  return TOUCH_TEXT[base] ?? TOUCH_TEXT.W35;
}

/** Never let a banned word or phrase out, whatever wrote the message. */
export function cleanWording(text: string): string {
  return text
    .replace(/\bweeds?\b/gi, "overgrowth")
    .replace(/\bon the schedule\b/gi, "booked")
    .replace(/it'?s Jace with JS Landscaping[.,!]?\s*/gi, "")
    .replace(/\s+—\s+/g, ", ");
}
