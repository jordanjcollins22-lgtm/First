"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/team";
import { refuseInDemo } from "@/lib/demo-mode";
import { canSeeJobMoney } from "@/lib/roles";

type Result = { ok: true; message: string } | { ok: false; error: string };

/**
 * Close a customer's ticket (Jordan, Nov 28). Their messages on it are
 * marked handled, and the next time they write in a new ticket opens.
 * The account manager and the owner can close; nobody else.
 */
export async function closeTicket(ticketId: string, note?: string): Promise<Result> {
  await refuseInDemo();
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Sign in again, then try." };
  if (!canSeeJobMoney(profile.roles)) return { ok: false, error: "Only the account manager or the owner can close tickets." };

  const admin = createAdminClient() as unknown as SupabaseClient;
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("message_tickets")
    .update({
      status: "closed",
      closed_at: now,
      closed_by: profile.id,
      closed_by_name: profile.full_name,
      close_note: note?.trim() ? note.trim().slice(0, 500) : null,
    })
    .eq("id", ticketId)
    .eq("organization_id", profile.organization_id)
    .eq("status", "open")
    .select("id, contact_name");
  if (error) return { ok: false, error: "Couldn't close that. Try again." };
  if (!data?.length) return { ok: false, error: "That ticket is already closed." };

  await admin
    .from("ghl_inbound_messages")
    .update({ handled_at: now })
    .eq("ticket_id", ticketId)
    .is("handled_at", null);

  revalidatePath("/tickets");
  const name = (data[0] as { contact_name: string | null }).contact_name;
  return { ok: true, message: `Closed${name ? ` ${name}'s ticket` : ""}.` };
}
