import { redirect } from "next/navigation";

import { env, isStripeConfigured, isStripeInPageReady, isSupabaseConfigured } from "@/lib/env";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { getProposalByToken } from "@/lib/data/public-proposal";
import { PayView } from "@/components/proposal/pay-view";
import { isPreview, proposalPath, schedulePath } from "@/lib/proposal-flow";
import { LinkNotValid } from "@/components/proposal/link-not-valid";
import { confirmationFor } from "@/lib/booking-confirmation";
import { atSigningForProposal, atSigningForSnapshot } from "@/lib/sales/mhic";
import { createAdminClient } from "@/lib/supabase/admin";
import { dropSameDayIfDue } from "@/lib/data/same-day-offer";
import { isOverdue, readSameDay } from "@/lib/same-day-offer";
import { isFinalInvoice } from "@/lib/final-invoice";
import { tipOptions } from "@/lib/tips";

/**
 * How they are paying, on a page of its own.
 *
 * It used to be a panel under the proposal, which meant a client who had
 * already decided could scroll back up, re-read the price and talk
 * themselves out of it. There is nothing on this page but the amount and
 * the ways to settle it.
 */
export default async function ProposalPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured) return <LinkNotValid />;

  const { token } = await params;
  const { preview, go } = await searchParams;
  const previewing = isPreview(preview);

  const data = await getProposalByToken(token);
  if (!data) return <LinkNotValid />;

  const { proposal } = data;

  // Nothing to pay for until they have accepted. Sent back rather than shown
  // an error, because the only reason to be here early is a bookmarked URL.
  if (proposal.status !== "accepted") {
    redirect(`${proposalPath(token)}${previewing ? "?preview=1" : ""}`);
  }

  // Settled already, on another device or an earlier visit. Asking again is
  // how a client ends up with two invoices.
  //
  // Keyed on the money rather than on the choice: picking how to pay claims
  // payment_path immediately, so bouncing on that sent anybody who closed
  // the card sheet to a confirmation for a job nobody had paid for. The
  // confirmation screen decides — it is the same call it makes itself, so
  // the two pages cannot disagree and send a client round in a loop.
  const settled = confirmationFor({
    status: proposal.status,
    paymentPath: proposal.payment_path,
    paidAt: proposal.paid_at,
    // Only changes the wording on the confirmation, not whether there is one.
    schedulesAfterFinalPayment: false,
    canCharge: isStripeConfigured,
  });
  if (settled.redirectTo === null && !previewing) redirect(schedulePath(token));

  // The same-day 10% goes back on once its midnight has passed unpaid, so
  // the amount on this page is the amount the button will take.
  if (!previewing) {
    const after = await dropSameDayIfDue(createAdminClient(), proposal.id);
    if (after != null) proposal.discount_amount = after;
  }
  const sameDay = readSameDay(proposal.options);
  const keptEndsAt = sameDay?.status === "pending" && !isOverdue(sameDay, new Date()) ? sameDay.endsAt : null;

  const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
  const finalInvoice = isFinalInvoice(proposal.options);

  // Where Stripe sends them once the wallet sheet closes. Absolute, because
  // it is a redirect out of somebody else's payment sheet.
  const baseUrl = await outboundBaseUrl();
  const signing = atSigningForProposal(Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents), proposal.scope_snapshot, proposal.options);
  const returnUrl = `${absolute(baseUrl, schedulePath(token))}?paid=1`;

  return (
    <PayView
      token={token}
      preview={previewing}
      // Whether tapping the button really takes the money. Without Stripe
      // keys it raises an invoice instead, and a button that says "Pay" and
      // then does not is worse than one that says what it does.
      canCharge={isStripeConfigured}
      // Empty falls back to the hosted checkout, which still works and still
      // offers the wallets, just on Stripe's page instead of ours.
      publishableKey={isStripeInPageReady ? env.stripePublishableKey : ""}
      returnUrl={returnUrl}
      organizationName={data.organizationName}
      finalInvoice={finalInvoice}
      // Accept and pay: open the card checkout without a second tap. Never
      // on a preview (nothing may charge) or a final invoice (it asks for a
      // tip first), and only where a card can really be taken.
      autoStart={go === "card" && !previewing && !finalInvoice && isStripeConfigured}
      // A tip is asked for on the bill for finished work, never on a deposit.
      tipOptions={finalInvoice ? tipOptions(Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents)) : null}
      sameDayEndsAt={keptEndsAt}
      sameDaySalting={!sameDay || sameDay.freeSaltings > 0}
      // What cash or check would add back to what is due now (the 10%, or its
      // share of a deposit on home-improvement work).
      sameDayCents={
        keptEndsAt
          ? atSigningForSnapshot(Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents + sameDay!.discountCents), proposal.scope_snapshot).dueNowCents -
            atSigningForSnapshot(Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents), proposal.scope_snapshot).dueNowCents
          : 0
      }
      context={{
        discountCents,
        // What is taken now: the whole price, or on Maryland home-improvement
        // work a deposit of at most a third (MHIC), the same figure the
        // payment action charges.
        totalCents: signing.dueNowCents,
      }}
      depositNote={signing.isDeposit ? signing.note : null}
    />
  );
}
