"use server";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { log } from "@/lib/log";
import { firstNameOf, streetOfAddress, townOf } from "@/lib/ad-leads";
import { upsertLeadContact } from "@/lib/ghl/client";
import { JS_ORG_ID, alertTeam, note } from "@/lib/data/ad-lead-autopilot";
import {
  HOLD_MINUTES,
  SWAPS_PER_NIGHT,
  bookableNights,
  dollars,
  nightLabel,
  treeOption,
} from "@/lib/overnight-tree";

/**
 * Booking the overnight Christmas tree: one page, paid up front.
 *
 * Saved in ad_leads (kind 'overnight-tree', source 'overnight-tree') so it
 * shows with every other lead and needs no new table. The row is written as
 * 'new' before the card form opens, which holds the spot for HOLD_MINUTES;
 * it becomes 'paid' only once Stripe says the money landed. Nothing is texted
 * to the client by itself: Jordan and Jace are texted to plan the drop-off.
 */

type Db = SupabaseClient;
const KIND = "overnight-tree";

export type OvernightTreeResult = { ok: true; url: string } | { ok: false; error: string };

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function db(): Db {
  return createAdminClient() as unknown as Db;
}

/** Spots taken per night: paid bookings, plus unpaid ones still on the card form. */
async function takenByNight(admin: Db): Promise<Record<string, number>> {
  const holdSince = new Date(Date.now() - HOLD_MINUTES * 60_000).toISOString();
  const { data } = await admin
    .from("ad_leads")
    .select("answers, status, created_at")
    .eq("organization_id", JS_ORG_ID)
    .eq("kind", KIND)
    .eq("is_test", false)
    .in("status", ["new", "paid"]);
  const taken: Record<string, number> = {};
  for (const row of (data ?? []) as { answers: { night?: string } | null; status: string; created_at: string }[]) {
    const night = row.answers?.night;
    if (!night) continue;
    if (row.status === "new" && row.created_at < holdSince) continue;
    taken[night] = (taken[night] ?? 0) + 1;
  }
  return taken;
}

