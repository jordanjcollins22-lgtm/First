/**
 * Did the client say yes or no to their proposal? (Jordan, Dec 30: "proposal
 * yes or no's should be automatically tracked, either from transcripts or
 * messages.") Read from what they actually said: a text, an email, a call
 * transcript, or their tap on the proposal page.
 *
 * Only a clear answer counts. An objection ("too expensive", "let me think")
 * is not a no, and anything unclear stays "no answer yet" rather than a guess.
 * Recording only: nothing here changes the proposal or sends anything.
 *
 * Pure: the rules and the AI prompt. The runner is lib/data/proposal-answers.ts.
 */

import { sortReply } from "./sort-reply";

export type ProposalAnswer = "yes" | "no" | "no_answer";
export type AnswerSource = "text" | "email" | "call" | "proposal_page";

export interface ReadAnswer {
  answer: ProposalAnswer;
  reason: string;
  /** Their words that show it. */
  quote: string;
}

/** The rules' reading of a short written reply, or null when only the AI can tell. */
export function ruleAnswer(text: string): ReadAnswer | null {
  const t = text.trim();
  if (!t) return { answer: "no_answer", reason: "", quote: "" };
  const kind = sortReply(t);
  const quote = t.slice(0, 240);
  if (kind === "yes") return { answer: "yes", reason: "Said yes in writing.", quote };
  if (kind === "hired_other") return { answer: "no", reason: "Hired someone else.", quote };
  if (kind === "soft_no") return { answer: "no", reason: "Said no thanks.", quote };
  if (kind === "opt_out") return { answer: "no", reason: "Asked us to stop contacting them.", quote };
  if (kind === "ack") return { answer: "no_answer", reason: "", quote };
  // Objections, maybe-later, questions and anything else: a person or the AI reads it.
  return null;
}

export function answerSystemPrompt(): string {
  return `You read what a client said about a landscaping proposal they were sent, and say whether it is a clear YES (they want to go ahead), a clear NO (they are not doing it with us), or NO_ANSWER.

Rules:
- Only a clear decision counts. "Too expensive", "let me think", "talk to my wife", "maybe in spring", questions, scheduling talk: NO_ANSWER, unless they also clearly decided.
- "Went with someone else", "we decided not to", "we'll pass", "not interested": NO.
- "Let's do it", "go ahead", "we accept", agreeing to a start day or to pay: YES.
- In a call transcript, only the CLIENT's decision counts, not what our side proposed.
- If the words are about a different job or proposal than the one given, NO_ANSWER.
- The reason is one short plain sentence in our words, e.g. "Price too high, went with a cheaper company." Never invent a reason they didn't give: say "No reason given."
- quote = their exact words that show the decision (under 200 characters), or empty.

Answer with JSON only: {"answer":"yes"|"no"|"no_answer","reason":"...","quote":"..."}`;
}

export function answerBrief(input: { job: string; sentAt: Date; source: AnswerSource; at: Date; text: string }): string {
  return `PROPOSAL: ${input.job} (sent ${input.sentAt.toISOString().slice(0, 10)})
SOURCE: ${input.source === "call" ? "phone call transcript" : input.source} on ${input.at.toISOString().slice(0, 16).replace("T", " ")}

WHAT WAS SAID:
${input.text.slice(0, 12000)}`;
}

export function readAnswer(raw: string): ReadAnswer | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const a = String(o.answer ?? "").toLowerCase();
    const answer: ProposalAnswer = a === "yes" ? "yes" : a === "no" ? "no" : "no_answer";
    const reason = typeof o.reason === "string" ? o.reason.trim().slice(0, 300) : "";
    const quote = typeof o.quote === "string" ? o.quote.trim().slice(0, 240) : "";
    // A yes or no with nothing to show for it is a guess.
    if (answer !== "no_answer" && !quote) return { answer: "no_answer", reason: "", quote: "" };
    return { answer, reason: answer === "no_answer" ? "" : reason || "No reason given.", quote };
  } catch {
    return null;
  }
}

/** A call transcript as GoHighLevel returns it (sentences per channel), as plain lines. */
export function transcriptText(payload: unknown): string {
  const rows = Array.isArray(payload) ? payload : Array.isArray((payload as { transcription?: unknown })?.transcription) ? (payload as { transcription: unknown[] }).transcription : [];
  return (rows as { mediaChannel?: number | string; transcript?: string; sentenceIndex?: number }[])
    .filter((r) => typeof r.transcript === "string" && r.transcript.trim())
    .sort((a, b) => (a.sentenceIndex ?? 0) - (b.sentenceIndex ?? 0))
    .map((r) => `Speaker ${r.mediaChannel ?? "?"}: ${r.transcript!.trim()}`)
    .join("\n");
}

/** The answer that stands for a proposal: the latest clear one, else "no answer yet". */
export function standingAnswer<T extends { answer: ProposalAnswer; source_at: string }>(rows: T[]): T | null {
  return rows.filter((r) => r.answer !== "no_answer").sort((a, b) => b.source_at.localeCompare(a.source_at))[0] ?? null;
}
