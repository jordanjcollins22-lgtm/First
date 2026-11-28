"use server";

import { revalidatePath } from "next/cache";

import { decideLeadQuote, loadLeadQuote } from "@/lib/data/lead-quote";
import { getCurrentProfile } from "@/lib/data/team";

export type LeadDecisionResult = { ok: true; status: "sent" | "declined" } | { ok: false; error: string };

/**
 * Yes or No on a lead's price, from the page the account manager was texted.
 * The token in the link is the key (it is long and random); whoever is
 * signed in is recorded when there is someone.
 */
export async function answerLeadQuote(input: {
  token: string;
  decision: "yes" | "no";
  message?: string;
  reason?: string;
}): Promise<LeadDecisionResult> {
  const quote = await loadLeadQuote(input.token);
  if (!quote) return { ok: false, error: "That lead link doesn't work any more." };
  if (input.decision === "no" && !input.reason?.trim()) return { ok: false, error: "Say why, in a few words." };
  const profile = await getCurrentProfile().catch(() => null);
  const result = await decideLeadQuote({
    quote,
    decision: input.decision,
    by: profile?.full_name ?? "lead link",
    message: input.message,
    reason: input.reason,
  });
  revalidatePath(`/lead/${input.token}`);
  return result;
}
