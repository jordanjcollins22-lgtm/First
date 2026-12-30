/**
 * Which job a bank deposit paid for.
 *
 * Card payments record themselves from Stripe. Checks and Zelle only reach
 * the bank, so without this a paid job reads "not paid" until somebody types
 * the money in. This decides, for one deposit, one of three things:
 *
 * - already: a payment for it was typed in by hand (same amount, within a
 *   few days). Link the two so it is never recorded again.
 * - record: it clearly paid one job. Only a Zelle whose sender's name is the
 *   client's and whose amount is what that one job still owes. A check
 *   deposit carries no name, so it is never taken on amount alone.
 * - confirm: anything else. Offer the likely jobs and let a person tap one.
 *
 * Stripe payouts never come here (see `depositKind`): those payments were
 * recorded from Stripe already, and the payout is the same money again.
 */

export type DepositKind = "check" | "zelle" | "deposit";

export interface BankDeposit {
  transactionId: string;
  /** The bank's date, YYYY-MM-DD: the day the money arrived. */
  postedOn: string;
  amountCents: number;
  name: string;
}

export interface OpenJob {
  jobId: string;
  customerId: string;
  customerName: string | null;
  jobNumber: number | null;
  jobName: string | null;
  owedCents: number;
}

/** A payment that didn't come through Stripe, and isn't tied to a deposit yet. */
export interface OfflinePayment {
  id: string;
  customerId: string | null;
  customerName: string | null;
  amountCents: number;
  /** YYYY-MM-DD */
  receivedOn: string;
}

export interface Suggestion {
  jobId: string;
  customerId: string;
  label: string;
  owedCents: number;
  reason: string;
}

export type DepositDecision =
  | { kind: "already"; paymentId: string }
  | { kind: "record"; job: OpenJob; reason: string }
  | { kind: "confirm"; suggestions: Suggestion[] };

/** A typed-in payment can be up to 10 days before the deposit (check picked up, deposited later) or 3 after. */
const BEFORE_DAYS = 10;
const AFTER_DAYS = 3;
/** Owed and paid within a dollar is the same amount (rounding, a round number). */
const SAME_CENTS = 100;

/**
 * What kind of client money this bank row is, or null when it isn't client
 * money: Stripe payouts (already recorded from Stripe), Stripe Capital,
 * transfers between our own accounts, refunds, interest, corrections.
 */
export function depositKind(bankName: string): DepositKind | null {
  const name = bankName.trim();
  if (/stripe|xfer|transfer|correction|refund|interest|reversal|rebate|capital/i.test(name)) return null;
  if (/zelle/i.test(name)) return "zelle";
  if (/mobile\s+banking\s+deposit|remote\s+deposit|check\s+deposit/i.test(name)) return "check";
  if (/deposit/i.test(name)) return "deposit";
  return null;
}

/** The sender on a Zelle row ("Zelle RUTH FELL" -> "RUTH FELL"), or null. */
export function zelleSender(bankName: string): string | null {
  const m = bankName.match(/zelle\s+(?:from\s+)?(.+)$/i);
  const who = m?.[1]?.replace(/\s+(on|conf|ref)\b.*$/i, "").trim();
  return who ? who : null;
}

