/**
 * Pay over time (Klarna, Affirm, Afterpay and the like) is offered in one
 * place only: when a client signs their booking, on the proposal pay page's
 * own "Pay over time" button. Jordan, 2026-12-18.
 *
 * Stripe's account default switches every one of these lenders on, so any
 * checkout that does not name its methods shows them as extra tabs. Every
 * other payment page spreads this in to take them back off.
 */
export const PAY_LATER_METHODS = ["affirm", "afterpay_clearpay", "klarna", "zip", "sunbit"] as const;

export const NO_PAY_LATER = {
  excluded_payment_method_types: [...PAY_LATER_METHODS],
};
