"use server";

import { headers } from "next/headers";

import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { findDuplicateCustomer, findDuplicateProperty, mergeableFields } from "@/lib/dedupe";
import { ensureClientAccount } from "@/lib/data/client-accounts";
import { lookupAddress } from "@/lib/mapbox-geocoding";
import { fetchLotFromCounty } from "@/lib/data/lot-map";
import { estimateLawn } from "@/lib/mow-price";
import { serviceZone, type AreaZone } from "@/lib/service-area";
import { notifyTeamMember } from "@/lib/notifications";
import { alertTeam as textLeadTeam } from "@/lib/data/ad-lead-autopilot";
import { fbcFromClickId, metaEndpoint, metaEvent, type MetaEventInput } from "@/lib/meta-capi";
import { NO_PAY_LATER } from "@/lib/pay-later";
import {
  dollars,
  isPayWay,
  PLAN_SERVICES,
  planPrice,
  planSizeByKey,
  planSizeFor,
  type PayWay,
} from "@/lib/weekly-plan";

/**
 * The Every Week Yard Plan, bought from /weekly by somebody with no account.
 *
 * Same shape as the salting page: the address finds the yard on the county
 * map, the price is worked out here from the server's own sizes (the browser
 * shows a price, it never names one), and nothing downstream is made until
 * the money lands. Then the client, the property and a sold job are created
 * and the team is texted to call and set the first visit.
 */

type Admin = ReturnType<typeof createAdminClient>;

export type WeeklyResult = { ok: true; url: string } | { ok: false; message: string };

function describe(err: unknown): string {
  console.error("weekly plan action failed:", err);
  return "Something went wrong on our end. Please try again.";
}

async function organization(): Promise<{ admin: Admin; org: { id: string; name: string } | null }> {
  const admin = createAdminClient();
  const { data } = await admin.from("organizations").select("id, name").order("created_at").limit(1).maybeSingle();
  return { admin, org: (data as { id: string; name: string } | null) ?? null };
}

/** Texts the account managers and owners, like every other ad lead. */
async function alertTeam(admin: Admin, orgId: string, body: string, dedupeKey: string): Promise<void> {
  const { data: people } = await admin
    .from("profile_roles")
    .select("profile_id, role_name, profiles!inner(organization_id)")
    .in("role_name", ["account manager", "admin", "owner"])
    .eq("profiles.organization_id", orgId);
  const ids = [...new Set((people ?? []).map((p) => (p as { profile_id: string }).profile_id))];
  await Promise.all([
    ...ids.map((id) => notifyTeamMember(id, "proposal_responses", body, { dedupeKey: `${dedupeKey}:${id}` }).catch(() => false)),
    textLeadTeam(body).catch(() => 0),
  ]);
}

async function requester(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const list = await headers();
    return { ip: list.get("x-forwarded-for")?.split(",")[0]?.trim() || null, userAgent: list.get("user-agent")?.slice(0, 400) || null };
  } catch {
    return { ip: null, userAgent: null };
  }
}

async function reportToMeta(input: MetaEventInput): Promise<boolean> {
  const endpoint = metaEndpoint(process.env.META_PIXEL_ID, process.env.META_CAPI_TOKEN);
  if (!endpoint) return false;
  try {
    const testCode = process.env.META_TEST_EVENT_CODE;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: [metaEvent(input)], ...(testCode ? { test_event_code: testCode } : {}) }),
      signal: AbortSignal.timeout(6000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function zipOf(address: string): string | null {
  return address.match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/)?.[1] ?? null;
}

async function placeAddress(address: string, lat?: number | null, lng?: number | null): Promise<{ lat: number; lng: number } | null> {
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat != null && lng != null) return { lat: Number(lat), lng: Number(lng) };
  try {
    const lookup = await lookupAddress(address, undefined, { autocomplete: false });
    if (!lookup.ok) return null;
    const first = lookup.suggestions[0];
    return first ? { lat: first.lat, lng: first.lng } : null;
  } catch {
    return null;
  }
}

async function measureYard(placed: { lat: number; lng: number } | null, address: string): Promise<{ lotSqft: number; lawnSqft: number } | null> {
  if (!placed) return null;
  try {
    const lawn = estimateLawn(await fetchLotFromCounty(placed.lat, placed.lng, address));
    return lawn && lawn.lawnSqft > 0 ? { lotSqft: lawn.lotSqft, lawnSqft: lawn.lawnSqft } : null;
  } catch (err) {
    console.error("couldn't measure the yard for the weekly plan:", err);
    return null;
  }
}

