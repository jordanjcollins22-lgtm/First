"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";

import { isAccountManager } from "@/lib/affiliate-roles";
import { getCurrentProfile } from "@/lib/data/team";
import { addContactNote, isGhlConfigured } from "@/lib/ghl/client";
import { CALL_OUTCOMES, outcomeLabel, type CallOutcome } from "@/lib/lead-calls";
import { log } from "@/lib/log";
import { isOwnerLevel } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";

export type LeadCallResult = { ok: true } | { ok: false; error: string };

/**
 * Save how a call to a lead went and what they said. It also goes on the
 * HighLevel contact as a note, so it's there for whoever opens them next.
 */
export async function logLeadCall(input: {
  customerId: string | null;
  ghlContactId: string | null;
  phone: string | null;
  name: string;
  outcome: CallOutcome;
  note: string;
  callbackOn: string | null;
}): Promise<LeadCallResult> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Not signed in." };
  if (!isOwnerLevel(profile.roles) && !profile.roles.includes("admin") && !isAccountManager(profile.roles)) {
    return { ok: false, error: "Only the account manager or the owner can do this." };
  }
  if (!CALL_OUTCOMES.some((o) => o.key === input.outcome)) return { ok: false, error: "Pick how the call went." };
  const note = input.note.trim().slice(0, 4000);
  const talkedTo = input.outcome === "talked" || input.outcome === "wants_visit" || input.outcome === "not_interested";
  if (talkedTo && note.length < 3) return { ok: false, error: "Say what they said." };
  const callbackOn = input.callbackOn && /^\d{4}-\d{2}-\d{2}$/.test(input.callbackOn) ? input.callbackOn : null;
  if (input.outcome === "call_back" && !callbackOn) return { ok: false, error: "Pick the day to call back." };

  // lead_calls is newer than the generated types.
  const sb = (await createClient()) as unknown as SupabaseClient;
  const { error } = await sb.from("lead_calls").insert({
    organization_id: profile.organization_id,
    customer_id: input.customerId,
    ghl_contact_id: input.ghlContactId,
    phone: input.phone,
    lead_name: input.name.slice(0, 200),
    profile_id: profile.id,
    outcome: input.outcome,
    note: note || null,
    callback_on: callbackOn,
  });
  if (error) {
    log.warn("lead_calls.insert_failed", { error: error.message });
    return {
      ok: false,
      error: /lead_calls/.test(error.message) ? "Call notes aren't switched on yet (the 0395 SQL needs pasting)." : "That didn't save. Try again.",
    };
  }

  if (input.ghlContactId && isGhlConfigured) {
    const who = profile.first_name || profile.full_name || "Team";
    const body = [`Call (${who}): ${outcomeLabel(input.outcome)}`, callbackOn ? `Call back ${callbackOn}` : null, note || null].filter(Boolean).join("\n");
    await addContactNote(input.ghlContactId, body).catch((err) =>
      log.warn("lead_calls.ghl_note_failed", { error: err instanceof Error ? err.message : String(err) })
    );
  }
  revalidatePath("/sales");
  return { ok: true };
}
