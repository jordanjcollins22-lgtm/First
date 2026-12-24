/**
 * The rules for answering a client within minutes (Jordan, Dec 7: "we need
 * a system that responds in under 5 minutes, not lets us know in under 5
 * minutes").
 *
 * Pure: what to say, whether the AI's answer is safe to send, and what the
 * team is told. lib/data/auto-reply.ts does the reading and sending.
 *
 * The floor never needs the AI: if Gemini is down, out of credit, or writes
 * something that fails the checks below, the client still gets a short
 * holding reply and Jace and Jordan get a text.
 */

/**
 * simple: the AI answers what the facts cover (new leads, booking, when
 *   we're coming, payment and lights questions); everything else gets a
 *   holding reply and the team is texted.
 * all: the AI answers everything itself; the team is still texted when it
 *   flags something for a person.
 * hold: every message gets the holding reply; people write every answer.
 * off: nothing is sent.
 */
export type AutoReplyMode = "simple" | "all" | "hold" | "off";

export function autoReplyMode(raw = process.env.AUTO_REPLY_MODE): AutoReplyMode {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "all" || v === "hold" || v === "off" || v === "simple" ? v : "simple";
}

/** The hour (0-23) in Maryland. */
export function marylandHour(now: Date): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(h) % 24;
}

/** Night in Maryland: 9 PM to 7 AM. Clients still get an answer; the team isn't texted until 7. */
export function isNight(now: Date): boolean {
  const h = marylandHour(now);
  return h >= 21 || h < 7;
}

/** "Ok", "thanks!", a thumbs up, an iPhone reaction: nothing to answer. */
export function isAckOnly(body: string): boolean {
  const t = body.trim().toLowerCase();
  if (!t) return true;
  if (/^(liked|loved|laughed at|emphasized|disliked|questioned|reacted .{1,4} to)\s/.test(t)) return true;
  const stripped = t.replace(/[\s.!,]+/g, " ").trim();
  if (/^[\p{Extended_Pictographic}‍️\s]+$/u.test(stripped)) return true;
  return /^(ok|okay|k|kk|thanks|thank you|thank u|thx|ty|great|perfect|sounds good|cool|got it|will do|awesome|yes thanks|ok thanks|ok thank you|thanks so much|thank you so much|appreciate it|you too|same to you)( (so much|again|jace|guys))?$/.test(stripped);
}

/** "We got it" for when a person needs to answer. First person, no promises we can't keep. */
/**
 * Without the AI's read: does this look like the client asked for something
 * (a question or a request), so a "we'll get back to you" fits? A closing
 * ("We have it taken care of. Thank you.") or an FYI gets no holding reply.
 */
