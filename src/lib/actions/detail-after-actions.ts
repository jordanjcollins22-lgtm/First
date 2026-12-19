"use server";

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { absolute } from "@/lib/proposal-flow";
import { NO_PAY_LATER } from "@/lib/pay-later";
import {
  isDemoSlug,
  DEMO_PARTNER_ID,
  demoUpdate,
} from "@/lib/data/detail-demo";
import {
  currentPartner,
  detailQuoteBySlug,
  partnerIdForSlug,
  partnerQuote,
} from "@/lib/data/detail-quotes-data";
import { appBase, emailApex } from "@/lib/data/detail-email";
import {
  mergeSettings,
  shortMoney,
  VEHICLE_TYPES,
  type DetailVehicle,
  type VehicleType,
} from "@/lib/detail-quotes";

/**
 * After the detail (Jordan 2026-12-19): Apex marks the job done, and the
 * client's page offers the Monthly plan and a refer-a-friend link.
 */

type Failed = { ok: false; message: string };

function fail(err: unknown): Failed {
  console.error("detail after-action failed:", err);
  return {
    ok: false,
    message: "Something went wrong on our end. Please try again.",
  };
}

function text(v: unknown, max: number): string {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Apex: the detail is finished (or undo it). Only a paid job. */
export async function markDetailDone(
  id: string,
  done: boolean,
): Promise<{ ok: true; doneAt: string | null } | Failed> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    const quote = await partnerQuote(partner, id);
    if (!quote) return { ok: false, message: "That quote wasn't found." };
    if (quote.status !== "paid")
      return { ok: false, message: "Only a paid job can be marked done." };
    const doneAt = done ? new Date().toISOString() : null;
    if (partner.id === DEMO_PARTNER_ID) {
      await demoUpdate(id, { doneAt });
      return { ok: true, doneAt };
    }
    const { error } = await createAdminClient()
      .from("detail_quotes")
      .update({ done_at: doneAt, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) return fail(error);
    return { ok: true, doneAt };
  } catch (err) {
    return fail(err);
  }
}

/** Apex: they gave the referrer their reward for this friend. */
export async function markReferralRewardGiven(
  id: string,
): Promise<{ ok: true } | Failed> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    const quote = await partnerQuote(partner, id);
    if (!quote?.referredByName)
      return { ok: false, message: "That friend wasn't found." };
    if (partner.id === DEMO_PARTNER_ID) {
      await demoUpdate(id, { referralRewardGivenAt: new Date().toISOString() });
      return { ok: true };
    }
    const { error } = await createAdminClient()
      .from("detail_quotes")
      .update({ referral_reward_given_at: new Date().toISOString() })
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) return fail(error);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Client: sign up for the Monthly plan from their finished detail's page.
 * The price comes from Apex's Settings on the server, never from the page.
 */
export async function startDetailPlanCheckout(
  slug: string,
): Promise<{ ok: true; url: string } | Failed> {
  try {
    const quote = await detailQuoteBySlug(slug, false);
    if (!quote || quote.kind !== "quote" || !quote.doneAt)
      return { ok: false, message: "This page can't start a plan." };
    if (quote.plan?.status === "active")
      return {
        ok: false,
        message: "You're already on the monthly plan. Thank you!",
      };
    const offer = quote.monthlyOffer;
    if (!offer)
      return {
        ok: false,
        message: "The monthly plan isn't available right now.",
      };
    if (isDemoSlug(slug))
      return {
        ok: false,
        message:
          "Demo link: on a real page this opens the card form to start the plan.",
      };
    if (!isStripeConfigured)
      return { ok: false, message: "Card payments aren't switched on yet." };
    const base = await appBase();
    const vehicles = quote.vehicles.map((v) => v.name || v.type).join(" + ");
    const metadata = {
      brand: "apex-shine",
      detail_plan: quote.slug,
      detail_quote_id: quote.id,
      monthly_cents: String(offer.cents),
    };
    const session = await stripeClient().checkout.sessions.create({
      mode: "subscription",
      ...NO_PAY_LATER,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: offer.cents,
            recurring: { interval: "month" },
            product_data: {
              name: `Apex Shine ${offer.title}${vehicles ? ` (${vehicles})` : ""}`,
              ...(quote.address ? { description: quote.address } : {}),
            },
          },
          quantity: 1,
        },
      ],
      subscription_data: { metadata },
      success_url: `${absolute(base, `/detail/${quote.slug}`)}?plan={CHECKOUT_SESSION_ID}`,
      cancel_url: absolute(base, `/detail/${quote.slug}`),
      metadata,
    });
    if (!session.url)
      return { ok: false, message: "Couldn't open the card form. Try again." };
    return { ok: true, url: session.url };
  } catch (err) {
    return fail(err);
  }
}

