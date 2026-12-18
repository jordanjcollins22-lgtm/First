"use server";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { findDuplicateCustomer, findDuplicateProperty, mergeableFields } from "@/lib/dedupe";
import { lookupAddress } from "@/lib/mapbox-geocoding";
import { firstNameOf, streetOfAddress, townOf } from "@/lib/ad-leads";
import { upsertLeadContact } from "@/lib/ghl/client";
import { JS_ORG_ID, alertTeam, appBase } from "@/lib/data/ad-lead-autopilot";
import { recordStripePayment } from "@/lib/actions/payment-plan-actions";
import { log } from "@/lib/log";
import {
  TOWNHOME_PACKAGES,
  dollars,
  installDayLabel,
  isInstallDay,
  isTownhomePackage,
  townhomeOrderLabel,
  townhomeTotalCents,
  type TownhomePackage,
} from "@/lib/townhome-lights";
import { NO_PAY_LATER } from "@/lib/pay-later";

/**
 * The townhome lights special: pick a package, type your details, pay.
 *
 * Each order is one ad_leads row (source 'townhome'), written before the
 * client goes to Stripe so somebody who closes the card form is still a lead
 * the team can call. It stays 'new' until the money lands, then turns 'paid'
 * and only then becomes a client, a property and an approved job. No new
 * table, so nothing to paste into the database.
 */

type Db = SupabaseClient;

export type TownhomeResult = { ok: true; url: string } | { ok: false; message: string };

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

const SORRY = "Something went wrong on our end. Please try again.";

interface Answers {
  package: TownhomePackage;
  takedown: boolean;
  install_day: string;
  note: string | null;
  checkout_session_id?: string;
}