export function looksLikeAsk(texts: string[]): boolean {
  const t = texts.join(" \n ").toLowerCase();
  if (t.includes("?")) return true;
  if (/\b(taken care of|took care of|went with|all set|no thanks|not interested|never ?mind|we'?re good|hired someone|found someone)\b/.test(t)) return false;
  return /\b(can you|could you|would you|can we|please|need|want|looking for|interested in|quote|estimate|price|how much|when|call me|give me a call|send me|let me know)\b/.test(t);
}

export function holdingReply(input: { firstName: string | null; newContact: boolean; now: Date; midConversation?: boolean }): string {
  const when0 = isNight(input.now) ? "We'll get back to you first thing in the morning." : "We'll get back to you shortly.";
  // Mid-conversation, no name and no "Hi" (Jordan, Dec 5: the name every time "sounds weird").
  if (input.midConversation) return `Got it, thanks! ${when0}`;
  const hi = input.firstName ? `Hi ${input.firstName}, ` : "Hi, ";
  const thanks = input.newContact ? "thanks for reaching out to JS Landscaping!" : "thanks for your message!";
  const when = isNight(input.now) ? "We'll get back to you first thing in the morning." : "We'll get back to you shortly.";
  return `${hi}${thanks} ${when}`;
}

export const BOOK_LINK = "https://app.jslandscapingmd.com/book";
export const LIGHTS_LINK = "https://app.jslandscapingmd.com/lights";

/** What every answer has to stand on. Nothing else about the business is true unless the facts below say so. */
/** What is true about the business: the one list every AI answer is held to. */
export function businessFacts(): string {
  return `THE BUSINESS (only these facts are true; never invent others):
- Services: landscaping (mulch, beds, planting, shrubs and trimming, cleanups, leaf removal, overgrowth removal, storm cleanup), snow plowing and salting, Christmas lights installs, junk removal.
- We work in Harford County (Bel Air, Abingdon, Forest Hill, Fallston, Aberdeen, Havre de Grace, Edgewood, Joppa, Jarrettsville) plus nearby Perry Hall and northeast Baltimore County. Outside that, say we may not reach them and a person will confirm.
- Snow removal: we're booking snow removal and snow melt treatments for the winter now. Plowing is billed per storm, by how bad the storm is. We only take plowing clients who also pre-book snow melt.
- Estimates: the on-site evaluation is free right now. Book online at ${BOOK_LINK}. Or they can text their address, what they need done, and a few photos, and we'll price it.
- Christmas lights: warm white C9 LED bulbs. This year (2026) clients keep the lights; this is the only year that's true. January takedown is included. Bulbs that go out in the first year are replaced free. No sales tax (it's a service). Storage is $75 a year. Lights blown down by wind are a paid service call. Lights page: ${LIGHTS_LINK}
- Payment: card or bank (ACH, free to the client) through the pay link on their proposal; Zelle (ask which phone number they'd like the Zelle request sent to, and we send it); or cash or check dropped at our office, 835 Flanagan Way, Aberdeen (next to Ripken Stadium).
- The account manager is Jace.`;
}

export function autoReplySystemPrompt(mode: AutoReplyMode): string {
  return `You answer text messages for JS Landscaping, a landscaping company in Harford County, Maryland. You are texting from the business line, as "we". A client or lead has just written to us. Decide what to do and write the reply.

${businessFacts()}

RULES:
- Never state a price, date, time, crew day or discount unless it is written in CLIENT FACTS below. Never guess when we're coming.
- Never quote a price before we have their address.
- Never mention bulb spacing.
- Never say we don't offer, accept or do something unless the facts above say so. If you aren't sure, use "hold".
- Write as "we"/"us", to the client directly ("you"). Never talk about the client in the third person and never describe what you are doing.
- Plain, warm, short: 1-3 short sentences, under 320 characters. No emojis, no sign-off, no "this is Jace", no "JS Landscaping here" unless they are a brand-new contact.
- If we texted them in the last day (see EARLIER MESSAGES), don't use their name and don't open with "Hi": go straight to the point.
- Links go on their own line, as plain text.
- Never use the word "weed": say "overgrowth".

WHAT TO DO (pick one action):
- "answer": you can fully answer from the facts above and CLIENT FACTS. Typical: a new lead asking for an estimate or a price (ask for their address, what they need and photos, and give the booking link), "when are you coming" when the date is in CLIENT FACTS, how to pay, lights questions the facts cover, "can you do X" for a service we offer.
- "team": the client is wrapping up or just telling us something, and nothing should be texted back automatically, but a person should see it. Typical: any no, decline or "not now", "we have it taken care of", "went with someone else", "all set", "thanks, we'll let you know", an FYI or update with no question in it, a subcontractor or vendor sending us a quote or info. The client gets NO reply; the team is texted. When unsure between "team" and "hold", pick "team" if the client didn't ask for anything.
- "hold": the client asked something or wants something done, and a person has to answer it. Typical: complaints or anything upset, a problem with work we did, price pushback or asking for a discount, reschedule or cancel requests, a question the facts don't cover, a date/price we don't have, anything legal, money owed disputes, hiring or vendor questions.
- "none": nothing to answer (a thank-you, "ok", a reaction, an automated message, spam, or a message clearly meant for someone else).
${mode === "all" ? '\nThis business has chosen to have you ANSWER as much as possible. Use "hold" only for complaints, money disputes, cancellations and legal matters; for everything else write the best answer you can from the facts, and say a person will confirm anything you cannot.\n' : ""}
Answer with JSON only:
{"action":"answer"|"hold"|"team"|"none","reply":"the text to send (empty for none)","topic":"2-5 words","for_team":"one short line on what a person needs to do, or empty"}`;
}

export interface AutoReplyFacts {
  name: string | null;
  newContact: boolean;
  clientFacts: string[];
  history: { from: "client" | "us"; body: string; at: string }[];
  latest: string[];
}

export function autoReplyBrief(f: AutoReplyFacts): string {
  const history = f.history.length
    ? f.history.map((m) => `${m.from === "client" ? "CLIENT" : "US"} (${m.at.slice(0, 16).replace("T", " ")}): ${m.body}`).join("\n")
    : "(no earlier messages)";
  return `CONTACT: ${f.name ?? "unknown name"}${f.newContact ? " (brand-new contact, not a client yet)" : ""}

CLIENT FACTS:
${f.clientFacts.length ? f.clientFacts.map((x) => `- ${x}`).join("\n") : "- none on file"}

EARLIER MESSAGES (oldest first):
${history}

NEW MESSAGE(S) TO ANSWER:
${f.latest.join("\n")}`;
}

export interface AutoReplyAnswer {
  action: "answer" | "hold" | "team" | "none";
  reply: string;
  topic: string;
  forTeam: string;
}

/** The model's JSON, or null when it isn't readable. */
export function readAutoReply(raw: string): AutoReplyAnswer | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const action = o.action === "answer" || o.action === "hold" || o.action === "team" || o.action === "none" ? o.action : null;
    if (!action) return null;
    const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    return { action, reply: s(o.reply), topic: s(o.topic).slice(0, 60), forTeam: s(o.for_team).slice(0, 200) };
  } catch {
    return null;
  }
}

