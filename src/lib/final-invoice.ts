/**
 * A proposal sent as the final invoice: the bill for work already done.
 *
 * Marked per proposal (options.finalInvoice = true) by the office when the
 * balance is due after the job, rather than worked out from job status,
 * because "finished" in this business is often a text from the crew before
 * the app hears about it. A final invoice is the one place the pay page asks
 * for a tip: the work is done and the client can see it.
 */
export function isFinalInvoice(options: unknown): boolean {
  return Boolean(
    options && typeof options === "object" && (options as { finalInvoice?: unknown }).finalInvoice === true
  );
}