export async function startTownhomeLightsOrder(raw: {
  package: string;
  takedown: boolean;
  installDay: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  note?: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<TownhomeResult> {
  if (clean(raw.website, 200)) return { ok: false, message: SORRY };
  const name = clean(raw.name, 120);
  const email = clean(raw.email, 200).toLowerCase();
  const address = clean(raw.address, 300);
  const note = clean(raw.note, 500) || null;
  const digits = clean(raw.phone, 40).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

  if (!isTownhomePackage(raw.package)) return { ok: false, message: "Pick a package." };
  if (name.length < 2) return { ok: false, message: "Enter your name." };
  if (digits.length !== 10) return { ok: false, message: "Enter a 10-digit cell number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, message: "Enter your email." };
  if (address.length < 8) return { ok: false, message: "Enter your street address and town." };

  const pkg = raw.package;
  const takedown = Boolean(raw.takedown);
  const installDay = isInstallDay(raw.installDay) ? raw.installDay : "any";
  const totalCents = townhomeTotalCents(pkg, takedown);
  const isTest = Boolean(raw.test);

  if (!isTest && !isStripeConfigured) {
    return { ok: false, message: "Card payments are not switched on yet. Give us a call and we will book you in." };
  }

  try {
    const db = createAdminClient() as unknown as Db;
    const answers: Answers = { package: pkg, takedown, install_day: installDay, note };
    const { data, error } = await db
      .from("ad_leads")
      .insert({
        organization_id: JS_ORG_ID,
        source: "townhome",
        external_id: `townhome:${randomUUID()}`,
        form_name: "Townhome lights special (book and pay)",
        campaign_name: "townhome-lights-special",
        submitted_at: new Date().toISOString(),
        answers,
        name,
        first_name: firstNameOf(name),
        phone: `+1${digits}`,
        email,
        address,
        kind: "lights",
        wants: pkg === "roofline_plus" ? ["roofline", "bushes"] : ["roofline"],
        price_cents: totalCents,
        price_basis: "townhome special flat price",
        is_test: isTest,
      })
      .select("id")
      .single();
    if (error || !data) {
      log.error("townhome-lights.save_failed", error);
      return { ok: false, message: SORRY };
    }
    const id = (data as { id: string }).id;

    const baseUrl = await outboundBaseUrl();
    if (!baseUrl) return { ok: false, message: SORRY };

    // A test run never touches a card: it goes straight to the thank-you page.
    if (isTest) return { ok: true, url: `${absolute(baseUrl, `/lights/townhome/done/${id}`)}?test=1` };

    const stripe = stripeClient();
    const lineItems = [
      {
        price_data: {
          currency: "usd",
          unit_amount: TOWNHOME_PACKAGES[pkg].cents,
          product_data: {
            name: `Christmas lights: ${TOWNHOME_PACKAGES[pkg].label}`,
            description: `${TOWNHOME_PACKAGES[pkg].detail} At ${address}.`,
          },
        },
        quantity: 1,
      },
      ...(takedown
        ? [
            {
              price_data: {
                currency: "usd",
                unit_amount: townhomeTotalCents(pkg, true) - TOWNHOME_PACKAGES[pkg].cents,
                product_data: { name: "Takedown after the holidays" },
              },
              quantity: 1,
            },
          ]
        : []),
    ];
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      ...NO_PAY_LATER,
      customer_email: email,
      customer_creation: "always",
      line_items: lineItems,
      success_url: `${absolute(baseUrl, `/lights/townhome/done/${id}`)}?paid=1`,
      cancel_url: absolute(baseUrl, "/lights/townhome"),
      metadata: { townhome_lead_id: id, organization_id: JS_ORG_ID },
      payment_intent_data: { description: `Townhome lights: ${townhomeOrderLabel(pkg, takedown)}, ${address}` },
    });
    if (!session.url) return { ok: false, message: "Could not open the card form. Try again." };

    await db
      .from("ad_leads")
      .update({ answers: { ...answers, checkout_session_id: session.id }, updated_at: new Date().toISOString() })
      .eq("id", id);

    return { ok: true, url: session.url };
  } catch (err) {
    log.error("townhome-lights.start_failed", err);
    return { ok: false, message: SORRY };
  }
}

interface LeadRow {
  id: string;
  organization_id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  status: string;
  answers: Answers;
  price_cents: number;
  is_test: boolean;
}

/**
 * The money landed: make them a client with an approved job and tell the team.
 *
 * Runs from the webhook and from the thank-you page, whichever is first. The
 * status flip from 'new' to 'paid' is the claim, so the second one stops.
 */
export async function settleTownhomeLightsOrder(leadId: string): Promise<void> {
  if (!isStripeConfigured) return;
  const db = createAdminClient() as unknown as Db;
  const { data } = await db
    .from("ad_leads")
    .select("id, organization_id, name, phone, email, address, status, answers, price_cents, is_test")
    .eq("id", leadId)
    .eq("source", "townhome")
    .maybeSingle();
  const lead = data as LeadRow | null;
  if (!lead || lead.status !== "new" || lead.is_test || !lead.answers?.checkout_session_id) return;

  try {
    const stripe = stripeClient();
    const session = await stripe.checkout.sessions.retrieve(lead.answers.checkout_session_id);
    if (session.payment_status !== "paid") return;

    const { data: claimed } = await db
      .from("ad_leads")
      .update({ status: "paid", updated_at: new Date().toISOString() })
      .eq("id", lead.id)
      .eq("status", "new")
      .select("id")
      .maybeSingle();
    if (!claimed) return;

    const stripeCustomerId =
      typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
    const placed = await placeClient(db, lead, stripeCustomerId);
    const jobId = placed.propertyId ? await openJob(db, lead, placed.propertyId) : null;

    await recordStripePayment({
      organizationId: lead.organization_id,
      customerId: placed.customerId,
      jobId,
      planId: null,
      instalmentId: null,
      amountCents: session.amount_total ?? lead.price_cents,
      workCents: lead.price_cents,
      paymentIntentId:
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? session.id,
      invoiceId: null,
    });

    let contactId: string | null = null;
    try {
      const [firstName, ...rest] = lead.name.split(" ");
      contactId = await upsertLeadContact({
        firstName: firstName || null,
        lastName: rest.join(" ") || null,
        email: lead.email,
        phone: lead.phone,
        address1: streetOfAddress(lead.address),
        city: townOf(lead.address),
        postalCode: lead.address.match(/\b2\d{4}\b/)?.[0] ?? null,
        source: "Townhome lights special",
        tags: ["christmas-lights", "townhome-special", "paid"],
      });
    } catch (e) {
      log.warn("townhome-lights.contact_failed", { error: e instanceof Error ? e.message : String(e) });
    }

    await db
      .from("ad_leads")
      .update({
        customer_id: placed.customerId,
        job_id: jobId,
        ghl_contact_id: contactId,
        paid_notified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id);

    const a = lead.answers;
    await alertTeam(
      [
        `PAID ${dollars(lead.price_cents)}: townhome lights special.`,
        `${lead.name}, ${lead.address}, ${lead.phone}, ${lead.email}`,
        `${townhomeOrderLabel(a.package, a.takedown)}. Wants: ${installDayLabel(a.install_day)}.`,
        ...(a.note ? [`Note: ${a.note}`] : []),
        jobId ? `${appBase()}/jobs/${jobId}` : "Address couldn't be placed on the map; make the job by hand.",
      ].join("\n"),
    );
  } catch (err) {
    log.error("townhome-lights.settle_failed", err);
  }
}

async function placeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const lookup = await lookupAddress(address, undefined, { autocomplete: false });
    if (!lookup.ok) return null;
    const first = lookup.suggestions[0];
    return first ? { lat: first.lat, lng: first.lng } : null;
  } catch {
    return null;
  }
}

