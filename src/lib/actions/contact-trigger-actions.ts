"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";

import { QUICK_ADD_ITEMS } from "@/lib/contact-triggers/catalog";
import { recordContactEvent } from "@/lib/data/contact-events";
import { getCurrentProfile } from "@/lib/data/team";
import { refuseInDemo } from "@/lib/demo-mode";
import { createAdminClient } from "@/lib/supabase/admin";

type Result = { ok: true; message: string } | { ok: false; error: string };

/**
 * Quick-add (items 45, 49, 50, 51): somebody on the team met a customer in
 * person, or a partner or affiliate handed one over. This is that trigger.
 */
export async function quickAddContact(input: { item: string; name: string; phone: string; note: string }): Promise<Result> {
  await refuseInDemo();
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Sign in again, then try." };
  const item = QUICK_ADD_ITEMS.find((i) => i.key === input.item);
  if (!item) return { ok: false, error: "Pick where you met them." };
  const name = input.name.trim();
  const phone = input.phone.trim();
  if (!name && !phone) return { ok: false, error: "Add their name or phone number." };
  const outcome = await recordContactEvent(createAdminClient() as unknown as SupabaseClient, {
    organizationId: profile.organization_id,
    item: item.key,
    source: "quick_add",
    personName: name || null,
    phone: phone || null,
    body: input.note.trim() || null,
    createdBy: profile.id,
  });
  if (outcome !== "saved") return { ok: false, error: "Couldn't save that. Try again." };
  revalidatePath("/triggers");
  return { ok: true, message: `Saved: #${item.n} ${item.label}.` };
}
