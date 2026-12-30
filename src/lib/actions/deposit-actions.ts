"use server";

import { revalidatePath } from "next/cache";

import { revalidateJobViews } from "@/lib/revalidate-job";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/team";
import { matchesTable } from "@/lib/data/deposit-matches";
import { bankNote, paymentMethodFor, receivedAtFor, type DepositKind } from "@/lib/deposit-match";

type Result = { ok: true; message: string } | { ok: false; message: string };

/** The people who see the Money page. */
async function office() {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  const roles = profile.roles ?? [];
  return roles.includes("admin") || roles.includes("overhead") ? profile : null;
}

async function waitingMatch(matchId: string, organizationId: string) {
  const admin = createAdminClient();
  const { data } = await matchesTable(admin)
    .select("id, organization_id, transaction_id, posted_on, amount_cents, bank_name, kind, status")
    .eq("id", matchId)
    .maybeSingle();
  const row = data as {
    id: string;
    organization_id: string;
    transaction_id: string;
    posted_on: string;
    amount_cents: number;
    bank_name: string;
    kind: DepositKind;
    status: string;
  } | null;
  if (!row || row.organization_id !== organizationId) return null;
  return row;
}

/**
 * "This deposit paid this job." Records the payment on the bank's date. The
 * payment carries the bank row's id, which is unique, so a double tap or a
 * second person can't record it twice.
 */
export async function confirmDeposit(input: { matchId: string; jobId: string; customerId: string }): Promise<Result> {
  const profile = await office();
  if (!profile) return { ok: false, message: "Only the office can do that." };
  const row = await waitingMatch(input.matchId, profile.organization_id);
  if (!row) return { ok: false, message: "That deposit isn't there any more." };
  if (row.status !== "confirm") return { ok: false, message: "Already done." };

  const admin = createAdminClient();
  const { data: job } = await admin
    .from("jobs")
    .select("id, property:properties!inner(customer_id, customer:customers!inner(organization_id))")
    .eq("id", input.jobId)
    .maybeSingle();
  const property = (Array.isArray(job?.property) ? job?.property[0] : job?.property) as
    | { customer_id: string; customer: { organization_id: string } | { organization_id: string }[] }
    | undefined;
  const customer = Array.isArray(property?.customer) ? property?.customer[0] : property?.customer;
  if (!job || !property || customer?.organization_id !== profile.organization_id) return { ok: false, message: "That job isn't ours." };

  const deposit = { transactionId: row.transaction_id, postedOn: row.posted_on, amountCents: Number(row.amount_cents), name: row.bank_name };
  const { data: payment, error } = await admin
    .from("payments")
    .insert({
      organization_id: profile.organization_id,
      customer_id: property.customer_id,
      job_id: input.jobId,
      amount_cents: deposit.amountCents,
      method: paymentMethodFor(row.kind),
      received_at: receivedAtFor(row.posted_on),
      note: bankNote(deposit, "confirmed"),
      recorded_by: profile.id,
      source: "bank",
      external_id: `bank:${row.transaction_id}`,
    })
    .select("id")
    .single();
  if (error || !payment) {
    return { ok: false, message: error?.code === "23505" ? "That deposit is already recorded." : "Couldn't record it." };
  }

  await matchesTable(admin)
    .update({ status: "confirmed", payment_id: payment.id, decided_by: profile.id, decided_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", row.id);

  revalidateJobViews(input.jobId);
  revalidatePath("/admin/payments");
  return { ok: true, message: "Recorded." };
}

/** "That isn't a client paying" (a refund, our own money, a loan). Nothing is recorded. */
export async function dismissDeposit(matchId: string): Promise<Result> {
  const profile = await office();
  if (!profile) return { ok: false, message: "Only the office can do that." };
  const row = await waitingMatch(matchId, profile.organization_id);
  if (!row) return { ok: false, message: "That deposit isn't there any more." };
  if (row.status !== "confirm") return { ok: false, message: "Already done." };
  const now = new Date().toISOString();
  const { error } = await matchesTable(createAdminClient())
    .update({ status: "not_client", decided_by: profile.id, decided_at: now, updated_at: now })
    .eq("id", row.id);
  if (error) return { ok: false, message: "Couldn't save that." };
  revalidatePath("/admin/payments");
  return { ok: true, message: "Marked not a client payment." };
}
