/**
 * Paying straight from a client's bank (ACH).
 *
 * Stripe charges the business 0.8% on a US bank payment, never more than $5.
 * The business covers that (Jordan, 2026-11-30): a client who would otherwise
 * drive a check over pays exactly the price, nothing on top.
 */

/** Stripe's standard US bank (ACH Direct Debit) rate, paid by the business. */
export const BANK_FEE_RATE = 0.008;

/** Stripe caps the ACH fee at $5 a payment. */
export const BANK_FEE_CAP_CENTS = 500;

/** What Stripe keeps on a bank payment, in whole cents. Not charged to the client. */
export function bankFeeCents(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  return Math.min(BANK_FEE_CAP_CENTS, Math.round(amountCents * BANK_FEE_RATE));
}

/** What the client reads before they choose it. */
export const BANK_PAY_NOTICE =
  "No fee. Sign in to your bank or enter your account details on the next screen. The money takes 3 to 5 business days to arrive.";