/** The client and their property, matched to whoever we already know. */
async function placeClient(
  db: Db,
  lead: LeadRow,
  stripeCustomerId: string | null,
): Promise<{ customerId: string; propertyId: string | null }> {
  const { data: existing } = await db
    .from("customers")
    .select("id, name, email, phone")
    .eq("organization_id", lead.organization_id);

  const duplicate = findDuplicateCustomer(existing ?? [], {
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
  });

  let customerId: string;
  if (duplicate) {
    customerId = duplicate.id;
    const patch = mergeableFields(
      { name: duplicate.name ?? null, email: duplicate.email ?? null, phone: duplicate.phone ?? null },
      { name: lead.name, email: lead.email, phone: lead.phone },
    );
    if (Object.keys(patch).length > 0) await db.from("customers").update(patch).eq("id", customerId);
  } else {
    const { data: created, error } = await db
      .from("customers")
      .insert({
        organization_id: lead.organization_id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        source: "Townhome lights special",
        ...(stripeCustomerId ? { stripe_customer_id: stripeCustomerId } : {}),
      })
      .select("id")
      .single();
    if (error || !created) throw error ?? new Error("no customer");
    customerId = (created as { id: string }).id;
  }

  const { data: properties } = await db.from("properties").select("id, address").eq("customer_id", customerId);
  const same = findDuplicateProperty(properties ?? [], lead.address);
  if (same) return { customerId, propertyId: same.id };

  const placed = await placeAddress(lead.address);
  if (!placed) return { customerId, propertyId: null };
  const { data: property, error } = await db
    .from("properties")
    .insert({ customer_id: customerId, address: lead.address, lat: placed.lat, lng: placed.lng })
    .select("id")
    .single();
  if (error || !property) {
    log.error("townhome-lights.property_failed", error);
    return { customerId, propertyId: null };
  }
  return { customerId, propertyId: (property as { id: string }).id };
}

/** Sold and paid, so approved: it goes straight into the scheduler's queue. */
async function openJob(db: Db, lead: LeadRow, propertyId: string): Promise<string | null> {
  const a = lead.answers;
  const { data: job, error } = await db
    .from("jobs")
    .insert({
      property_id: propertyId,
      name: `Christmas lights (townhome): ${townhomeOrderLabel(a.package, a.takedown)}`,
      status: "approved",
      client_notes: [
        `Paid ${dollars(lead.price_cents)} on the townhome lights page.`,
        TOWNHOME_PACKAGES[a.package].detail,
        a.takedown ? "Takedown after the holidays is included." : "Install only (no takedown).",
        `Asked for: ${installDayLabel(a.install_day)}.`,
        ...(a.note ? [`Their note: ${a.note}`] : []),
      ].join(" "),
    })
    .select("id")
    .maybeSingle();
  if (error) {
    log.error("townhome-lights.job_failed", error);
    return null;
  }
  return (job as { id: string } | null)?.id ?? null;
}

/** What the thank-you page shows. Settles first, in case the webhook is behind. */
export async function townhomeOrderSummary(leadId: string): Promise<{
  firstName: string;
  address: string;
  order: string;
  total: string;
  day: string;
  paid: boolean;
  test: boolean;
} | null> {
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return null;
  await settleTownhomeLightsOrder(leadId).catch(() => {});
  try {
    const db = createAdminClient() as unknown as Db;
    const { data } = await db
      .from("ad_leads")
      .select("name, address, status, answers, price_cents, is_test")
      .eq("id", leadId)
      .eq("source", "townhome")
      .maybeSingle();
    if (!data) return null;
    const row = data as Pick<LeadRow, "name" | "address" | "status" | "answers" | "price_cents" | "is_test">;
    return {
      firstName: firstNameOf(row.name) ?? "",
      address: row.address,
      order: townhomeOrderLabel(row.answers.package, row.answers.takedown),
      total: dollars(row.price_cents),
      day: installDayLabel(row.answers.install_day),
      paid: row.status === "paid",
      test: row.is_test,
    };
  } catch {
    return null;
  }
}
