/**
 * Text consent for the closer (Maryland's Stop the Spam Calls Act, in force
 * since Jan 1 2024): an automated sales text needs the person's prior express
 * written consent. Lawyers read the act as covering texts, so the closer
 * treats every unprompted follow-up text as needing a yes on file.
 *
 * - Answering a message they just sent us is a reply, not a solicitation: it
 *   goes either way.
 * - An unprompted follow-up text goes only with text consent "granted"
 *   (a ticked box that names automated texts, or their YES to our "OK to text
 *   you about your quote?"). Otherwise it goes by email when we have one, and
 *   when we don't, a person follows up by hand.
 * - Revoked (STOP) means no text at all, replies included, except the one
 *   unsubscribe confirmation.
 *
 * Pure. Not legal advice: confirm the reading with a lawyer before switch-on.
 */

import type { ConsentState } from "@/lib/client-consent";

import type { CloserDecision } from "./plan";

export interface ConsentFacts {
  sms: ConsentState;
  hasEmail: boolean;
}

export function applyTextConsent(d: CloserDecision, c: ConsentFacts): CloserDecision {
  const texts = d.channel === "sms" && (d.action === "send" || d.action === "call_task" || d.action === "close_lost" || d.action === "stop") && Boolean(d.message);
  if (!texts) return d;
  if (d.action === "stop") return d; // the STOP confirmation is required
  const isReply = d.stepKey.startsWith("REPLY:");
  if (c.sms === "revoked") return { ...d, action: d.action === "call_task" ? "call_task" : "none", channel: null, message: "", forTeam: [d.forTeam, "Not texted: they opted out of texts."].filter(Boolean).join(" "), reason: `${d.reason} (blocked: texts opted out)` };
  if (isReply || c.sms === "granted") return d;
  if (d.action === "call_task") {
    // Jace's hand-dialed call is fine; the "no answer" text is not without consent.
    return c.hasEmail
      ? { ...d, channel: "email", subject: d.subject ?? "Your proposal", forTeam: `${d.forTeam} No text consent on file, so the follow-up goes by email.`.trim() }
      : { ...d, message: "", channel: null, forTeam: `${d.forTeam} No text consent and no email: call only.`.trim() };
  }
  if (c.hasEmail) return { ...d, channel: "email", subject: d.subject ?? "Your proposal", reason: `${d.reason} (by email: no text consent on file)` };
  return { ...d, action: "team_task", channel: null, message: "", forTeam: `Follow up by hand (no text consent on file and no email). Draft: ${d.message}`, reason: `${d.reason} (no text consent)` };
}