export interface WeeklyCheck {
  zone: AreaZone | "unknown";
  lat: number | null;
  lng: number | null;
  /** Null when the county map had nothing: the page asks them to pick a size. */
  lawnSqft: number | null;
  lotSqft: number | null;
  /** The size the yard falls in; null past an acre (a person prices it) or not measured. */
  sizeKey: string | null;
  tooBig: boolean;
}

/** Step one: find the yard and its size. Never a refusal. */
export async function checkWeeklyAddress(input: { address: string; lat?: number | null; lng?: number | null }): Promise<WeeklyCheck> {
  const address = input.address.trim();
  const placed = await placeAddress(address, input.lat, input.lng);
  if (!placed) return { zone: "unknown", lat: null, lng: null, lawnSqft: null, lotSqft: null, sizeKey: null, tooBig: false };
  const yard = await measureYard(placed, address);
  const size = yard ? planSizeFor(yard.lawnSqft) : null;
  return {
    zone: serviceZone(placed.lat, placed.lng),
    lat: placed.lat,
    lng: placed.lng,
    lawnSqft: yard?.lawnSqft ?? null,
    lotSqft: yard?.lotSqft ?? null,
    sizeKey: size?.key ?? null,
    tooBig: Boolean(yard && !size),
  };
}

export async function weeklyCanPay(): Promise<boolean> {
  return isStripeConfigured;
}

/**
 * Take the order and open the card form: one payment for the year, or a
 * monthly subscription.
 */
