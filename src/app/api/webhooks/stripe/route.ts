import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { describeError, log } from "@/lib/log";
import { recordCheckoutSession } from "@/lib/actions/stripe-settlement";
import { settleProposalPayment } from "@/lib/actions/proposal-settlement";
import { settleDetailQuote } from "@/lib/data/detail-quotes-data";
import {
  endDetailPlan,
  recordDetailPlanInvoice,
  settleDetailPlan,
} from "@/lib/data/detail-plan-data";
import { env, isStripeConfigured } from "@/lib/env";
import { contactForStripeCustomer } from "@/lib/stripe-customer";
import { recordStripePayment } from "@/lib/actions/payment-plan-actions";
import { accrueForStripeInvoice } from "@/lib/data/commission-accrual";

/**
 * Stripe's webhook — set this URL (https://yourdomain/api/webhooks/stripe)
 * as an endpoint in the Stripe dashboard, subscribed to invoice.paid,
 * invoice.voided, invoice.marked_uncollectible, checkout.session.completed
 * and customer.subscription.deleted.
 *
 * Two jobs. It keeps our invoice statuses in step with Stripe's, and it
 * records the money itself against the contact who paid it — which only
 * works because a contact now has exactly one Stripe customer. Before that,
 * a payment resolved to an id nobody recognised.
 *
 * Everything it writes is idempotent. Stripe retries on any non-2xx, and a
 * webhook delivered twice must not produce a customer who appears to have
 * paid twice.
 */