/**
 * Whether an answer is safe to send without a person. Returns the reason it
 * isn't, or null. Catches what bad answers looked like in testing: talking
 * about the client in the third person, describing itself, made-up amounts.
 */
export function replyProblem(reply: string, factsText: string): string | null {
  const r = reply.trim();
  if (r.length < 8) return "too short";
  if (r.length > 480) return "too long";
  if (/\bweeds?\b/i.test(r)) return "says weed";
  if (/\b(the client|the customer|the lead|the homeowner)\b/i.test(r)) return "third person";
  if (/\b(them|they|their|he|she)\b/i.test(r) && !/\byou(r)?\b/i.test(r)) return "third person";
  if (/\b(as an ai|i am an ai|language model|i'm an ai|json)\b/i.test(r)) return "talks about itself";
  if (/\b(it'?s|this is) jace\b/i.test(r)) return "says it is Jace";
  for (const amount of r.match(/\$\s?\d[\d,]*(\.\d+)?/g) ?? []) {
    const digits = amount.replace(/[^\d.]/g, "").replace(/\.0+$/, "");
    if (!factsText.replace(/,/g, "").includes(digits)) return `amount ${amount} not in the facts`;
  }
  for (const link of r.match(/https?:\/\/\S+/g) ?? []) {
    const clean = link.replace(/[).,]+$/, "");
    if (!clean.startsWith("https://app.jslandscapingmd.com/") && !factsText.includes(clean)) return `link ${clean} not ours`;
  }
  return null;
}

export function firstNameOf(name: string | null): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /\d/.test(first) || first.length < 2) return null;
  // Caller-ID names come in capitals and cut short ("WILLIA"): only use a normal-looking one.
  if (first === first.toUpperCase()) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** The text Jace and Jordan get when a person has to step in. */
export function staffAlertText(input: {
  who: string;
  said: string;
  weReplied: string | null;
  forTeam: string | null;
  link: string;
  again?: boolean;
}): string {
  const head = input.again ? "STILL NEEDS A REPLY (5 min)" : "NEEDS YOU";
  const said = input.said.length > 220 ? `${input.said.slice(0, 217)}...` : input.said;
  const lines = [`${head}: ${input.who} wrote: "${said}"`];
  if (input.weReplied) lines.push(`We sent: "${input.weReplied}"`);
  if (input.forTeam) lines.push(`To do: ${input.forTeam}`);
  lines.push(input.link);
  return lines.join("\n");
}

/** The text Jace and Jordan get for a new lead the app already answered. */
export function newLeadText(input: { who: string; said: string; weReplied: string; link: string }): string {
  const said = input.said.length > 200 ? `${input.said.slice(0, 197)}...` : input.said;
  return `NEW LEAD: ${input.who} wrote: "${said}"\nWe answered: "${input.weReplied}"\n${input.link}`;
}

/** The text a person gets the moment they ask for an estimate on /book. */
export function bookingClientText(input: { firstName: string | null; kind: "visit" | "photo_quote" | "lead"; visitWhen: string | null }): string {
  const hi = input.firstName ? `Hi ${input.firstName}, ` : "Hi, ";
  if (input.kind === "visit") {
    return `${hi}thanks for booking with JS Landscaping! You're set for your free evaluation${input.visitWhen ? ` ${input.visitWhen}` : ""}. Reply here any time with questions or photos.`;
  }
  if (input.kind === "photo_quote") {
    return `${hi}thanks for asking JS Landscaping for an estimate! We emailed you a link to add photos so we can price it. You can also just text the photos here.`;
  }
  return `${hi}thanks for asking JS Landscaping for an estimate! We'll text you shortly to set it up. If it helps, text a few photos of the area here.`;
}

/** The text Jace and Jordan get the moment somebody asks for an estimate on /book. */
export function bookingStaffText(input: {
  name: string;
  phone: string;
  address: string;
  kind: "visit" | "photo_quote" | "lead";
  visitWhen: string | null;
  services: string[];
  source: string;
  clientUrl: string;
  weTexted: boolean;
}): string {
  const what = input.kind === "visit" ? `booked a visit${input.visitWhen ? ` ${input.visitWhen}` : ""}` : input.kind === "photo_quote" ? "asked for a photo quote" : "asked for an estimate";
  const lines = [`NEW ESTIMATE REQUEST: ${input.name} ${what}.`, `${input.phone} · ${input.address}`];
  if (input.services.length) lines.push(`Wants: ${input.services.join(", ")}`);
  lines.push(`From: ${input.source}`);
  lines.push(input.weTexted ? "We already texted them a thank-you. Call or text them now." : "We could NOT text them. Call them now.");
  lines.push(input.clientUrl);
  return lines.join("\n");
}

/**
 * Where somebody stopped in the instant-estimate funnel, in words, from the
 * funnel steps the page records (lead, map_opened, map_tapped, map_sent,
 * estimate_viewed, pay_started, paid).
 */
export function leadStage(input: { steps: string[]; totalCents: number | null; depositCents: number | null; paid: boolean; visitBooked: boolean }): {
  done: boolean;
  words: string;
} {
  if (input.paid || input.visitBooked) return { done: true, words: input.paid ? "paid" : "visit booked" };
  const has = (s: string) => input.steps.includes(s);
  const dollars = (c: number | null) => (c == null ? null : `$${Math.round(c / 100).toLocaleString("en-US")}`);
  if (has("pay_started")) return { done: false, words: `started to pay${dollars(input.depositCents) ? ` the ${dollars(input.depositCents)} deposit` : ""} and didn't finish` };
  if (has("estimate_viewed") || input.totalCents != null) {
    const price = dollars(input.totalCents);
    return { done: false, words: `saw their price${price ? ` (${price})` : ""} and didn't pay a deposit` };
  }
  if (has("map_sent")) return { done: false, words: "got a price but never opened it" };
  if (has("map_tapped")) return { done: false, words: "marked the map but didn't get a price" };
  return { done: false, words: "left their details but didn't mark the map" };
}

/** The text Jace and Jordan get when somebody stops partway through the instant estimate. */
export function stalledLeadText(input: { name: string; phone: string | null; address: string; stage: string; link: string }): string {
  return [`STOPPED PARTWAY: ${input.name} ${input.stage}.`, `${input.phone ?? "no phone"} · ${input.address}`, "Call or text them now.", input.link].join("\n");
}
