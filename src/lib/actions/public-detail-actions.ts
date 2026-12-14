"use server";

import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { detailQuoteBySlug, pricePicks, type DetailPick } from "@/lib/detail-quotes";

/**
 * Open the card form for an Apex Shine detailing quote.
 *
 * Prices come from the quote on the server, never from the page. The session
 * carries no organization_id or job_id on purpose, so the landscaping books
 * never record a detailing payment as landscaping revenue.
 */
export async function startDetailCheckout(input: {
  slug: string;
  picks: DetailPick[];
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  try {
    const quote = detailQuoteBySlug(input.slug);
    if (!quote) return { ok: false, message: "This quote isn't active." };
    if (!isStripeConfigured) return { ok: false, message: "Card payments aren't switched on yet." };

    const baseUrl = await outboundBaseUrl();
    if (!baseUrl) return { ok: false, message: "Couldn't start that payment. Try again." };

    const picks = pricePicks(quote, Array.isArray(input.picks) ? input.picks.slice(0, 50) : []);
    const session = await stripeClient().checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: quote.baseCents,
            product_data: {
              name: `Apex Shine: ${quote.baseLabel}`,
              description: `${quote.serviceTitle}, ${quote.serviceSubtitle.toLowerCase()}. ${quote.location}`,
            },
          },
          quantity: 1,
        },
        ...picks.map((p) => ({
          price_data: {
            currency: "usd",
            unit_amount: p.addOn.cents,
            product_data: { name: `${p.addOn.label} (${p.vehicle.name})` },
          },
          quantity: 1,
        })),
      ],
      success_url: `${absolute(baseUrl, `/detail/${quote.slug}`)}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: absolute(baseUrl, `/detail/${quote.slug}`),
      metadata: {
        brand: "apex-shine",
        detail_quote: quote.slug,
        add_ons: picks.map((p) => `${p.vehicle.key}:${p.addOn.key}`).join(",").slice(0, 490),
      },
    });

    if (!session.url) return { ok: false, message: "Couldn't open the card form. Try again." };
    return { ok: true, url: session.url };
  } catch (err) {
    console.error("detail checkout failed:", err);
    return { ok: false, message: "Something went wrong on our end. Please try again." };
  }
}

/** Whether the session they came back with is a paid one for this quote. */
export async function detailPaid(slug: string, sessionId: string): Promise<{ paid: boolean; amountCents: number }> {
  try {
    if (!isStripeConfigured || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return { paid: false, amountCents: 0 };
    const session = await stripeClient().checkout.sessions.retrieve(sessionId);
    const paid = session.metadata?.detail_quote === slug && session.payment_status === "paid";
    return { paid, amountCents: paid ? session.amount_total ?? 0 : 0 };
  } catch {
    return { paid: false, amountCents: 0 };
  }
}