export async function startWeeklyOrder(input: {
  name: string;
  email: string;
  phone: string;
  address: string;
  sizeKey: string;
  payWay: PayWay;
  requests?: string[];
  note?: string;
  lat?: number | null;
  lng?: number | null;
  fbclid?: string | null;
  fbp?: string | null;
  source?: string | null;
}): Promise<WeeklyResult> {
  try {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    const address = input.address.trim();
    const phone = input.phone.trim();
    if (!name) return { ok: false, message: "We need a name to put the plan under." };
    if (!email.includes("@")) return { ok: false, message: "That email does not look right." };
    if (phone.replace(/\D/g, "").length < 10) return { ok: false, message: "We need a mobile number to set your first visit." };
    if (address.length < 6) return { ok: false, message: "We need the full address to find you." };
    if (!isPayWay(input.payWay)) return { ok: false, message: "Pick how you'd like to pay." };

    const { admin, org } = await organization();
    if (!org) return { ok: false, message: "We are not taking new plans right now." };
    if (!isStripeConfigured) return { ok: false, message: "Card payments are not switched on yet. Call or text 443-819-1521 and we'll book you in." };

    const baseUrl = await outboundBaseUrl();
    if (!baseUrl) return { ok: false, message: "Could not start that payment. Try again." };

    // Sized again on the server. A client can move their size up, or down
    // one step from what the map says (the map is only good to a size), but
    // never more: the team checks the yard at the first visit either way.
    const placed = await placeAddress(address, input.lat, input.lng);
    const yard = await measureYard(placed, address);
    const measured = yard ? planSizeFor(yard.lawnSqft) : null;
    const chosen = planSizeByKey(input.sizeKey);
    if (!chosen) return { ok: false, message: "Pick the size of your yard." };
    const order = ["small", "medium", "large", "xl", "acre"];
    const size =
      measured && order.indexOf(chosen.key) < order.indexOf(measured.key) - 1 ? planSizeByKey(order[order.indexOf(measured.key) - 1])! : chosen;
    const price = planPrice(size);
    const amount = input.payWay === "year" ? price.yearCents : price.monthlyCents;
    const requests = (input.requests ?? []).filter((r) => PLAN_SERVICES.includes(r));

    const { data: row, error } = await admin
      .from("weekly_plan_orders")
      .insert({
        organization_id: org.id,
        name: name.slice(0, 120),
        email: email.slice(0, 200),
        phone: phone.slice(0, 40),
        address: address.slice(0, 300),
        lat: placed?.lat ?? null,
        lng: placed?.lng ?? null,
        lot_sqft: yard?.lotSqft ?? null,
        lawn_sqft: yard?.lawnSqft ?? null,
        estimated_size: measured?.key ?? null,
        size: size.key,
        pay_way: input.payWay,
        amount_cents: amount,
        monthly_cents: price.monthlyCents,
        year_cents: price.yearCents,
        requests: requests.length ? requests.join("; ").slice(0, 600) : null,
        note: [input.note?.trim().slice(0, 400), input.source ? `Source: ${input.source.trim().slice(0, 80)}` : null].filter(Boolean).join("\n") || null,
        status: "unpaid",
      })
      .select("id")
      .single();
    if (error || !row) return { ok: false, message: describe(error) };

    const stripe = stripeClient();
    const product = {
      name: `Every Week Yard Plan, ${size.label.toLowerCase()}`,
      description: `52 visits a year at ${address}. Mowing, trimming, cleanups, mulch, leaves, storm cleanup and salting, every week.`,
    };
    const metadata = { weekly_order_id: row.id, organization_id: org.id };
    const session =
      input.payWay === "year"
        ? await stripe.checkout.sessions.create({
            mode: "payment",
            ...NO_PAY_LATER,
            customer_email: email,
            line_items: [{ price_data: { currency: "usd", unit_amount: price.yearCents, product_data: product }, quantity: 1 }],
            success_url: `${absolute(baseUrl, `/weekly/done/${row.id}`)}?paid=1`,
            cancel_url: absolute(baseUrl, "/weekly"),
            metadata,
          })
        : await stripe.checkout.sessions.create({
            mode: "subscription",
            ...NO_PAY_LATER,
            customer_email: email,
            line_items: [
              {
                price_data: { currency: "usd", unit_amount: price.monthlyCents, recurring: { interval: "month" }, product_data: product },
                quantity: 1,
              },
            ],
            subscription_data: { metadata },
            success_url: `${absolute(baseUrl, `/weekly/done/${row.id}`)}?paid=1`,
            cancel_url: absolute(baseUrl, "/weekly"),
            metadata,
          });
    if (!session.url) return { ok: false, message: "Could not open the card form. Try again." };

    await admin.from("weekly_plan_orders").update({ checkout_session_id: session.id, updated_at: new Date().toISOString() }).eq("id", row.id);

    const how = input.payWay === "year" ? `${dollars(price.yearCents)} for the year` : `${dollars(price.monthlyCents)}/month`;
    await alertTeam(
      admin,
      org.id,
      `Weekly plan: ${name} (${phone}) is paying ${how}, ${size.label.toLowerCase()}, at ${address}. If no "paid" text follows in 10 minutes, call them.`,
      `weekly:start:${row.id}`,
    ).catch(() => {});
    const who = await requester();
    await reportToMeta({
      name: "Lead",
      eventId: `weekly:${row.id}:lead`,
      at: new Date(),
      sourceUrl: absolute(baseUrl, "/weekly"),
      email,
      phone,
      zip: zipOf(address),
      fbc: fbcFromClickId(input.fbclid, new Date()),
      fbp: input.fbp ?? null,
      ip: who.ip,
      userAgent: who.userAgent,
    }).catch(() => false);

    return { ok: true, url: session.url };
  } catch (err) {
    return { ok: false, message: describe(err) };
  }
}

/**
 * The money landed: make the client, the property and the sold job, and
 * text the team to set the first visit. Called from the webhook and from the
 * page they come back to; the status claim makes the second call a no-op.
 */
