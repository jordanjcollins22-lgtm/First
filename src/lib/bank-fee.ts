/**
 * What it costs to take a payment straight from a client's bank (ACH).
 *
 * Stripe charges 0.8% on a US bank payment, never more than $5. That is a
 * fraction of what a card costs, and a client who would otherwise drive a
 * check over can pay from their phone for a few dollars instead.
 *
 * Passed on the same way the card fee is: its own line, named before they
 * pay, and kept apart from what the work was sold for.
 */

/** Stripe's standard US bank (ACH Direct Debit) rate. */
export const BANK_FEE_RATE = 0.008;

/** Stripe caps the ACH fee at $5 a payment. */
export const BANK_FEE_CAP_CENTS = 500;

export const BANK_FEE_LABEL = "Bank transfer fee (0.8%, max $5)";

/** The fee on an amount, in whole cents, never above the cap. */
export function bankFeeCents(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  return Math.min(BANK_FEE_CAP_CENTS, Math.round(amountCents * BANK_FEE_RATE));
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** What the client reads before they choose it. */
export function bankFeeNotice(amountCents: number): string {
  return `Paying from your bank adds ${money(bankFeeCents(amountCents))} (0.8%, never more than $5). You sign in to your bank or enter your account details on the next screen.`;
}
