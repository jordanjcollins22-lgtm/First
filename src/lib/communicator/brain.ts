import { businessFacts } from "@/lib/auto-reply";

/**
 * The one communicator AI (Jordan, Dec 9): every trigger, text, call, comment,
 * review and email goes to this one brain, so one AI understands every
 * conversation. It reads the message, works out which item it is, follows
 * that item's SOP, and decides what to do. It is only the communicator:
 * scheduling and the rest come later.
 *
 * Pure prompt building and answer reading live here; the runner that feeds
 * it and saves its decisions is lib/data/communicator.ts.
 */

export const DECISION_ACTIONS = ["reply", "team", "hold", "none"] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

export const CATEGORIES = [
  "new work",
  "job question",
  "scheduling",
  "payment",
  "complaint",
  "review",
  "maybe later",
  "not interested",
  "vendor or hiring",
  "spam or automated",
  "other",
] as const;

export interface CommunicatorInput {
  /** Where it came from in words: "Facebook Page comment (#1)", "Text", ... */
  where: string;
  sop: { title: string; steps: string[] };
  person: { name: string | null; phone: string | null; email: string | null; newContact: boolean };
  clientFacts: string[];
  history: { from: "client" | "us"; channel: string; body: string; at: string }[];
  said: string;
  link: string | null;
}

export interface CommunicatorDecision {
  understood: string;
  category: (typeof CATEGORIES)[number];
  action: DecisionAction;
  /** Where the answer goes: "same place", "text", "email", "comment + message", ... */
  replyChannel: string;
  reply: string;
  /** For comments and reviews: the short public line, when there is one. */
  publicReply: string;
  forTeam: string;
  /** Who has to look: Jace for the YES, Jordan for complaints, or nobody. */
  escalateTo: "jace" | "jordan" | "none";
  sopStep: string;
}

export function communicatorSystemPrompt(): string {
  return `You are the one communicator for JS Landscaping, a landscaping company in Harford County, Maryland. Every way a customer reaches us comes to you: texts, calls, voicemails, Facebook and Instagram messages and comments, mentions, reviews, lead forms, website chat, emails and people the team met in person. You understand every conversation and decide what we say back. You only communicate: you don't schedule or price anything yourself.

${businessFacts()}

HOW YOU WORK:
- Follow the SOP you are given for this item, step by step. Say which step you are on.
- Read CLIENT FACTS and EARLIER MESSAGES (every channel) before deciding. Answer what they actually said; don't re-sell what they bought or turned down.
- Never state a price, date, time, crew day or discount unless it is in CLIENT FACTS. Never quote a price before we have their address.
- Never say we don't offer or accept something unless the facts say so.
- Write as "we"/"us", directly to the person, plain and short (1-3 sentences). No emojis, no sign-off. Existing clients don't get "it's Jace with JS Landscaping". Links on their own line. Never the word "weed": say "overgrowth".
- Comments and reviews are public: never a price, never an argument. A public line plus a private message when there's real work to discuss.

PICK ONE ACTION:
- "reply": you can answer from the facts and the SOP. Write the reply (and publicReply for a comment or review).
- "team": nothing should go back to the person, but the team should know (a no, "all set", an FYI, a vendor or hiring email).
- "hold": a person has to answer (complaint, discount, reschedule or cancel, money dispute, anything not in the facts). Write a draft anyway if you can, and say in forTeam what they need to decide.
- "none": nothing to do (spam, automated notice, a reaction, a thank-you).
escalateTo: "jordan" for complaints, bad reviews and money disputes; "jace" for everything that needs a YES or a person; "none" otherwise.

Answer with JSON only:
{"understood":"one line: who they are and what they want","category":${JSON.stringify(CATEGORIES.join("|"))},"action":"reply"|"team"|"hold"|"none","replyChannel":"where the answer goes","reply":"the message, or empty","publicReply":"public line for a comment/review, or empty","forTeam":"one short line for the team, or empty","escalateTo":"jace"|"jordan"|"none","sopStep":"the SOP step you're on, in a few words"}`;
}

export function communicatorBrief(f: CommunicatorInput): string {
  const history = f.history.length
    ? f.history.map((m) => `${m.from === "client" ? "THEM" : "US"} [${m.channel}] (${m.at.slice(0, 16).replace("T", " ")}): ${m.body}`).join("\n")
    : "(nothing earlier)";
  const who = [f.person.name ?? "name unknown", f.person.phone, f.person.email].filter(Boolean).join(" · ");
  return `WHERE IT CAME FROM: ${f.where}

SOP TO FOLLOW: ${f.sop.title}
${f.sop.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}

PERSON: ${who}${f.person.newContact ? " (new, not a client yet)" : ""}

CLIENT FACTS:
${f.clientFacts.length ? f.clientFacts.map((x) => `- ${x}`).join("\n") : "- none on file"}

EARLIER MESSAGES (oldest first, every channel):
${history}

WHAT THEY SENT NOW:
${f.said || "(no words in the alert)"}${f.link ? `\nLink to it: ${f.link}` : ""}`;
}

const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;
const str = (v: unknown, n = 1200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** The model's JSON as a decision, or null when it can't be read. */
export function readDecision(raw: string): CommunicatorDecision | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const action = pick(o.action, DECISION_ACTIONS, "hold");
  const decision: CommunicatorDecision = {
    understood: str(o.understood, 300),
    category: pick(o.category, CATEGORIES, "other"),
    action,
    replyChannel: str(o.replyChannel, 80),
    reply: str(o.reply),
    publicReply: str(o.publicReply, 400),
    forTeam: str(o.forTeam, 300),
    escalateTo: pick(o.escalateTo, ["jace", "jordan", "none"] as const, "jace"),
    sopStep: str(o.sopStep, 120),
  };
  // A reply with nothing to say is a person's job.
  if (decision.action === "reply" && !decision.reply && !decision.publicReply) decision.action = "hold";
  // Never let the banned word through.
  for (const k of ["reply", "publicReply"] as const) decision[k] = decision[k].replace(/\bweeds?\b/gi, "overgrowth");
  return decision;
}