const words = (v: string | null | undefined) =>
  (v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/['-]/g, ""))
    .filter((w) => w && !["jr", "sr", "ii", "iii", "iv", "mr", "mrs", "ms", "dr"].includes(w));

/**
 * Whether the name on the bank row is the client. Banks print the legal name
 * ("MARGARET MCKINLEY", "DEBORAH WHITE") and the app has what the client goes
 * by ("Meg McKinley", "Debbie White"), so: same last name, and the same first
 * initial. A client saved with a first name only is never a match.
 */
export function samePerson(bankName: string | null | undefined, appName: string | null | undefined): boolean {
  const a = words(bankName);
  const b = words(appName);
  if (a.length < 2 || b.length < 2) return false;
  const lastA = a[a.length - 1];
  const lastB = b[b.length - 1];
  return lastA === lastB && a[0][0] === b[0][0];
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T12:00:00Z`) / 86_400_000);

export function jobLabel(job: Pick<OpenJob, "customerName" | "jobNumber" | "jobName">): string {
  const who = job.customerName?.trim() || "Client";
  const num = job.jobNumber != null ? `#${job.jobNumber}` : null;
  const what = job.jobName?.trim() || null;
  return [who, [num, what].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/**
 * Decide one deposit.
 *
 * `autoRecord` false keeps every unrecorded deposit for a person to confirm.
 * It is false for deposits from before this went live, so old records are
 * only ever changed by somebody looking at them.
 */
export function decideDeposit(
  deposit: BankDeposit,
  input: { payments: OfflinePayment[]; jobs: OpenJob[]; autoRecord: boolean },
): DepositDecision {
  const sender = depositKindOf(deposit) === "zelle" ? zelleSender(deposit.name) : null;
  const posted = dayNumber(deposit.postedOn);

  // 1. Already typed in by hand: same amount to the cent, in the window.
  const typedIn = input.payments
    .filter((p) => p.amountCents === deposit.amountCents)
    .map((p) => ({ p, gap: posted - dayNumber(p.receivedOn) }))
    .filter(({ gap }) => gap <= BEFORE_DAYS && gap >= -AFTER_DAYS)
    .sort((x, y) => {
      const nx = sender && samePerson(sender, x.p.customerName) ? 0 : 1;
      const ny = sender && samePerson(sender, y.p.customerName) ? 0 : 1;
      return nx - ny || Math.abs(x.gap) - Math.abs(y.gap);
    });
  if (typedIn.length > 0) {
    const best = typedIn[0];
    // With a Zelle name and several candidates, only link the one that is the sender.
    const sure = typedIn.length === 1 || !sender || samePerson(sender, best.p.customerName);
    if (sure) return { kind: "already", paymentId: best.p.id };
  }

  // 2. Which open jobs it could be.
  const amountFits = (j: OpenJob) => Math.abs(j.owedCents - deposit.amountCents) <= SAME_CENTS;
  const named = (j: OpenJob) => Boolean(sender) && samePerson(sender, j.customerName);

  const scored = input.jobs
    .map((job) => {
      const n = named(job);
      const a = amountFits(job);
      if (n && a) return { job, rank: 0, reason: `${sender} sent exactly what's owed` };
      if (n && deposit.amountCents <= job.owedCents + SAME_CENTS) return { job, rank: 1, reason: `From ${sender}, part of what's owed` };
      if (a) return { job, rank: 2, reason: "Same amount as what's owed" };
      return null;
    })
    .filter((s): s is { job: OpenJob; rank: number; reason: string } => s !== null)
    .sort((x, y) => x.rank - y.rank || (x.job.jobNumber ?? 0) - (y.job.jobNumber ?? 0));

  const exact = scored.filter((s) => s.rank === 0);
  if (input.autoRecord && exact.length === 1) {
    // Nobody else with that name owes that much: a second client sharing the
    // name would make it a guess.
    return { kind: "record", job: exact[0].job, reason: exact[0].reason };
  }

  return {
    kind: "confirm",
    suggestions: scored.slice(0, 4).map(({ job, reason }) => ({
      jobId: job.jobId,
      customerId: job.customerId,
      label: jobLabel(job),
      owedCents: job.owedCents,
      reason,
    })),
  };
}

function depositKindOf(deposit: BankDeposit): DepositKind | null {
  return depositKind(deposit.name);
}

/** How the payment row describes the money. The column takes card, cash, check or other. */
export function paymentMethodFor(kind: DepositKind): "check" | "other" {
  return kind === "check" ? "check" : "other";
}

/** The note on a payment recorded from the bank. */
export function bankNote(deposit: BankDeposit, how: "auto" | "confirmed"): string {
  const [y, m, d] = deposit.postedOn.split("-");
  const when = `${Number(m)}/${Number(d)}/${y.slice(2)}`;
  return how === "auto"
    ? `Recorded automatically from the bank: ${deposit.name.trim()} on ${when}`
    : `From the bank: ${deposit.name.trim()} on ${when} (confirmed)`;
}

/** Noon Eastern on the bank's date, the way the other bank-dated payments are stored. */
export function receivedAtFor(postedOn: string): string {
  return `${postedOn}T17:00:00Z`;
}
