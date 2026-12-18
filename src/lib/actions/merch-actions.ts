"use server";

import type Stripe from "stripe";

import { isPrintfulConfigured, isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import {
  checkMerchOrder,
  decodeLines,
  dollars,
  encodeLines,
  merchItem,
  MERCH_DESIGNS,
  priceWithFee,
  MERCH_FEE_CENTS,
  type MerchRecipient,
} from "@/lib/merch";
import { estimateCosts, placeOrder } from "@/lib/printful";
import { getCurrentProfile } from "@/lib/data/team";
import { readDesignDecisions, writeDesignDecisions, type DesignDecisions } from "@/lib/data/merch-approvals";
import { isOwnerLevel } from "@/lib/roles";
import { NO_PAY_LATER } from "@/lib/pay-later";

/**
 * The merch page's two steps, and the webhook's one.
 *
 * Quote: ask Printful what this exact order costs us, add a dollar.
 * Checkout: ask again (never trust a price the browser sends), open Stripe.
 * Place: once Stripe says paid, send the same order to Printful.
 *
 * No table of our own: the order rides in the Stripe session's metadata and
 * its result is written back onto the payment intent, which is where anybody
 * looking at the payment in Stripe will see it.
 */

export type MerchQuote =
  | { ok: true; printfulCents: number; feeCents: number; totalCents: number; label: string; shippingLabel: string }
  | { ok: false; message: string };

export type MerchStarted = { ok: true; url: string } | { ok: false; message: string };

function notReady(): string | null {
  if (!isPrintfulConfigured) return "Merch ordering isn't switched on yet.";
  if (!isStripeConfigured) return "Card payments aren't switched on yet.";
  return null;
}

export async function quoteMerch(input: { lines: unknown; recipient: unknown }): Promise<MerchQuote> {
  const blocked = notReady();
  if (blocked) return { ok: false, message: blocked };
  const checked = checkMerchOrder(input);
  if (!checked.ok) return checked;
  try {
    const baseUrl = await outboundBaseUrl();
    const costs = await estimateCosts(checked.value.lines, checked.value.recipient, baseUrl);
    const totalCents = priceWithFee(costs.total);
    return {
      ok: true,
      printfulCents: totalCents - MERCH_FEE_CENTS,
      feeCents: MERCH_FEE_CENTS,
      totalCents,
      label: dollars(totalCents),
      shippingLabel: dollars(Math.round(Number(costs.shipping) * 100)),
    };
  } catch (err) {
    console.error("merch quote failed:", err);
    return { ok: false, message: err instanceof Error ? err.message : "Couldn't get a price. Try again." };
  }
}

export async function startMerchCheckout(input: { lines: unknown; recipient: unknown }): Promise<MerchStarted> {
  const quote = await quoteMerch(input);
  if (!quote.ok) return quote;
  const checked = checkMerchOrder(input);
  if (!checked.ok) return checked;
  const { lines, recipient } = checked.value;

  try {
    const baseUrl = await outboundBaseUrl();
    const summary = lines
      .map((l) => `${l.quantity} x ${merchItem(l.item)!.name}${l.size === "One size" ? "" : ` (${l.size})`}`)
      .join(", ");
    const session = await stripeClient().checkout.sessions.create({
      mode: "payment",
      ...NO_PAY_LATER,
      customer_email: recipient.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: quote.printfulCents,
            product_data: { name: "JS Landscaping merch", description: `${summary}. Printing, shipping and tax at cost.` },
          },
          quantity: 1,
        },
        {
          price_data: { currency: "usd", unit_amount: quote.feeCents, product_data: { name: "Order fee" } },
          quantity: 1,
        },
      ],
      success_url: new URL("/merch?paid=1", baseUrl).toString(),
      cancel_url: new URL("/merch", baseUrl).toString(),
      metadata: {
        merch_order: "1",
        merch_lines: encodeLines(lines),
        merch_recipient: JSON.stringify(recipient).slice(0, 500),
        printful_cents: String(quote.printfulCents),
      },
    });
    if (!session.url) return { ok: false, message: "Couldn't open the card form. Try again." };
    return { ok: true, url: session.url };
  } catch (err) {
    console.error("merch checkout failed:", err);
    return { ok: false, message: "Couldn't open the card form. Try again." };
  }
}

/**
 * Send a paid merch session to Printful. Called by the Stripe webhook.
 *
 * Safe to call twice: the payment intent remembers the Printful order once it
 * is placed, and Printful itself refuses a second order with the same
 * external_id. A failure is written onto the payment intent and logged, so a
 * paid order that didn't go through is visible in Stripe rather than lost.
 */
export async function placeMerchOrderForSession(session: Stripe.Checkout.Session): Promise<void> {
  if (session.metadata?.merch_order !== "1" || session.payment_status !== "paid") return;
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intentId || !isPrintfulConfigured) return;

  const stripe = stripeClient();
  const intent = await stripe.paymentIntents.retrieve(intentId);
  if (intent.metadata?.printful_order_id) return;

  try {
    const recipient = JSON.parse(session.metadata.merch_recipient ?? "{}") as MerchRecipient;
    const lines = decodeLines(session.metadata.merch_lines ?? "");
    const baseUrl = await outboundBaseUrl().catch(() => "https://app.jslandscapingmd.com");
    const order = await placeOrder({ externalId: intentId, lines, recipient, baseUrl });
    await stripe.paymentIntents.update(intentId, {
      metadata: { printful_order_id: String(order.id), printful_status: order.status, printful_error: "" },
    });
    console.info("merch order placed", { intentId, printfulOrderId: order.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("merch order failed:", { intentId, message });
    await stripe.paymentIntents
      .update(intentId, { metadata: { printful_error: message.slice(0, 500) } })
      .catch(() => {});
  }
}

/** The owner approves or turns down a design idea; approved ones become orderable. */
export async function decideMerchDesign(
  key: string,
  decision: "yes" | "no",
  why?: string
): Promise<{ ok: true; decisions: DesignDecisions } | { ok: false; message: string }> {
  if (!MERCH_DESIGNS.some((d) => d.key === key)) return { ok: false, message: "Unknown design." };
  if (decision !== "yes" && decision !== "no") return { ok: false, message: "Pick Yes or No." };
  const profile = await getCurrentProfile();
  if (!profile || !isOwnerLevel(profile.roles)) return { ok: false, message: "Only an owner can approve designs. Log in first." };
  const all = await readDesignDecisions();
  all[key] = { decision, ...(why?.trim() ? { why: why.trim().slice(0, 500) } : {}), at: new Date().toISOString() };
  if (!(await writeDesignDecisions(all))) return { ok: false, message: "Couldn't save. Try again." };
  return { ok: true, decisions: all };
}
