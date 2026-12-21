"use server";

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { sendOutbound } from "@/lib/email/outbound";
import {
  DEMO_PARTNER_ID,
  demoCreate,
  demoDelete,
  demoSaveSettings,
  demoUpdate,
  isDemoSlug,
} from "@/lib/data/detail-demo";
import {
  currentPartner,
  keyForLogin,
  passwordMatches,
  partnerQuote,
  detailQuoteBySlug,
  partnerIdForSlug,
  takenSlots,
  PARTNER_COOKIE,
} from "@/lib/data/detail-quotes-data";
import { cookies } from "next/headers";
import { DEMO_KEY } from "@/lib/data/detail-demo";
import {
  addOnPnl,
  completionTime,
  isSlot,
  mergeBooking,
  mergeSettings,
  openDays,
  slotLabel,
  pricePicks,
  quotePrice,
  settingsProblems,
  VEHICLE_TYPES,
  type DetailAddOn,
  type DetailProduct,
  type DetailDiscount,
  applyDiscount,
  referralDiscount,
  shortMoney,
  type ProductUse,
  withCosts,
  type DetailExpense,
  type DetailPick,
  type DetailQuote,
  type DetailSettings,
  type DetailVehicle,
} from "@/lib/detail-quotes";
import { NO_PAY_LATER } from "@/lib/pay-later";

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
export async function createDetailQuote(): Promise<
  { ok: true; id: string } | Failed
> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    if (partner.id === DEMO_PARTNER_ID)
      return { ok: true, id: await demoCreate() };
    const s = partner.settings;
    const { data, error } = await createAdminClient()
      .from("detail_quotes")
      .insert({
        partner_id: partner.id,
        slug: randomBytes(6).toString("hex"),
        status: "draft",
        service_title: s.serviceTitle,
        service_subtitle: s.serviceSubtitle,
        service_blurb: s.serviceBlurb,
        exterior: s.exterior,
        interior: s.interior,
        add_ons: s.addOns,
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

/** Everything the partner types on a quote. Price and add-ons come from Settings. */
export interface DetailQuoteInput {
  clientName: string;
  address: string;
  serviceDate: string;
  request: string;
  vehicles: DetailVehicle[];
  expenses: DetailExpense[];
  notes: string[];
  /** Key of the one discount from Settings, or empty for none. */
  discountKey?: string;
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
    expenses: arr<DetailExpense>(input.expenses)
      .slice(0, 30)
      .map((e) => ({
        label: text(e.label, 80) || "Expense",
        cents: cents(e.cents),
        ...(e.auto ? { auto: true } : {}),
      })),
    notes: arr<string>(input.notes)
      .map((n) => text(n, 300))
      .filter(Boolean)
      .slice(0, 10),
    discountKey: text(input.discountKey ?? "", 40),
  };
}

/** Why a quote can't be approved yet. Price always keeps 50% (raised if needed). */
function quoteBlockers(q: DetailQuoteInput): string[] {
  const out: string[] = [];
  if (!q.clientName) out.push("Add who the detail is for.");
  if (!q.address) out.push("Add the address of the detail.");
  if (q.vehicles.length === 0) out.push("Add at least one vehicle.");
  return out;
}

/**
 * Save the partner's quote. Price, add-ons, service text and time all come
 * from the partner's Settings, with the price raised just enough to keep 50%
 * if this job's expenses call for it. With approve, the client link turns on.
 */
export async function saveDetailQuote(
  id: string,
  input: DetailQuoteInput,
  approve: boolean,
): Promise<{ ok: true; slug: string; status: string } | Failed> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    const current = await partnerQuote(partner, id);
    if (!current) return { ok: false, message: "That quote wasn't found." };
    if (current.status === "paid")
      return {
        ok: false,
        message: "This quote is already paid, so it can't change.",
      };

    const q = clean(input);
    if (approve) {
      const why = quoteBlockers(q);
      if (why.length) return { ok: false, message: why[0] };
    }
    const s = partner.settings;
    const price = quotePrice(s, q.vehicles, q.expenses, partner.feeBps);
    // A referred friend's discount is always on offer, on top of Settings'.
    const discounts = current.referredByName
      ? [referralDiscount(s.referral, current.referredByName), ...s.discounts]
      : s.discounts;
    const d = applyDiscount(
      price.baseCents,
      discounts.find((x) => x.key === q.discountKey),
      q.expenses,
      partner.feeBps,
    );
    if (approve && d.tooBig)
      return {
        ok: false,
        message: `That discount takes this job under 50%. The most it can take off is ${shortMoney(d.maxOffCents)}.`,
      };
    const addOns = s.addOns.filter(
      (a) => a.label.trim() && a.cents > 0 && addOnPnl(a, partner.feeBps).ok,
    );
    const status = approve || current.status === "sent" ? "sent" : "draft";

    const fields = {
      clientName: q.clientName,
      address: q.address,
      serviceDate: q.serviceDate,
      request: q.request,
      vehicles: q.vehicles,
      expenses: q.expenses,
      notes: q.notes,
      baseCents: d.baseCents,
      discount: d.discount,
      addOns,
      serviceTitle: s.serviceTitle,
      serviceSubtitle: s.serviceSubtitle,
      serviceBlurb: s.serviceBlurb,
      completionTime: completionTime(s, q.vehicles),
      status: status as "draft" | "sent",
    };

    if (partner.id === DEMO_PARTNER_ID) {
      await demoUpdate(id, fields);
      return { ok: true, slug: current.slug, status };
    }

    const { error } = await createAdminClient()
      .from("detail_quotes")
      .update({
        client_name: fields.clientName || null,
        address: fields.address || null,
        service_date: fields.serviceDate || null,
        request: fields.request || null,
        vehicles: fields.vehicles,
        expenses: fields.expenses,
        notes: fields.notes,
        base_cents: fields.baseCents,
        discount: fields.discount,
        add_ons: fields.addOns,
        service_title: fields.serviceTitle,
        service_subtitle: fields.serviceSubtitle,
        service_blurb: fields.serviceBlurb || null,
        exterior: s.exterior,
        interior: s.interior,
        completion_time: fields.completionTime || null,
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

/** The partner's Settings. Add-ons that don't keep 50% can't be saved. */
export async function saveDetailSettings(
  input: DetailSettings,
): Promise<{ ok: true } | Failed> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    const raw = mergeSettings(input);
    const vehicles = { ...raw.vehicles };
    for (const t of VEHICLE_TYPES)
      vehicles[t] = {
        priceCents: cents(raw.vehicles[t].priceCents),
        hours: Math.min(24, Math.max(0, Number(raw.vehicles[t].hours) || 0)),
      };
    const products = arr<DetailProduct>(raw.products)
      .slice(0, 40)
      .map((p, i) => ({
        id: text(p.id, 40).replace(/[^a-z0-9-]/gi, "") || `p-${i + 1}`,
        name: text(p.name, 80),
        url: /^https?:\/\//i.test(String(p.url ?? "")) ? text(p.url, 500) : "",
        priceCents: cents(p.priceCents),
        size: Math.min(100000, Math.max(0, Number(p.size) || 0)),
        unit: text(p.unit, 20),
        perDetail: Math.min(100000, Math.max(0, Number(p.perDetail) || 0)),
      }))
      .filter((p) => p.name);
    const s: DetailSettings = withCosts({
      serviceTitle: text(raw.serviceTitle, 80) || "Complete Detail",
      serviceSubtitle: text(raw.serviceSubtitle, 80),
      serviceBlurb: text(raw.serviceBlurb, 400),
      exterior: arr<string>(raw.exterior)
        .map((x) => text(x, 80))
        .filter(Boolean)
        .slice(0, 15),
      interior: arr<string>(raw.interior)
        .map((x) => text(x, 80))
        .filter(Boolean)
        .slice(0, 15),
      vehicles,
      laborRateCents: cents(raw.laborRateCents),
      suppliesPerVehicleCents: 0,
      products,
      materialMarkupPct: Math.min(
        500,
        Math.max(0, Number(raw.materialMarkupPct) || 0),
      ),
      travelCents: cents(raw.travelCents),
      addOns: arr<DetailAddOn>(raw.addOns)
        .slice(0, 20)
        .map((a, i) => ({
          key: text(a.key, 40).replace(/[^a-z0-9-]/gi, "") || `addon-${i + 1}`,
          label: text(a.label, 80),
          cents: cents(a.cents),
          costCents: 0,
          minutes: Math.min(600, Math.max(0, Number(a.minutes) || 0)),
          uses: arr<ProductUse>(a.uses)
            .filter((u) => products.some((p) => p.id === u.productId))
            .map((u) => ({
              productId: u.productId,
              amount: Math.min(100000, Math.max(0, Number(u.amount) || 0)),
            }))
            .filter((u) => u.amount > 0)
            .slice(0, 10),
        }))
        .filter((a) => a.label && a.cents > 0),
      discounts: arr<DetailDiscount>(raw.discounts)
        .slice(0, 20)
        .map((x, i) => ({
          key: text(x.key, 40).replace(/[^a-z0-9-]/gi, "") || `disc-${i + 1}`,
          label: text(x.label, 60),
          kind:
            x.kind === "dollars" ? ("dollars" as const) : ("percent" as const),
          amount:
            x.kind === "dollars"
              ? cents(x.amount)
              : Math.min(100, Math.max(0, Number(x.amount) || 0)),
        }))
        .filter((x) => x.label && x.amount > 0),
      cancellation: raw.cancellation,
      booking: mergeBooking(raw.booking),
      monthly: raw.monthly,
      referral: raw.referral,
      affiliates: raw.affiliates,
      affiliatePct: raw.affiliatePct,
    });
    const problems = settingsProblems(s, partner.feeBps);
    if (problems.length) return { ok: false, message: problems[0] };

    if (partner.id === DEMO_PARTNER_ID) {
      await demoSaveSettings(s);
      return { ok: true };
    }
    const { error } = await createAdminClient()
      .from("detail_partners")
      .update({ settings: s })
      .eq("id", partner.id);
    if (error) return fail(error);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteDetailQuote(
  id: string,
): Promise<{ ok: true } | Failed> {
  try {
    const partner = await currentPartner();
    if (!partner) return { ok: false, message: "Please log in again." };
    const current = await partnerQuote(partner, id);
    if (!current) return { ok: false, message: "That quote wasn't found." };
    if (current.status === "paid")
      return { ok: false, message: "A paid quote can't be deleted." };
    if (partner.id === DEMO_PARTNER_ID) {
      await demoDelete(id);
      return { ok: true };
    }
    const { error } = await createAdminClient()
      .from("detail_quotes")
      .delete()
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) throw error;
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
      ...NO_PAY_LATER,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: quote.baseCents,
            product_data: {
              name: `Apex Shine: ${quote.serviceTitle}${vehicles ? ` (${vehicles})` : ""}${quote.discount ? `, ${quote.discount.label} applied` : ""}`,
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

/**
 * The client picks their day and start time after paying. Only a paid quote
 * with no time yet, and only a time that's still open on Apex's schedule.
 */
export async function bookDetailSlot(input: {
  slug: string;
  slot: string;
}): Promise<{ ok: true; label: string } | Failed> {
  try {
    if (isDemoSlug(input.slug))
      return { ok: false, message: "Demo link: nothing is booked." };
    const quote = await detailQuoteBySlug(input.slug, false);
    if (!quote) return { ok: false, message: "This quote wasn't found." };
    if (quote.status !== "paid")
      return { ok: false, message: "Please pay first, then pick your time." };
    if (quote.bookedFor)
      return {
        ok: false,
        message: `You're already booked for ${slotLabel(quote.bookedFor)}. Text us to change it.`,
      };
    if (!isSlot(input.slot))
      return { ok: false, message: "Pick a day and time." };
    const partnerId = await partnerIdForSlug(quote.slug);
    if (!partnerId) return { ok: false, message: "This quote wasn't found." };
    const open = openDays(quote.booking, await takenSlots(partnerId));
    const [date, time] = input.slot.split(" ");
    if (!open.some((d) => d.date === date && d.times.includes(time)))
      return {
        ok: false,
        message: "That time was just taken. Please pick another.",
      };
    const label = slotLabel(input.slot);
    const { data, error } = await createAdminClient()
      .from("detail_quotes")
      .update({
        booked_for: input.slot,
        service_date: label,
        updated_at: new Date().toISOString(),
      })
      .eq("id", quote.id)
      .is("booked_for", null)
      .select("id");
    if (error) {
      // The unique index: someone else got this time a moment ago.
      if (error.code === "23505")
        return {
          ok: false,
          message: "That time was just taken. Please pick another.",
        };
      throw error;
    }
    if (!data?.length)
      return { ok: false, message: "You're already booked. Text us to change it." };
    // Tell Apex right away. A failed email never undoes the booking.
    await emailNewBooking(quote, label).catch((err) =>
      console.error("couldn't email Apex about a booking:", err),
    );
    return { ok: true, label };
  } catch (err) {
    return fail(err);
  }
}

/** The booking email to Apex: when, who, where, and what to do on each car. */
async function emailNewBooking(quote: DetailQuote, label: string) {
  const to = quote.booking.notifyEmail;
  if (!to) return;
  const admin = createAdminClient();
  // Apex has no organization of its own: send from JS's verified domain.
  const { data: domain } = await admin
    .from("email_domains")
    .select("organization_id")
    .eq("stream", "transactional")
    .eq("status", "verified")
    .limit(1)
    .maybeSingle();
  if (!domain) {
    console.error("no verified email domain for the Apex booking email");
    return;
  }
  const picks = pricePicks(quote, quote.picks);
  const cars = quote.vehicles.map((v) => {
    const extra = picks
      .filter((p) => p.vehicle.key === v.key)
      .map((p) => p.addOn.label);
    return `- ${v.name || v.type}: ${quote.serviceTitle}${extra.length ? ` + ${extra.join(", ")}` : ""}`;
  });
  const base = ((await outboundBaseUrl()) || "https://app.jslandscapingmd.com").replace(/\/$/, "");
  const text = [
    `${quote.clientName || "A client"} just booked their detail.`,
    "",
    `When: ${label}`,
    `Where: ${quote.address || "(no address on the quote)"}`,
    `Paid: ${shortMoney(quote.amountPaidCents ?? 0)}`,
    "",
    "What to do:",
    ...cars,
    ...(quote.request ? ["", `They asked for: ${quote.request}`] : []),
    "",
    `Your schedule: ${base}/detail/partner`,
  ].join("\n");
  const res = await sendOutbound({
    organizationId: domain.organization_id,
    to,
    subject: `New booking: ${quote.clientName || "client"}, ${label}`,
    text,
    fromName: "Apex Shine bookings",
  });
  if (!res.ok) console.error("Apex booking email failed:", res.message);
}

const DEMO_PASSWORD_HASH =
  "27476dcb34e94f2c673b6d6237620951:dbd6294f45db1cc84a04e3eddb0bf35a9e9468aa40b1003eff907f0842c9c208e62de85403a61a29f30d7d1ba078fc907759a2448a0f3d92583ad15c2fe088d6";

const SESSION = {
  path: "/detail",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 30,
};

/** Log the partner in. A wrong try waits a second, so guessing is slow. */
export async function loginDetailPartner(
  username: string,
  password: string,
): Promise<{ ok: true } | Failed> {
  try {
    const name = String(username ?? "")
      .trim()
      .toLowerCase();
    // Demo login: made-up quotes kept in a cookie, nothing touches the database.
    const key =
      name === "demo"
        ? passwordMatches(String(password ?? ""), DEMO_PASSWORD_HASH)
          ? DEMO_KEY
          : null
        : await keyForLogin(name, String(password ?? ""));
    if (!key) {
      await new Promise((r) => setTimeout(r, 1000));
      return { ok: false, message: "That username and password don't match." };
    }
    (await cookies()).set(
      PARTNER_COOKIE,
      key,
      key === DEMO_KEY ? { ...SESSION, maxAge: 60 * 60 * 24 } : SESSION,
    );
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function logoutDetailPartner(): Promise<{ ok: true }> {
  (await cookies()).delete({ name: PARTNER_COOKIE, path: "/detail" });
  return { ok: true };
}
