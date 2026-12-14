import type { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import {
  dropOffer,
  freeSaltingOwed,
  isOverdue,
  readSameDay,
} from "@/lib/same-day-offer";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Puts the 10% back on a proposal whose same-day offer no longer holds:
 * midnight came before the money started moving, or they chose to pay by
 * cash or check, which we cannot see arrive the same day.
 *
 * Returns the discount_amount the proposal has afterwards, so the caller
 * prices the payment from it. Any invoice already raised at the lower price
 * is replaced by the caller's own "invoice no longer matches" check.
 */
export async function dropSameDayIfDue(
  admin: Admin,
  proposalId: string,
  why: "midnight" | "cash_check" = "midnight",
  now: Date = new Date(),
): Promise<number | null> {
  const { data } = await admin
    .from("job_proposals")
    .select("discount_amount, options, paid_at")
    .eq("id", proposalId)
    .maybeSingle();
  if (!data) return null;
  const record = readSameDay(data.options);
  const discount = Number(data.discount_amount ?? 0);
  if (!record || record.status !== "pending" || data.paid_at) return discount;
  if (why === "midnight" && !isOverdue(record, now)) return discount;

  const dropped = dropOffer(record, discount, why, now);
  const options = {
    ...((data.options ?? {}) as Record<string, unknown>),
    sameDay: dropped.record,
  };
  const { error } = await admin
    .from("job_proposals")
    .update({
      discount_amount: dropped.discountAmount,
      discount_reason: dropped.reason,
      options: options as unknown as Json,
    })
    .eq("id", proposalId)
    // Only from pending, so two taps cannot put the 10% back twice.
    .eq("options->sameDay->>status", "pending");
  if (error) {
    console.error(
      "[same-day] could not drop the offer:",
      proposalId,
      error.message,
    );
    return discount;
  }
  return dropped.discountAmount;
}

export interface FreeSaltingOwed {
  jobId: string;
  customerId: string | null;
  name: string;
  address: string;
  paidAt: string;
}

/**
 * Every free salting earned and not yet done, oldest first, for the account
 * manager to put on the first salting run when snow comes.
 */
export async function loadFreeSaltingsOwed(): Promise<FreeSaltingOwed[]> {
  const sb = await createClient();
  const { data } = await sb
    .from("job_proposals")
    .select(
      "job_id, paid_at, options, job:jobs(property:properties(address, customer:customers(id, name)))",
    )
    .eq("options->sameDay->>status", "pending")
    .not("paid_at", "is", null)
    .order("paid_at", { ascending: true })
    .limit(200);
  type R = {
    job_id: string;
    paid_at: string;
    options: unknown;
    job: {
      property: {
        address: string | null;
        customer: { id: string; name: string | null } | null;
      } | null;
    } | null;
  };
  return ((data ?? []) as unknown as R[])
    .filter((r) => freeSaltingOwed(readSameDay(r.options), true))
    .map((r) => ({
      jobId: r.job_id,
      customerId: r.job?.property?.customer?.id ?? null,
      name: r.job?.property?.customer?.name ?? "Client",
      address: r.job?.property?.address ?? "",
      paidAt: r.paid_at,
    }));
}