export async function settleWeeklyOrder(orderId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("weekly_plan_orders")
    .select("id, organization_id, name, email, phone, address, lat, lng, size, pay_way, amount_cents, requests, status, checkout_session_id")
    .eq("id", orderId)
    .maybeSingle();
  if (!order || order.status !== "unpaid" || !order.checkout_session_id || !isStripeConfigured) return;

  try {
    const stripe = stripeClient();
    const session = await stripe.checkout.sessions.retrieve(order.checkout_session_id);
    if (session.payment_status !== "paid") return;

    const subscription = typeof session.subscription === "string" ? session.subscription : (session.subscription?.id ?? null);
    const { data: claimed } = await admin
      .from("weekly_plan_orders")
      .update({ status: "paid", paid_at: new Date().toISOString(), stripe_subscription_id: subscription, updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .eq("status", "unpaid")
      .select("id")
      .maybeSingle();
    if (!claimed) return;

    const placed = await placeClient(admin, order);
    const size = planSizeByKey(order.size);
    let jobId: string | null = null;
    if (placed.propertyId) {
      const { data: job } = await admin
        .from("jobs")
        .insert({
          property_id: placed.propertyId,
          name: `Every Week Yard Plan (${order.pay_way === "year" ? "paid for the year" : "monthly"})`,
          status: "approved",
          client_notes:
            `52 visits a year, ${size?.label.toLowerCase() ?? order.size}. ` +
            (order.requests ? `Asked for: ${order.requests}. ` : "") +
            "Booked and paid through the weekly plan page. Call to set the first visit and their weekly day.",
        })
        .select("id")
        .maybeSingle();
      jobId = (job?.id as string | undefined) ?? null;
    }

    await admin
      .from("weekly_plan_orders")
      .update({ customer_id: placed.customerId, property_id: placed.propertyId, job_id: jobId, updated_at: new Date().toISOString() })
      .eq("id", order.id);
    await ensureClientAccount({ customerId: placed.customerId, email: order.email }).catch(() => null);

    const how = order.pay_way === "year" ? `${dollars(order.amount_cents)} for the year` : `${dollars(order.amount_cents)}/month`;
    await alertTeam(
      admin,
      order.organization_id,
      `Weekly plan PAID: ${order.name} (${order.phone}), ${how}, ${size?.label.toLowerCase() ?? order.size}, ${order.address}. Call them to set the first visit.`,
      `weekly:paid:${order.id}`,
    ).catch(() => {});
    const base = (await outboundBaseUrl()) || "";
    await reportToMeta({
      name: "Purchase",
      eventId: `weekly:${order.id}:purchase`,
      at: new Date(),
      sourceUrl: absolute(base, "/weekly"),
      email: order.email,
      phone: order.phone,
      zip: zipOf(order.address),
      valueCents: session.amount_total ?? order.amount_cents,
    }).catch(() => false);
  } catch (err) {
    console.error("couldn't settle a weekly plan order:", err);
  }
}

async function placeClient(
  admin: Admin,
  order: { organization_id: string; name: string; email: string; phone: string; address: string; lat: number | null; lng: number | null },
): Promise<{ customerId: string; propertyId: string | null }> {
  const { data: existing } = await admin.from("customers").select("id, name, email, phone").eq("organization_id", order.organization_id);
  const duplicate = findDuplicateCustomer(existing ?? [], { name: order.name, email: order.email, phone: order.phone });

  let customerId: string;
  if (duplicate) {
    customerId = duplicate.id;
    const patch = mergeableFields(
      { name: duplicate.name ?? null, email: duplicate.email ?? null, phone: duplicate.phone ?? null },
      { name: order.name, email: order.email, phone: order.phone },
    );
    if (Object.keys(patch).length > 0) await admin.from("customers").update(patch).eq("id", customerId);
  } else {
    const { data: created, error } = await admin
      .from("customers")
      .insert({ organization_id: order.organization_id, name: order.name, email: order.email, phone: order.phone, source: "Weekly plan page" })
      .select("id")
      .single();
    if (error || !created) throw error ?? new Error("no customer");
    customerId = created.id;
  }

  const { data: properties } = await admin.from("properties").select("id, address").eq("customer_id", customerId);
  const same = findDuplicateProperty(properties ?? [], order.address);
  if (same) return { customerId, propertyId: same.id };
  if (order.lat == null || order.lng == null) return { customerId, propertyId: null };
  const { data: property } = await admin
    .from("properties")
    .insert({ customer_id: customerId, address: order.address, lat: order.lat, lng: order.lng })
    .select("id")
    .single();
  return { customerId, propertyId: (property?.id as string | undefined) ?? null };
}

/** What the client sees after paying. */
export async function weeklyOrderSummary(orderId: string): Promise<{
  name: string;
  address: string;
  size: string;
  payWay: PayWay;
  amount: string;
  paid: boolean;
} | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("weekly_plan_orders")
      .select("name, address, size, pay_way, amount_cents, status")
      .eq("id", orderId)
      .maybeSingle();
    if (!data) return null;
    return {
      name: data.name,
      address: data.address,
      size: planSizeByKey(data.size)?.label ?? data.size,
      payWay: data.pay_way,
      amount: dollars(data.amount_cents),
      paid: data.status === "paid",
    };
  } catch {
    return null;
  }
}
