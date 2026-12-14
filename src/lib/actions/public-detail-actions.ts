"use server";

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import {
  DEMO_PARTNER,
  demoCreate,
  demoDelete,
  demoUpdate,
  isDemoSlug,
} from "@/lib/data/detail-demo";
import {
  partnerByKey,
  partnerQuote,
  detailQuoteBySlug,
} from "@/lib/data/detail-quotes-data";
import {
  blockers,
  DEFAULT_ADD_ONS,
  DEFAULT_EXTERIOR,
  DEFAULT_INTERIOR,
  pricePicks,
  VEHICLE_TYPES,
  type DetailAddOn,
  type DetailExpense,
  type DetailPick,
  type DetailVehicle,
} from "@/lib/detail-quotes";

/**
 * Apex Shine's quote builder and their clients' pay pages.
 *
 * Nobody here has an account. The partner's key in their link is the whole of
 * their access to their own quotes; a quote's slug is the whole of a client's
 * access to that one quote. Everything runs on the admin client.
 *
 * Checkout sessions carry no organization_id or job_id on purpose, so the
 * landscaping books never count a detailing sale as landscaping revenue.
 */

type Failed = { ok: false; message: string };

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function fail(err: unknown): Failed {
  console.error("detail action failed:", err);
  return {
    ok: false,
    message: "Something went wrong on our end. Please try again.",
  };
}

/** A blank quote with Apex's standard service and add-on menu, ready to fill in. */
export async function createDetailQuote(
  key: string,
): Promise<{ ok: true; id: string } | Failed> {
  try {
    const partner = await partnerByKey(key);
    if (!partner) return { ok: false, message: "This link isn't active." };
    if (partner.id === DEMO_PARTNER.id)
      return { ok: true, id: await demoCreate() };
    const { data, error } = await createAdminClient()
      .from("detail_quotes")
      .insert({
        partner_id: partner.id,
        slug: randomBytes(6).toString("hex"),
        status: "draft",
        service_blurb:
          "A deep clean inside and out to restore, refresh, and protect your vehicle.",
        exterior: DEFAULT_EXTERIOR,
        interior: DEFAULT_INTERIOR,
        completion_time: "3 – 4 Hours",
        add_ons: DEFAULT_ADD_ONS,
        expenses: [],
        vehicles: [],
      })
      .select("id")
      .single();
    if (error || !data) return fail(error);
    return { ok: true, id: data.id };
  } catch (err) {
    return fail(err);
  }
}

export interface DetailQuoteInput {
  clientName: string;
  address: string;
  serviceDate: string;
  request: string;
  vehicles: DetailVehicle[];
  serviceTitle: string;
  serviceSubtitle: string;
  serviceBlurb: string;
  completionTime: string;
  baseCents: number;
  addOns: DetailAddOn[];
  expenses: DetailExpense[];
  notes: string[];
}

function cents(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v >= 0 ? Math.min(v, 10_000_000) : 0;
}

function text(s: unknown, max = 300): string {
  return typeof s === "string" ? s.trim().slice(0, max) : "";
}

function clean(input: DetailQuoteInput): DetailQuoteInput {
  return {
    clientName: text(input.clientName, 120),
    address: text(input.address, 200),
    serviceDate: text(input.serviceDate, 80),
    request: text(input.request, 1000),
    vehicles: arr<DetailVehicle>(input.vehicles)
      .slice(0, 10)
      .map((v, i) => ({
        key: text(v.key, 40).replace(/[^a-z0-9-]/gi, "") || `v${i + 1}`,
        name: text(v.name, 80),
        type: VEHICLE_TYPES.includes(v.type) ? v.type : "Other",
        photo:
          typeof v.photo === "string" && v.photo.startsWith("/detail/")
            ? v.photo
            : null,
      })),
    serviceTitle: text(input.serviceTitle, 80) || "Complete Detail",
    serviceSubtitle: text(input.serviceSubtitle, 80),
    serviceBlurb: text(input.serviceBlurb, 400),
    completionTime: text(input.completionTime, 40),
    baseCents: cents(input.baseCents),
    addOns: arr<DetailAddOn>(input.addOns)
      .slice(0, 20)
      .map((a, i) => ({
        key: text(a.key, 40).replace(/[^a-z0-9-]/gi, "") || `addon-${i + 1}`,
        label: text(a.label, 80),
        cents: cents(a.cents),
        costCents: cents(a.costCents),
      }))
      .filter((a) => a.label && a.cents > 0),
    expenses: arr<DetailExpense>(input.expenses)
      .slice(0, 30)
      .map((e) => ({
        label: text(e.label, 80) || "Expense",
        cents: cents(e.cents),
      })),
    notes: arr<string>(input.notes)
      .map((n) => text(n, 300))
      .filter(Boolean)
      .slice(0, 10),
  };
}

/**
 * Save the partner's quote. With approve, it also checks every price keeps
 * 50% after fees and expenses, and turns the client link on.
 * A paid quote can't be changed.
 */
