"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/team";
import { refuseInDemo } from "@/lib/demo-mode";

/**
 * The office marking a client's referral reward as given (credit put on their
 * next job, or sent). Only once the friend's job is paid; admin and overhead
 * only, the same people who mark payouts.
 */
export async function markReferralRewardGiven(jobId: string, given: boolean): Promise<{ ok: boolean; error?: string }> {
  await refuseInDemo();
  const profile = await getCurrentProfile();
  if (!profile || !(profile.roles.includes("admin") || profile.roles.includes("overhead"))) {
    return { ok: false, error: "Only the office can mark rewards." };
  }
  const db = createAdminClient() as unknown as SupabaseClient;
  const { data: job } = await db
    .from("jobs")
    .select("id, referred_by_customer_id, property:properties(customer:customers(organization_id))")
    .eq("id", jobId)
    .maybeSingle();
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const property = one(job?.property as unknown as { customer: unknown } | null);
  const orgId = (one(property?.customer as { organization_id: string } | null) as { organization_id: string } | null)?.organization_id;
  if (!job || orgId !== profile.organization_id || !job.referred_by_customer_id) {
    return { ok: false, error: "That referral wasn't found." };
  }
  const { error } = await db
    .from("jobs")
    .update({ referral_reward_given_at: given ? new Date().toISOString() : null })
    .eq("id", jobId);
  if (error) return { ok: false, error: "Couldn't save that. Try again." };
  revalidatePath("/admin/payments");
  return { ok: true };
}
