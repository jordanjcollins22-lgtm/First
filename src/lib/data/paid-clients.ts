import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { addContactTags, contactIdByPhone, contactIdsWithTag, removeContactTags } from "@/lib/ghl/client";

/**
 * Clients who already paid or accepted never get "would you like to move
 * forward" follow-ups again (Jordan, Dec 8: Cindi Kelly paid $825 on Dec 4 and
 * still got Jace's move-forward text on Dec 7, because the HighLevel list he
 * texted from didn't know she had paid).
 *
 * Two halves:
 * - the app's own follow-ups and lists ask isRecentlyPaid / recentlyPaidCustomerIds;
 * - HighLevel gets a "paid-client" tag on every such contact and loses the
 *   lead tags, so a tag list or smart list there can't pick them up either.
 */
export const PAID_CLIENT_TAG = "paid-client";

/** Lead tags taken off a contact once they pay: these are what sales batches are worked from. */
export const LEAD_TAGS_DROPPED_ON_PAY = ["fb-lights-lead"] as const;

/** How long after a payment or acceptance someone counts as a paid client. */
export const PAID_WINDOW_DAYS = 90;

const DAY = 86_400_000;

/**
 * Every customer who paid anything, or accepted or paid a proposal, in the
 * last PAID_WINDOW_DAYS days.
 */
export async function recentlyPaidCustomerIds(
  db: SupabaseClient,
  organizationId: string,
  now: Date = new Date()
): Promise<Set<string>> {
  const since = new Date(now.getTime() - PAID_WINDOW_DAYS * DAY).toISOString();
  const [{ data: pays, error: paysError }, { data: props, error: propsError }] = await Promise.all([
    db
      .from("payments")
      .select("customer_id, job:jobs(property:properties(customer_id))")
      .eq("organization_id", organizationId)
      .gte("received_at", since)
      .limit(5000),
    db
      .from("job_proposals")
      .select("status, paid_at, responded_at, job:jobs!inner(property:properties!inner(customer_id))")
      .eq("organization_id", organizationId)
      .or(`paid_at.gte.${since},and(status.eq.accepted,responded_at.gte.${since})`)
      .limit(5000),
  ]);
  if (paysError) throw new Error(`Could not read payments: ${paysError.message}`);
  if (propsError) throw new Error(`Could not read proposals: ${propsError.message}`);

  type JobRef = { property: { customer_id: string | null } | null } | null;
  const ids = new Set<string>();
  for (const p of (pays ?? []) as unknown as { customer_id: string | null; job: JobRef }[]) {
    const id = p.customer_id ?? p.job?.property?.customer_id ?? null;
    if (id) ids.add(id);
  }
  for (const p of (props ?? []) as unknown as { job: JobRef }[]) {
    const id = p.job?.property?.customer_id ?? null;
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Keeps HighLevel's "paid-client" tag on exactly the contacts who paid or
 * accepted in the last PAID_WINDOW_DAYS days, and takes the lead tags off
 * them. Run from the every-minute message sweep, every 10 minutes.
 */
export async function syncPaidClientTags(
  organizationId: string
): Promise<{ added: number; removed: number; leadTagsDropped: number; paid: number }> {
  const admin = createAdminClient() as unknown as SupabaseClient;
  const paidIds = [...(await recentlyPaidCustomerIds(admin, organizationId))];

  const wanted = new Set<string>();
  for (let i = 0; i < paidIds.length; i += 200) {
    const { data, error } = await admin
      .from("customers")
      .select("id, phone, ghl_contact_id")
      .in("id", paidIds.slice(i, i + 200));
    if (error) throw new Error(`Could not read customers: ${error.message}`);
    for (const c of (data ?? []) as { id: string; phone: string | null; ghl_contact_id: string | null }[]) {
      let id = c.ghl_contact_id;
      if (!id && c.phone) id = await contactIdByPhone(c.phone).catch(() => null);
      if (id) wanted.add(id);
    }
  }

  const tagged = new Set(await contactIdsWithTag(PAID_CLIENT_TAG));
  let added = 0;
  let removed = 0;
  let leadTagsDropped = 0;
  for (const id of wanted) {
    if (tagged.has(id)) continue;
    await addContactTags(id, [PAID_CLIENT_TAG])
      .then(() => (added += 1))
      .catch((e) => log.warn("paid-client.tag-failed", { error: String(e) }));
  }
  for (const id of tagged) {
    if (wanted.has(id)) continue;
    await removeContactTags(id, [PAID_CLIENT_TAG])
      .then(() => (removed += 1))
      .catch((e) => log.warn("paid-client.untag-failed", { error: String(e) }));
  }
  for (const tag of LEAD_TAGS_DROPPED_ON_PAY) {
    for (const id of await contactIdsWithTag(tag)) {
      if (!wanted.has(id)) continue;
      await removeContactTags(id, [tag])
        .then(() => (leadTagsDropped += 1))
        .catch((e) => log.warn("paid-client.lead-untag-failed", { tag, error: String(e) }));
    }
  }
  if (added || removed || leadTagsDropped) log.info("paid-client.synced", { added, removed, leadTagsDropped, paid: wanted.size });
  return { added, removed, leadTagsDropped, paid: wanted.size };
}