export async function saveDetailQuote(
  key: string,
  id: string,
  input: DetailQuoteInput,
  approve: boolean,
): Promise<{ ok: true; slug: string; status: string } | Failed> {
  try {
    const partner = await partnerByKey(key);
    if (!partner) return { ok: false, message: "This link isn't active." };
    const current = await partnerQuote(partner, id);
    if (!current) return { ok: false, message: "That quote wasn't found." };
    if (current.status === "paid")
      return {
        ok: false,
        message: "This quote is already paid, so it can't change.",
      };

    const q = clean(input);
    if (approve) {
      const why = blockers({ ...q, feeBps: partner.feeBps });
      if (why.length) return { ok: false, message: why[0] };
    }
    // Once the link is live it stays live; saving again keeps it current.
    const status = approve || current.status === "sent" ? "sent" : "draft";
    if (status === "sent") {
      const why = blockers({ ...q, feeBps: partner.feeBps });
      if (why.length)
        return {
          ok: false,
          message: `The client link is live, so it has to keep 50%: ${why[0]}`,
        };
    }

    if (partner.id === DEMO_PARTNER.id) {
      await demoUpdate(id, { ...q, status });
      return { ok: true, slug: current.slug, status };
    }

    const { error } = await createAdminClient()
      .from("detail_quotes")
      .update({
        client_name: q.clientName || null,
        address: q.address || null,
        service_date: q.serviceDate || null,
        request: q.request || null,
        vehicles: q.vehicles,
        service_title: q.serviceTitle,
        service_subtitle: q.serviceSubtitle,
        service_blurb: q.serviceBlurb || null,
        completion_time: q.completionTime || null,
        base_cents: q.baseCents,
        add_ons: q.addOns,
        expenses: q.expenses,
        notes: q.notes,
        status,
        ...(approve && current.status === "draft"
          ? { approved_at: new Date().toISOString() }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) return fail(error);
    return { ok: true, slug: current.slug, status };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteDetailQuote(
  key: string,
  id: string,
): Promise<{ ok: true } | Failed> {
  try {
    const partner = await partnerByKey(key);
    if (!partner) return { ok: false, message: "This link isn't active." };
    const current = await partnerQuote(partner, id);
    if (!current) return { ok: false, message: "That quote wasn't found." };
    if (current.status === "paid")
      return { ok: false, message: "A paid quote can't be deleted." };
    if (partner.id === DEMO_PARTNER.id) {
      await demoDelete(id);
      return { ok: true };
    }
    await createAdminClient()
      .from("detail_quotes")
      .delete()
      .eq("id", id)
      .eq("partner_id", partner.id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Open the card form. Prices come from the saved quote, never the page. */
export async function startDetailCheckout(input: {
  slug: string;
  picks: DetailPick[];
}): Promise<{ ok: true; url: string } | Failed> {
  try {
    const quote = await detailQuoteBySlug(input.slug, false);
    if (!quote || quote.status === "draft")
      return { ok: false, message: "This quote isn't active." };
    if (quote.status === "paid")
      return { ok: false, message: "This quote is already paid. Thank you!" };
    if (isDemoSlug(quote.slug))
      return {
        ok: false,
        message:
          "Demo link: on a real quote this button opens the card form to pay.",
      };
    if (!isStripeConfigured)
      return { ok: false, message: "Card payments aren't switched on yet." };

    const baseUrl = await outboundBaseUrl();
    if (!baseUrl)
      return { ok: false, message: "Couldn't start that payment. Try again." };

    const picks = pricePicks(
      quote,
      Array.isArray(input.picks) ? input.picks.slice(0, 100) : [],
    );
    const vehicles = quote.vehicles.map((v) => v.name || v.type).join(" + ");
    const session = await stripeClient().checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: quote.baseCents,
            product_data: {
              name: `Apex Shine: ${quote.serviceTitle}${vehicles ? ` (${vehicles})` : ""}`,
              ...(quote.address ? { description: quote.address } : {}),
            },
          },
          quantity: 1,
        },
        ...picks.map((p) => ({
          price_data: {
            currency: "usd",
            unit_amount: p.addOn.cents,
            product_data: {
              name: `${p.addOn.label} (${p.vehicle.name || p.vehicle.type})`,
            },
          },
          quantity: 1,
        })),
      ],
      success_url: `${absolute(baseUrl, `/detail/${quote.slug}`)}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: absolute(baseUrl, `/detail/${quote.slug}`),
      metadata: {
        brand: "apex-shine",
        detail_quote: quote.slug,
        detail_quote_id: quote.id,
        add_ons: picks
          .map((p) => `${p.vehicle.key}:${p.addOn.key}`)
          .join(",")
          .slice(0, 490),
      },
    });
    if (!session.url)
      return { ok: false, message: "Couldn't open the card form. Try again." };

    await createAdminClient()
      .from("detail_quotes")
      .update({
        checkout_session_id: session.id,
        picks: picks.map((p) => `${p.vehicle.key}:${p.addOn.key}`),
        updated_at: new Date().toISOString(),
      })
      .eq("id", quote.id)
      .neq("status", "paid");
    return { ok: true, url: session.url };
  } catch (err) {
    return fail(err);
  }
}
