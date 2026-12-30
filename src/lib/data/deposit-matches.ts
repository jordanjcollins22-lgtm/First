import type { SupabaseClient } from "@supabase/supabase-js";

import { agreedTotalCents } from "@/lib/agreed-total";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  bankNote,
  decideDeposit,
  depositKind,
  paymentMethodFor,
  receivedAtFor,
  type BankDeposit,
  type DepositKind,
  type OfflinePayment,
  type OpenJob,
  type Suggestion,
} from "@/lib/deposit-match";

/**
 * Bank deposits turned into payments on the right job, after every bank sync.
 *
 * Read `deposit-match.ts` for what counts as a sure match. This is the part
 * that reads the tables and writes the rows: each client deposit gets one row
 * in bank_deposit_matches (unique on the bank's id, so a second sync never
 * matches it twice), and a payment it records carries external_id
 * "bank:<id>", which is unique too.
 */

type Admin = ReturnType<typeof createAdminClient>;
type Row = Record<string, unknown>;

/** Deposits before this are left alone: older money was settled by hand (and checked in November). */
export const MATCH_FROM = "2026-10-01";
/**
 * Deposits from this day on are recorded without asking when they are sure.
 * Anything earlier only ever goes to a person, so no old record changes
 * without somebody looking at it.
 */
export const AUTO_FROM = "2026-12-30";

export type MatchStatus = "matched" | "auto" | "confirm" | "confirmed" | "not_client";

export interface DepositMatchRow {
  id: string;
  transaction_id: string;
  posted_on: string;
  amount_cents: number;
  bank_name: string;
  kind: DepositKind;
  status: MatchStatus;
  payment_id: string | null;
  suggestions: Suggestion[];
}

/** bank_deposit_matches is newer than the generated types. */
export function matchesTable(db: Admin | SupabaseClient) {
  return (db as unknown as SupabaseClient).from("bank_deposit_matches");
}

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Every accepted, unsettled job that still has money to come, with who it's for. */
export async function loadOpenJobs(db: Admin, organizationId: string): Promise<OpenJob[]> {
  const { data: proposals, error } = await db
    .from("job_proposals")
    .select(
      "job_id, total_cost, discount_amount, paid_at, created_at, job:jobs!inner(id, name, job_number, cancelled_at, is_test, property:properties!inner(customer:customers!inner(id, name)))",
    )
    .eq("organization_id", organizationId)
    .eq("status", "accepted")
    .is("paid_at", null);
  if (error) throw error;

  // The newest accepted proposal speaks for the job.
  const latest = new Map<string, Row>();
  for (const p of (proposals ?? []) as unknown as Row[]) {
    const id = String(p.job_id);
    const prev = latest.get(id);
    if (!prev || String(p.created_at) > String(prev.created_at)) latest.set(id, p);
  }
  if (latest.size === 0) return [];

  const jobIds = [...latest.keys()];
  const paid = new Map<string, number>();
  for (let i = 0; i < jobIds.length; i += 200) {
    const { data: pays, error: payError } = await db
      .from("payments")
      .select("job_id, amount_cents, surcharge_cents")
      .in("job_id", jobIds.slice(i, i + 200));
    if (payError) throw payError;
    for (const p of pays ?? []) {
      if (!p.job_id) continue;
      paid.set(p.job_id, (paid.get(p.job_id) ?? 0) + (Number(p.amount_cents) || 0) - (Number(p.surcharge_cents) || 0));
    }
  }

  const out: OpenJob[] = [];
  for (const [jobId, p] of latest) {
    const job = one(p.job as Row | Row[]);
    if (!job || job.cancelled_at || job.is_test) continue;
    const customer = one(one(job.property as Row | Row[])?.customer as Row | Row[]);
    if (!customer) continue;
    const total = agreedTotalCents({ total_cost: p.total_cost as number, discount_amount: p.discount_amount as number });
    if (total == null) continue;
    const owed = total - (paid.get(jobId) ?? 0);
    if (owed <= 100) continue;
    out.push({
      jobId,
      customerId: String(customer.id),
      customerName: (customer.name as string | null) ?? null,
      jobNumber: job.job_number == null ? null : Number(job.job_number),
      jobName: (job.name as string | null) ?? null,
      owedCents: owed,
    });
  }
  return out;
}