/** The nights still open, with how many swaps are left on each. */
export async function overnightNights(): Promise<{ night: string; label: string; left: number }[]> {
  const nights = bookableNights();
  let taken: Record<string, number> = {};
  try {
    taken = await takenByNight(db());
  } catch (error) {
    log.warn("overnight-tree.nights_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  return nights.map((night) => ({ night, label: nightLabel(night), left: Math.max(0, SWAPS_PER_NIGHT - (taken[night] ?? 0)) }));
}

/** Save the booking and open the card form. Results, never throws. */
export async function startOvernightTree(raw: {
  name: string;
  phone: string;
  email: string;
  address: string;
  tree: string;
  night: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<OvernightTreeResult> {
  if (clean(raw.website, 200)) return { ok: false, error: "Something went wrong. Please try again." };
  const name = clean(raw.name, 120);
  const email = clean(raw.email, 200).toLowerCase();
  const address = clean(raw.address, 300);
  const digits = clean(raw.phone, 40).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const tree = treeOption(clean(raw.tree, 20));
  const night = clean(raw.night, 10);
  if (name.length < 2) return { ok: false, error: "Enter your name." };
  if (digits.length !== 10) return { ok: false, error: "Enter a 10-digit phone number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Enter your email." };
  if (address.length < 8) return { ok: false, error: "Enter your street address and town." };
  if (!tree) return { ok: false, error: "Pick your tree." };
  if (!bookableNights().includes(night)) return { ok: false, error: "Pick a swap night." };

  try {
    const admin = db();
    const test = Boolean(raw.test);
    if (!test) {
      const taken = await takenByNight(admin);
      if ((taken[night] ?? 0) >= SWAPS_PER_NIGHT) {
        return { ok: false, error: `${nightLabel(night)} just filled up. Please pick another night.` };
      }
      if (!isStripeConfigured) return { ok: false, error: "Card payments aren't switched on yet. Please call or text us to book." };
    }

    const { data, error } = await admin
      .from("ad_leads")
      .insert({
        organization_id: JS_ORG_ID,
        source: KIND,
        external_id: `${KIND}:${randomUUID()}`,
        form_name: "Overnight Christmas tree booking",
        campaign_name: KIND,
        submitted_at: new Date().toISOString(),
        answers: { night, tree: tree.id, tree_label: tree.label },
        name,
        first_name: firstNameOf(name),
        phone: `+1${digits}`,
        email,
        address,
        kind: KIND,
        wants: [tree.id],
        price_cents: tree.cents,
        price_basis: `${tree.label}, overnight swap ${nightLabel(night)}`,
        is_test: test,
      })
      .select("id")
      .single();
    if (error || !data) {
      log.error("overnight-tree.save_failed", error);
      return { ok: false, error: "Something went wrong on our end. Please try again." };
    }
    const id = (data as { id: string }).id;

    const baseUrl = await outboundBaseUrl();
    if (!baseUrl) return { ok: false, error: "Could not start that payment. Please try again." };
    if (test) return { ok: true, url: `${absolute(baseUrl, `/overnight-tree/done/${id}`)}?test=1` };

    const session = await stripeClient().checkout.sessions.create({
      mode: "payment",
      customer_email: email,
      customer_creation: "always",
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: tree.cents,
            product_data: {
              name: `Overnight Christmas tree: ${tree.label}`,
              description: `Swap night ${nightLabel(night)} at ${address}. Tiny tree and door board, the overnight swap, stand, mat, setup inside next day, tree texts, and takeaway after Christmas. All included.`,
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${absolute(baseUrl, `/overnight-tree/done/${id}`)}?paid=1`,
      cancel_url: absolute(baseUrl, "/overnight-tree"),
      metadata: { overnight_tree_id: id, organization_id: JS_ORG_ID },
    });
    if (!session.url) return { ok: false, error: "Could not open the card form. Please try again." };
    await note(admin, id, { answers: { night, tree: tree.id, tree_label: tree.label, checkout_session_id: session.id } }, "Card form opened");
    return { ok: true, url: session.url };
  } catch (error) {
    log.error("overnight-tree.threw", error);
    return { ok: false, error: "Something went wrong on our end. Please try again." };
  }
}

/**
 * The money landed: mark it paid, put them on HighLevel and text the team.
 * Called from the Stripe webhook and from the page they come back to;
 * whichever is first claims the row, the second stops.
 */
export async function settleOvernightTree(id: string): Promise<void> {
  const admin = db();
  const { data } = await admin
    .from("ad_leads")
    .select("id, status, name, phone, email, address, answers, price_cents")
    .eq("id", id)
    .eq("kind", KIND)
    .maybeSingle();
  const row = data as {
    id: string;
    status: string;
    name: string;
    phone: string;
    email: string;
    address: string;
    answers: { night?: string; tree_label?: string; checkout_session_id?: string } | null;
    price_cents: number | null;
  } | null;
  if (!row || row.status !== "new" || !row.answers?.checkout_session_id || !isStripeConfigured) return;

  try {
    const session = await stripeClient().checkout.sessions.retrieve(row.answers.checkout_session_id);
    if (session.payment_status !== "paid") return;

    const { data: claimed } = await admin
      .from("ad_leads")
      .update({ status: "paid", paid_notified_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "new")
      .select("id")
      .maybeSingle();
    if (!claimed) return;

    const night = row.answers.night ? nightLabel(row.answers.night) : "?";
    try {
      const [firstName, ...rest] = row.name.split(" ");
      const contactId = await upsertLeadContact({
        firstName: firstName || null,
        lastName: rest.join(" ") || null,
        email: row.email,
        phone: row.phone,
        address1: streetOfAddress(row.address),
        city: townOf(row.address),
        postalCode: row.address.match(/\b2\d{4}\b/)?.[0] ?? null,
        source: "Overnight Christmas tree page",
        tags: ["overnight-tree", "christmas-tree", "paid"],
      });
      await note(admin, row.id, { ghl_contact_id: contactId }, "Paid; HighLevel contact made");
    } catch (error) {
      log.warn("overnight-tree.contact_failed", { error: error instanceof Error ? error.message : String(error) });
    }
    await alertTeam(
      `PAID OVERNIGHT TREE: ${row.name}, ${row.address}, ${row.phone}. ${row.answers.tree_label ?? "Tree"}, swap night ${night}, ${dollars(row.price_cents ?? 0)}. Drop off the tiny tree and door board the day before. Check it's in Harford.`
    );
  } catch (error) {
    log.error("overnight-tree.settle_failed", error);
  }
}

/** What they see after paying. */
export async function overnightTreeSummary(id: string): Promise<{
  name: string;
  tree: string;
  night: string;
  total: string;
  paid: boolean;
  test: boolean;
} | null> {
  try {
    const { data } = await db()
      .from("ad_leads")
      .select("name, answers, price_cents, status, is_test")
      .eq("id", id)
      .eq("kind", KIND)
      .maybeSingle();
    const row = data as { name: string; answers: { night?: string; tree_label?: string } | null; price_cents: number | null; status: string; is_test: boolean } | null;
    if (!row) return null;
    return {
      name: row.name,
      tree: row.answers?.tree_label ?? "",
      night: row.answers?.night ? nightLabel(row.answers.night) : "",
      total: dollars(row.price_cents ?? 0),
      paid: row.status === "paid",
      test: row.is_test,
    };
  } catch {
    return null;
  }
}
