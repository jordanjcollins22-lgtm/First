import type Stripe from "stripe";
import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { commission } from "@/lib/detail-quotes";
import { emailApex } from "@/lib/data/detail-email";

/**
 * Apex Shine's Monthly plan (Jordan 2026-12-19). A client signs up from the
 * page of a finished detail; Stripe bills them every month, and every paid
 * month becomes its own paid "monthly" visit, a copy of their original quote
 * at the monthly price. The visit's page asks them to pick a time with the
 * same booking step a one-time detail uses, so nothing about scheduling is new.
 *
 * Server only, and not server actions. Everything is idempotent: Stripe
 * retries webhooks, and the client can reload the page they come back to.
 */

const SLUG_RE = /^[0-9a-f]{8,32}$/i;

/** The client came back from signing up (or Stripe told us): switch the plan on. */
export async function settleDetailPlan(
  slug: string,
  sessionId: string,
): Promise<void> {
  try {
    if (!isStripeConfigured || !SLUG_RE.test(slug)) return;
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return;
    const session = await stripeClient().checkout.sessions.retrieve(sessionId);
    if (
      session.metadata?.detail_plan !== slug ||
      session.mode !== "subscription" ||
      session.status !== "complete"
    )
      return;
    const subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : (session.subscription?.id ?? null);
    if (!subscriptionId) return;
    const monthly = Number(session.metadata?.monthly_cents ?? 0);
    await createAdminClient()
      .from("detail_quotes")
      .update({
        plan_subscription_id: subscriptionId,
        plan_status: "active",
        plan_monthly_cents: monthly > 0 ? monthly : (session.amount_total ?? 0),
        updated_at: new Date().toISOString(),
      })
      .eq("slug", slug)
      .is("plan_subscription_id", null);
    const invoiceId =
      typeof session.invoice === "string"
        ? session.invoice
        : (session.invoice?.id ?? null);
    if (invoiceId)
      await createPlanVisit(
        subscriptionId,
        invoiceId,
        session.amount_total ?? 0,
      );
  } catch (err) {
    console.error("couldn't settle an Apex monthly plan:", err);
  }
}

/** A paid month on an Apex plan. True when the invoice was one of ours. */
export async function recordDetailPlanInvoice(
  invoice: Stripe.Invoice,
): Promise<boolean> {
  const details = invoice.parent?.subscription_details;
  if (details?.metadata?.brand !== "apex-shine") return false;
  const sub = details.subscription;
  const subscriptionId = typeof sub === "string" ? sub : (sub?.id ?? null);
  if (!subscriptionId || !invoice.id) return true;
  try {
    await createPlanVisit(subscriptionId, invoice.id, invoice.amount_paid ?? 0);
  } catch (err) {
    console.error("couldn't record an Apex monthly payment:", err);
  }
  return true;
}

/** Stripe ended the subscription (the client cancelled, or cards kept failing). */
export async function endDetailPlan(subscriptionId: string): Promise<void> {
  await createAdminClient()
    .from("detail_quotes")
    .update({ plan_status: "cancelled", updated_at: new Date().toISOString() })
    .eq("plan_subscription_id", subscriptionId);
}

/**
 * One month's visit: a paid copy of the original quote at the monthly price,
 * waiting for the client to pick a time. Once per invoice (unique index).
 */
async function createPlanVisit(
  subscriptionId: string,
  invoiceId: string,
  amountCents: number,
): Promise<void> {
  const admin = createAdminClient();
  const { data: already } = await admin
    .from("detail_quotes")
    .select("id")
    .eq("plan_invoice_id", invoiceId)
    .maybeSingle();
  if (already) return;
  const { data: parent } = await admin
    .from("detail_quotes")
    .select("*")
    .eq("plan_subscription_id", subscriptionId)
    .maybeSingle();
  if (!parent) return;
  const { data: partner } = await admin
    .from("detail_partners")
    .select("fee_bps, settings")
    .eq("id", parent.partner_id)
    .maybeSingle();
  const title =
    (partner?.settings as { monthly?: { title?: string } } | null)?.monthly
      ?.title || "Monthly Shine";
  const now = new Date().toISOString();
  const slug = randomBytes(6).toString("hex");
  const { error } = await admin.from("detail_quotes").insert({
    partner_id: parent.partner_id,
    slug,
    status: "paid",
    kind: "monthly",
    parent_quote_id: parent.id,
    plan_invoice_id: invoiceId,
    client_name: parent.client_name,
    client_phone: parent.client_phone,
    address: parent.address,
    vehicles: parent.vehicles,
    request: null,
    service_title: title,
    service_subtitle: "Monthly visit",
    service_blurb:
      "Your monthly visit to keep it looking like the day we finished.",
    exterior: parent.exterior,
    interior: parent.interior,
    base_cents: parent.plan_monthly_cents ?? amountCents,
    completion_time: parent.completion_time,
    add_ons: [],
    expenses: parent.expenses,
    notes: [],
    picks: [],
    amount_paid_cents: amountCents,
    fee_cents: commission(amountCents, partner?.fee_bps ?? 500),
    approved_at: now,
    paid_at: now,
  });
  // 23505: the same invoice landed twice at once; the other one made it.
  if (error && error.code !== "23505") throw error;
  if (error) return;

  const s = partner?.settings as { booking?: { notifyEmail?: string } } | null;
  await emailApex(
    s?.booking?.notifyEmail || "jace@apexshinemobile.com",
    `Monthly plan paid: ${parent.client_name || "client"}`,
    [
      `${parent.client_name || "A client"} paid this month's ${title} ($${(amountCents / 100).toFixed(2)}).`,
      "",
      "Their visit is on your home screen. Text them this link so they pick a time:",
      `/detail/${slug}`,
    ],
  ).catch((err) => console.error("Apex plan email failed:", err));
}