/** Payments not taken through Stripe and not yet tied to a deposit, from a little before `from`. */
async function loadOfflinePayments(db: Admin, organizationId: string, from: string): Promise<OfflinePayment[]> {
  const since = new Date(Date.parse(`${from}T00:00:00Z`) - 14 * 86_400_000).toISOString();
  const { data, error } = await db
    .from("payments")
    .select("id, customer_id, amount_cents, received_at, stripe_payment_intent_id, customer:customers(name)")
    .eq("organization_id", organizationId)
    .is("stripe_payment_intent_id", null)
    .neq("method", "card")
    .gte("received_at", since);
  if (error) throw error;

  const { data: linked } = await matchesTable(db).select("payment_id").eq("organization_id", organizationId).not("payment_id", "is", null);
  const taken = new Set(((linked ?? []) as Row[]).map((r) => String(r.payment_id)));

  return ((data ?? []) as unknown as Row[])
    .filter((p) => !taken.has(String(p.id)))
    .map((p) => ({
      id: String(p.id),
      customerId: (p.customer_id as string | null) ?? null,
      customerName: (one(p.customer as Row | Row[])?.name as string | null) ?? null,
      amountCents: Number(p.amount_cents) || 0,
      receivedOn: String(p.received_at).slice(0, 10),
    }));
}

/** Client deposits in the business's own accounts that have no match row yet, or are still waiting on a person. */
async function loadDeposits(db: Admin, organizationId: string): Promise<{ fresh: BankDeposit[]; waiting: Map<string, string> }> {
  const { data: accounts } = await db.from("bank_accounts").select("account_id, include").eq("organization_id", organizationId);
  const included = ((accounts ?? []) as Row[]).filter((a) => a.include !== false).map((a) => String(a.account_id));
  if (included.length === 0) return { fresh: [], waiting: new Map() };

  const { data: rows, error } = await db
    .from("bank_transactions")
    .select("transaction_id, amount, posted_on, name, pending, account_id")
    .eq("organization_id", organizationId)
    .in("account_id", included)
    .lt("amount", 0)
    .eq("pending", false)
    .gte("posted_on", MATCH_FROM)
    .order("posted_on", { ascending: true });
  if (error) throw error;

  const { data: done } = await matchesTable(db).select("id, transaction_id, status").eq("organization_id", organizationId);
  const seen = new Map(((done ?? []) as Row[]).map((r) => [String(r.transaction_id), r]));
  const waiting = new Map<string, string>();
  for (const r of seen.values()) if (r.status === "confirm") waiting.set(String(r.transaction_id), String(r.id));

  const fresh: BankDeposit[] = [];
  const waitingDeposits: BankDeposit[] = [];
  for (const t of (rows ?? []) as Row[]) {
    const name = String(t.name ?? "");
    if (!depositKind(name)) continue;
    const deposit = {
      transactionId: String(t.transaction_id),
      postedOn: String(t.posted_on),
      amountCents: Math.round(-Number(t.amount) * 100),
      name,
    };
    if (deposit.amountCents <= 0) continue;
    if (!seen.has(deposit.transactionId)) fresh.push(deposit);
    else if (waiting.has(deposit.transactionId)) waitingDeposits.push(deposit);
  }
  // Waiting ones are looked at again: somebody may have typed the payment in since.
  return { fresh: [...fresh, ...waitingDeposits], waiting };
}

export interface MatchResult {
  looked: number;
  recorded: number;
  linked: number;
  toConfirm: number;
}

/**
 * Match every new client deposit. Safe to run as often as you like: the
 * unique keys mean a deposit is matched once and a payment recorded once.
 */