/** Client: stop the Monthly plan. Nothing more is charged; visits already paid stay. */
export async function cancelDetailPlan(
  slug: string,
): Promise<{ ok: true } | Failed> {
  try {
    if (isDemoSlug(slug))
      return { ok: false, message: "Demo link: nothing to cancel." };
    if (!/^[0-9a-f]{8,32}$/i.test(slug))
      return { ok: false, message: "Not found." };
    const { data: row } = await createAdminClient()
      .from("detail_quotes")
      .select("id, partner_id, client_name, plan_subscription_id, plan_status")
      .eq("slug", slug)
      .maybeSingle();
    if (!row?.plan_subscription_id || row.plan_status !== "active")
      return { ok: false, message: "There's no active plan on this page." };
    await stripeClient().subscriptions.cancel(row.plan_subscription_id);
    await createAdminClient()
      .from("detail_quotes")
      .update({
        plan_status: "cancelled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    const { data: partner } = await createAdminClient()
      .from("detail_partners")
      .select("settings")
      .eq("id", row.partner_id)
      .maybeSingle();
    await emailApex(
      mergeSettings(partner?.settings).booking.notifyEmail,
      `Monthly plan cancelled: ${row.client_name || "client"}`,
      [
        `${row.client_name || "A client"} cancelled their monthly plan from their page.`,
      ],
    ).catch((err) => console.error("Apex cancel email failed:", err));
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface FriendRequestInput {
  /** The referring client's quote slug, from their link. */
  ref: string;
  name: string;
  phone: string;
  address: string;
  vehicles: { type: string; name: string }[];
  request: string;
  /** Hidden field people never fill in; bots do. */
  website?: string;
}

/**
 * A friend asks for a quote from a client's refer-a-friend link. It lands on
 * Apex's home as a draft with the friend's discount already on it, and Apex
 * gets an email.
 */
export async function submitFriendRequest(
  input: FriendRequestInput,
): Promise<{ ok: true } | Failed> {
  try {
    if (input.website) return { ok: true };
    const ref = String(input.ref ?? "");
    if (isDemoSlug(ref))
      return { ok: false, message: "Demo link: nothing was sent." };
    const referrer = await detailQuoteBySlug(ref, false);
    const partnerId = referrer ? await partnerIdForSlug(ref) : null;
    if (!referrer || !partnerId || !referrer.referral.enabled)
      return { ok: false, message: "This link isn't active." };
    const name = text(input.name, 80);
    const phone = text(input.phone, 30);
    const address = text(input.address, 200);
    if (!name) return { ok: false, message: "Add your name." };
    if (phone.replace(/\D/g, "").length < 10)
      return { ok: false, message: "Add a phone number we can text." };
    const vehicles: DetailVehicle[] = (
      Array.isArray(input.vehicles) ? input.vehicles : []
    )
      .slice(0, 6)
      .map((v, i) => ({
        key: `v${i + 1}${randomBytes(2).toString("hex")}`,
        name: text(v?.name, 60),
        type: (VEHICLE_TYPES.includes(v?.type as VehicleType)
          ? v.type
          : "Other") as VehicleType,
      }));
    if (!vehicles.length)
      return { ok: false, message: "Add at least one vehicle." };

    const db = createAdminClient();
    // Same slug style as Apex's own quotes; a draft, so its link shows nothing yet.
    const slug = randomBytes(6).toString("hex");
    const { error } = await db.from("detail_quotes").insert({
      partner_id: partnerId,
      slug,
      status: "draft",
      kind: "quote",
      client_name: name,
      client_phone: phone,
      address: address || null,
      vehicles,
      request: [text(input.request, 500), `Phone: ${phone}`]
        .filter(Boolean)
        .join(" · "),
      referred_by: referrer.id,
      referred_by_name: referrer.clientName || "a client",
    });
    if (error) return fail(error);
    await emailApex(
      referrer.booking.notifyEmail,
      `New referral: ${name} (friend of ${referrer.clientName || "a client"})`,
      [
        `${name} asked for a quote from ${referrer.clientName || "a client"}'s refer-a-friend link.`,
        "",
        `Phone: ${phone}`,
        `Address: ${address || "(not given)"}`,
        `Vehicles: ${vehicles.map((v) => v.name || v.type).join(" + ")}`,
        ...(input.request
          ? [`They asked for: ${text(input.request, 500)}`]
          : []),
        "",
        `It's on your home screen as a draft with their ${shortMoney(referrer.referral.friendOffCents)} off ready to go.`,
        "/detail/partner",
      ],
    ).catch((err) => console.error("Apex referral email failed:", err));
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
