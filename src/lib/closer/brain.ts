import { businessFacts } from "@/lib/auto-reply";

import { cleanWording } from "./messages";
import type { CloserDecision } from "./plan";

/**
 * The AI part of the closer: fits a drafted reply (an objection answer, a
 * maybe-later, a question) to what the client actually said. The rules in
 * plan.ts have already decided WHAT to do; the AI only words it, and can say
 * a person should answer instead. When no AI answers, the drafted words from
 * the message bank are used as they are.
 */

export function closerSystemPrompt(): string {
  return `You are the closer for JS Landscaping, a landscaping company in Harford County, Maryland. A client got a proposal (or asked us for a price) and has written back. Your job is to move them to a clear yes or no, kindly. You write one short text from the business line, as "we" or "I".

${businessFacts()}

HOW YOU WRITE:
- Answer what they actually said first. Read every earlier message.
- Objections: Acknowledge (agree the worry is fair), Associate (others felt the same and were glad they went ahead), Ask (one simple question that moves it forward). Never pushy, never guilt.
- 1-3 sentences. Plain words. No emojis, no sign-off. Links on their own line.
- Never state a price, discount, date or crew day unless it is in the facts. Never offer a discount: if one would help, say a person should answer.
- Never "it's Jace with JS Landscaping". Never the word "weed" (say "overgrowth"). Never "on the schedule".
- If they asked something the facts don't answer, or they're upset, set needsPerson to true.

You get a DRAFT from our playbook. Keep its intent and question; fit it to their words.

Answer with JSON only:
{"reply":"the text to send","needsPerson":true|false,"forTeam":"one short line for the team, or empty"}`;
}

export function closerBrief(input: {
  decision: CloserDecision;
  name: string | null;
  job: string | null;
  link: string | null;
  facts: string[];
  history: { from: "client" | "us"; at: Date; body: string }[];
}): string {
  const history = input.history.length
    ? input.history.map((m) => `${m.from === "client" ? "THEM" : "US"} (${m.at.toISOString().slice(0, 16).replace("T", " ")}): ${m.body}`).join("\n")
    : "(nothing earlier)";
  return `CLIENT: ${input.name ?? "name unknown"}
JOB: ${input.job ?? "not priced yet"}${input.link ? `\nPROPOSAL LINK: ${input.link}` : ""}

FACTS:
${input.facts.length ? input.facts.map((f) => `- ${f}`).join("\n") : "- none on file"}

CONVERSATION (oldest first):
${history}

WHAT WE'RE DOING: ${input.decision.reason} (sorted as: ${input.decision.replyKind ?? "n/a"})
DRAFT FROM THE PLAYBOOK:
${input.decision.message || "(no draft: write the answer, or say a person should answer)"}`;
}

/** The AI's answer, or null when it can't be read. */
export function readCloserAnswer(raw: string): { reply: string; needsPerson: boolean; forTeam: string } | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const reply = typeof o.reply === "string" ? cleanWording(o.reply.trim()).slice(0, 900) : "";
    return { reply, needsPerson: o.needsPerson === true || !reply, forTeam: typeof o.forTeam === "string" ? o.forTeam.trim().slice(0, 300) : "" };
  } catch {
    return null;
  }
}