export async function POST(request: NextRequest) {
  if (!isStripeConfigured) {
    return NextResponse.json({ error: "Stripe isn't configured on the server." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature") ?? "";
  const rawBody = await request.text();

  const stripe = new Stripe(env.stripeSecretKey);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch (err) {
    log.warn("stripe.webhook.rejected", { reason: "invalid signature", error: describeError(err) });
    return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  }
  log.info("stripe.webhook.received", { type: event.type, eventId: event.id });

  const admin = createAdminClient();

  if (event.type === "invoice.paid") {
    const invoice = event.data.object as Stripe.Invoice;
    await admin
      .from("invoices")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("stripe_invoice_id", invoice.id);
    // A snow event's bill keeps its own row, one per client per storm.
    await snowInvoices(admin).update({ status: "paid", paid_at: new Date().toISOString() }).eq("stripe_invoice_id", invoice.id);
    // Commission on this payment, for whoever carried the job. Off until the
    // owner switches it on; idempotent and never throws, so a retried
    // delivery adds nothing and a failure here cannot fail the webhook.
    await accrueForStripeInvoice(invoice.id);
  } else if (event.type === "invoice.voided") {
    const invoice = event.data.object as Stripe.Invoice;
    await admin.from("invoices").update({ status: "void" }).eq("stripe_invoice_id", invoice.id);
    await snowInvoices(admin).update({ status: "void" }).eq("stripe_invoice_id", invoice.id);
  } else if (event.type === "invoice.marked_uncollectible") {
    const invoice = event.data.object as Stripe.Invoice;
    await admin.from("invoices").update({ status: "uncollectible" }).eq("stripe_invoice_id", invoice.id);
  } else if (event.type === "checkout.session.completed") {
    // Shared with the sync on the money page, so a session Stripe never
    // delivered is recorded by exactly the same code when somebody looks.
    const session = event.data.object as Stripe.Checkout.Session;
    // An Apex detailing quote: marks it paid even when the client closed the
    // page before Stripe sent them back.
    const detailSlug = session.metadata?.detail_quote;
    // An Apex client signing up for the Monthly plan after their detail.
    const planSlug = session.metadata?.detail_plan;
    if (detailSlug) await settleDetailQuote(detailSlug, session.id);
    else if (planSlug) await settleDetailPlan(planSlug, session.id);
    else await recordCheckoutSession(session);
  } else if (event.type === "payment_intent.succeeded") {
    // A payment taken in place on the proposal's pay page. Bank transfers
    // (ACH) finish days after the client left, so this is where they land.
    const intent = event.data.object as Stripe.PaymentIntent;
    const { data: proposal } = await admin
      .from("job_proposals")
      .select("token")
      .eq("checkout_session_id", intent.id)
      .maybeSingle();
    if (proposal?.token) await settleProposalPayment(proposal.token);
  } else if (event.type === "invoice.payment_succeeded") {
    // The instalments after the first, and every renewal of a subscription.
    // An Apex Monthly plan month becomes a visit, never landscaping money.
    const invoice = event.data.object as Stripe.Invoice;
    if (!(await recordDetailPlanInvoice(invoice))) await recordInvoicePayment(invoice);
  } else if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    if (subscription.metadata?.brand === "apex-shine") await endDetailPlan(subscription.id);
    await admin
      .from("payment_plans")
      .update({ status: "cancelled" })
      .eq("stripe_subscription_id", subscription.id);
    // A weekly yard plan member who stopped paying monthly.
    if (subscription.metadata?.weekly_order_id) {
      await admin
        .from("weekly_plan_orders")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("stripe_subscription_id", subscription.id);
    }
  }

  return NextResponse.json({ received: true });
}

/** A scheduled instalment, or a subscription renewal. */
async function recordInvoicePayment(invoice: Stripe.Invoice): Promise<void> {
  // Cash or a check marked as paid outside Stripe was recorded by the
  // person who took it; a second row here would count it twice.
  if ((invoice as { paid_out_of_band?: boolean }).paid_out_of_band) return;
  const admin = createAdminClient();

  const stripeCustomerId =
    typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id ?? null;
  if (!stripeCustomerId) return;

  const customerId = await contactForStripeCustomer(stripeCustomerId);

  // Which instalment this was, if it was one of ours.
  const { data: instalment } = await admin
    .from("payment_plan_instalments")
    .select("id, plan_id")
    .eq("stripe_invoice_id", invoice.id)
    .maybeSingle();

  const planId = instalment?.plan_id ?? null;

  // Not an instalment: the invoice raised when the proposal was signed.
  // Paying it is a payment on the job like any other.
  if (!planId) {
    const { data: jobInvoice } = await admin
      .from("invoices")
      .select("id, job_id, organization_id")
      .eq("stripe_invoice_id", invoice.id)
      .maybeSingle();
    if (!jobInvoice) {
      await recordSnowInvoicePayment(invoice, customerId);
      return;
    }
    await recordStripePayment({
      organizationId: jobInvoice.organization_id,
      customerId,
      jobId: jobInvoice.job_id,
      planId: null,
      instalmentId: null,
      amountCents: invoice.amount_paid ?? 0,
      workCents: invoiceWorkCents(invoice),
      paymentIntentId: invoice.id ?? null,
      invoiceId: invoice.id ?? null,
    });
    return;
  }

  const organizationId = await orgForPlan(planId);
  if (!organizationId) return;

  const { data: plan } = await admin
    .from("payment_plans")
    .select("job_id")
    .eq("id", planId!)
    .maybeSingle();

  await recordStripePayment({
    organizationId,
    customerId,
    jobId: plan?.job_id ?? null,
    planId,
    instalmentId: instalment?.id ?? null,
    amountCents: invoice.amount_paid ?? 0,
    workCents: invoiceWorkCents(invoice),
    paymentIntentId: invoice.id ?? null,
    invoiceId: invoice.id ?? null,
  });
}

/**
 * What an invoice was for before any card fee. The invoices the app sends
 * have no fee line, so this is all of it; older ones that added a
 * "processing fee" line have that taken off. Without it the payment was
 * split as if 3.5% were always a fee, and a job paid in full read a few
 * dollars short.
 */
function invoiceWorkCents(invoice: Stripe.Invoice): number {
  const paid = invoice.amount_paid ?? 0;
  const fee = (invoice.lines?.data ?? [])
    .filter((line) => /processing|surcharge|card fee/i.test(line.description ?? ""))
    .reduce((sum, line) => sum + (line.amount ?? 0), 0);
  return Math.max(0, paid - fee);
}

async function orgForPlan(planId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_plans")
    .select("organization_id")
    .eq("id", planId)
    .maybeSingle();
  return data?.organization_id ?? null;
}

/** snow_event_invoices is newer than the generated types. */
function snowInvoices(admin: ReturnType<typeof createAdminClient>) {
  return (admin as unknown as SupabaseClient).from("snow_event_invoices");
}

/** A snow event's invoice, paid: recorded against the client and the salt job, like any other payment. */
async function recordSnowInvoicePayment(invoice: Stripe.Invoice, customerId: string | null): Promise<void> {
  const admin = createAdminClient();
  const { data } = await snowInvoices(admin).select("id, organization_id, job_id").eq("stripe_invoice_id", invoice.id).maybeSingle();
  const row = data as { id: string; organization_id: string; job_id: string | null } | null;
  if (!row) return;
  await recordStripePayment({
    organizationId: row.organization_id,
    customerId,
    jobId: row.job_id,
    planId: null,
    instalmentId: null,
    amountCents: invoice.amount_paid ?? 0,
    workCents: invoiceWorkCents(invoice),
    paymentIntentId: invoice.id ?? null,
    invoiceId: invoice.id ?? null,
  });
}
