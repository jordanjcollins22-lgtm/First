import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { cleanReferralCode, firstNameOf, makeReferralCode } from "@/lib/client-referral";

// The referral columns are newer than the generated types.
const untyped = (c: unknown) => c as SupabaseClient;

type Admin = ReturnType<typeof createAdminClient>;

/**
 * The client's own code, made the first time it is asked for.
 *
 * Best-effort: before the migration is pasted, or on any failure, there is
 * simply no share block, and the confirmation page still says the booking
 * went through.
 */
export async function ensureCustomerReferralCode(admin: Admin, customerId: string): Promise<{ code: string; name: string } | null> {
  const db = untyped(admin);
  const { data: customer, error } = await db.from("customers").select("id, name, referral_code").eq("id", customerId).maybeSingle();
  if (error || !customer) return null;
  if (customer.referral_code) return { code: customer.referral_code as string, name: customer.name as string };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = makeReferralCode(customer.name as string);
    const { data: claimed, error: updateError } = await db
      .from("customers")
      .update({ referral_code: code })
      .eq("id", customerId)
      // Only if nobody else made one a moment ago, so a code already shared is never replaced.
      .is("referral_code", null)
      .select("referral_code")
      .maybeSingle();
    if (claimed?.referral_code) return { code: claimed.referral_code as string, name: customer.name as string };
    if (!updateError) {
      const { data: again } = await db.from("customers").select("referral_code").eq("id", customerId).maybeSingle();
      return again?.referral_code ? { code: again.referral_code as string, name: customer.name as string } : null;
    }
    if (!/duplicate|unique/i.test(updateError.message)) return null;
  }
  return null;
}

/** The client behind a proposal's job, with their code. */
export async function referralCodeForJob(admin: Admin, jobId: string): Promise<{ code: string; name: string } | null> {
  try {
    const { data: job } = await admin.from("jobs").select("property:properties(customer_id)").eq("id", jobId).maybeSingle();
    const property = job?.property as { customer_id?: string } | { customer_id?: string }[] | null | undefined;
    const customerId = Array.isArray(property) ? property[0]?.customer_id : property?.customer_id;
    if (!customerId) return null;
    return await ensureCustomerReferralCode(admin, customerId);
  } catch (err) {
    console.warn("referral code not made:", err);
    return null;
  }
}

/** Who sent this friend, from the code on their link. Only a code we issued, in this business. */
export async function resolveFriendCode(admin: Admin, organizationId: string, code: string | null | undefined): Promise<{ customerId: string; firstName: string } | null> {
  const wanted = cleanReferralCode(code);
  if (!wanted) return null;
  try {
    const { data } = await untyped(admin)
      .from("customers")
      .select("id, name")
      .eq("organization_id", organizationId)
      .ilike("referral_code", wanted)
      .maybeSingle();
    if (!data) return null;
    return { customerId: data.id as string, firstName: firstNameOf(data.name as string) };
  } catch {
    return null;
  }
}

export interface ClientReferralRow {
  jobId: string;
  jobName: string;
  referrerId: string;
  referrerName: string;
  friendName: string;
  createdAt: string;
  /** When the friend's job was paid; the reward is owed from then. */
  paidAt: string | null;
  rewardGivenAt: string | null;
}

/** Every job a client's link brought in, newest first, for the Money page. */
export async function listClientReferrals(organizationId: string): Promise<ClientReferralRow[]> {
  const db = untyped(createAdminClient());
  const { data: jobs, error } = await db
    .from("jobs")
    .select("id, name, created_at, referred_by_customer_id, referral_reward_given_at, property:properties!inner(customer:customers!inner(name, organization_id)), proposal:job_proposals(paid_at)")
    .not("referred_by_customer_id", "is", null)
    .eq("property.customer.organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !jobs?.length) return [];

  const referrerIds = [...new Set(jobs.map((j) => j.referred_by_customer_id as string))];
  const { data: referrers } = await db.from("customers").select("id, name").in("id", referrerIds);
  const names = new Map((referrers ?? []).map((r) => [r.id as string, r.name as string]));

  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  return jobs.map((j) => {
    const property = one(j.property as unknown as { customer: { name: string } | { name: string }[] } | null);
    const customer = one(property?.customer ?? null);
    const proposal = one(j.proposal as unknown as { paid_at: string | null } | { paid_at: string | null }[] | null);
    return {
      jobId: j.id as string,
      jobName: (j.name as string) ?? "",
      referrerId: j.referred_by_customer_id as string,
      referrerName: names.get(j.referred_by_customer_id as string) ?? "A client",
      friendName: customer?.name ?? "",
      createdAt: j.created_at as string,
      paidAt: proposal?.paid_at ?? null,
      rewardGivenAt: (j.referral_reward_given_at as string | null) ?? null,
    };
  });
}