export async function matchBankDeposits(db: Admin, organizationId: string, now: Date = new Date()): Promise<MatchResult> {
  const result: MatchResult = { looked: 0, recorded: 0, linked: 0, toConfirm: 0 };
  // Until its migration (0415) is in, do nothing: recording without the
  // match rows would leave the office nothing to confirm from.
  const probe = await matchesTable(db).select("id").limit(1);
  if (probe.error) return result;
  const { fresh, waiting } = await loadDeposits(db, organizationId);
  if (fresh.length === 0) return result;

  const [jobs, payments] = await Promise.all([
    loadOpenJobs(db, organizationId),
    loadOfflinePayments(db, organizationId, fresh[0].postedOn),
  ]);
  const stamp = now.toISOString();

  for (const deposit of fresh) {
    result.looked += 1;
    const kind = depositKind(deposit.name)!;
    const existingId = waiting.get(deposit.transactionId) ?? null;
    const decision = decideDeposit(deposit, { payments, jobs, autoRecord: deposit.postedOn >= AUTO_FROM });

    const base = {
      organization_id: organizationId,
      transaction_id: deposit.transactionId,
      posted_on: deposit.postedOn,
      amount_cents: deposit.amountCents,
      bank_name: deposit.name,
      kind,
      updated_at: stamp,
    };

    if (decision.kind === "already") {
      const { error } = existingId
        ? await matchesTable(db).update({ status: "matched", payment_id: decision.paymentId, suggestions: [], updated_at: stamp }).eq("id", existingId)
        : await matchesTable(db).insert({ ...base, status: "matched", payment_id: decision.paymentId });
      if (error) {
        console.error("[deposits] link failed:", error.message);
        continue;
      }
      payments.splice(payments.findIndex((p) => p.id === decision.paymentId), 1);
      result.linked += 1;
      continue;
    }

    if (decision.kind === "record") {
      if (existingId) continue; // Never auto-record one already put to a person.
      const { data: payment, error } = await db
        .from("payments")
        .insert({
          organization_id: organizationId,
          customer_id: decision.job.customerId,
          job_id: decision.job.jobId,
          amount_cents: deposit.amountCents,
          method: paymentMethodFor(kind),
          received_at: receivedAtFor(deposit.postedOn),
          note: bankNote(deposit, "auto"),
          source: "bank",
          external_id: `bank:${deposit.transactionId}`,
        })
        .select("id")
        .single();
      if (error || !payment) {
        // Most likely the unique external_id: recorded on an earlier run whose match row didn't save.
        console.error("[deposits] auto-record failed:", error?.message);
        continue;
      }
      const { error: matchError } = await matchesTable(db).insert({ ...base, status: "auto", payment_id: payment.id });
      if (matchError) console.error("[deposits] match row failed:", matchError.message);
      decision.job.owedCents -= deposit.amountCents;
      result.recorded += 1;
      continue;
    }

    const { error } = existingId
      ? await matchesTable(db).update({ suggestions: decision.suggestions, updated_at: stamp }).eq("id", existingId)
      : await matchesTable(db).insert({ ...base, status: "confirm", suggestions: decision.suggestions });
    if (error) console.error("[deposits] confirm row failed:", error.message);
    else result.toConfirm += 1;
  }
  return result;
}

/** Deposits waiting on a person, newest first. */
export async function listDepositsToConfirm(db: Admin | SupabaseClient, organizationId: string): Promise<DepositMatchRow[]> {
  const { data, error } = await matchesTable(db)
    .select("id, transaction_id, posted_on, amount_cents, bank_name, kind, status, payment_id, suggestions")
    .eq("organization_id", organizationId)
    .eq("status", "confirm")
    .order("posted_on", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Row[]).map((r) => ({
    ...(r as unknown as DepositMatchRow),
    amount_cents: Number(r.amount_cents),
    suggestions: Array.isArray(r.suggestions) ? (r.suggestions as Suggestion[]) : [],
  }));
}
