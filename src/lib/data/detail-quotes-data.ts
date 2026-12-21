import { scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  partnerPortfolioRows,
  signedDetailPhotos,
  signedJobPhotos,
} from "@/lib/data/detail-photos";
import {
  DEMO_KEY,
  DEMO_PARTNER_ID,
  demoPartner,
  demoQuotes,
  isDemoSlug,
} from "@/lib/data/detail-demo";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient } from "@/lib/stripe-customer";
import {
  commission,
  DEFAULT_SETTINGS,
  isSlot,
  mergeSettings,
  monthlyOffer,
  vehicleSummary,
  type PortfolioJob,
  type DetailSettings,
  type DetailAddOn,
  type DetailExpense,
  type DetailQuote,
  type DetailVehicle,
} from "@/lib/detail-quotes";

/**
 * Reads for Apex Shine's quote builder and client pages. Server only, and not
 * server actions, so none of these can be called from a browser.
 */

export interface DetailPartner {
  id: string;
  key: string;
  name: string;
  /** Their login name, also the end of their public booking link (/detail/book/<username>). */
  username: string;
  feeBps: number;
  settings: DetailSettings;
}

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function toQuote(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  row: any,
  feeBps: number,
  settings: DetailSettings = DEFAULT_SETTINGS,
): DetailQuote {
  const vehicles = arr<DetailVehicle>(row.vehicles);
  return {
    id: row.id,
    slug: row.slug,
    status:
      row.status === "paid" ? "paid" : row.status === "sent" ? "sent" : "draft",
    clientName: row.client_name ?? "",
    address: row.address ?? "",
    serviceDate: row.service_date ?? "",
    vehicles,
    request: row.request ?? "",
    serviceTitle: row.service_title ?? "Complete Detail",
    serviceSubtitle: row.service_subtitle ?? "Interior & Exterior",
    serviceBlurb: row.service_blurb ?? "",
    exterior: arr<string>(row.exterior),
    interior: arr<string>(row.interior),
    baseCents: Number(row.base_cents ?? 0),
    discount:
      row.discount && typeof row.discount === "object" && row.discount.cents > 0
        ? row.discount
        : null,
    completionTime: row.completion_time ?? "",
    addOns: arr<DetailAddOn>(row.add_ons),
    expenses: arr<DetailExpense>(row.expenses),
    notes: arr<string>(row.notes),
    feeBps,
    cancellation: settings.cancellation,
    amountPaidCents: row.amount_paid_cents ?? null,
    paidAt: row.paid_at ?? null,
    createdAt: row.created_at,
    bookedFor: isSlot(row.booked_for) ? row.booked_for : null,
    picks: arr<string>(row.picks).filter((p) => typeof p === "string"),
    booking: settings.booking,
    kind: row.kind === "monthly" ? "monthly" : "quote",
    doneAt: row.done_at ?? null,
    plan:
      row.plan_subscription_id && row.plan_monthly_cents
        ? {
            status: row.plan_status === "cancelled" ? "cancelled" : "active",
            monthlyCents: Number(row.plan_monthly_cents),
          }
        : null,
    monthlyOffer: monthlyOffer(settings, vehicles, feeBps),
    referral: settings.referral,
    referredByName: row.referred_by_name ?? null,
    referralRewardGivenAt: row.referral_reward_given_at ?? null,
    clientPhone: row.client_phone ?? "",
    photos: [],
    affiliateName: row.ref_code
      ? (settings.affiliates.find((a) => a.code === row.ref_code)?.name ??
        row.ref_code)
      : null,
    source:
      row.source === "book" || row.source === "friend" ? row.source : null,
    jobPhotos: [],
  };
}

export async function partnerByKey(key: string): Promise<DetailPartner | null> {
  if (key === DEMO_KEY) return demoPartner();
  if (!key || key.length < 8) return null;
  const { data } = await createAdminClient()
    .from("detail_partners")
    .select("id, key, name, username, fee_bps, settings")
    .eq("key", key)
    .maybeSingle();
  return data
    ? {
        id: data.id,
        key: data.key,
        name: data.name,
        username: data.username ?? "",
        feeBps: data.fee_bps,
        settings: mergeSettings(data.settings),
      }
    : null;
}

/**
 * The partner signed in on this browser. Their key never sits in a link: it
 * lives only in an httpOnly cookie set by logging in at /detail/login, so
 * nobody who finds the site can open the quote screens.
 */
export const PARTNER_COOKIE = "apex_partner_session";

export async function currentPartner(): Promise<DetailPartner | null> {
  const key = (await cookies()).get(PARTNER_COOKIE)?.value;
  return key ? partnerByKey(key) : null;
}

/** scrypt "salt:hash" (hex), checked in constant time. */
export function passwordMatches(
  password: string,
  stored: string | null,
): boolean {
  if (!stored || !password) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const want = Buffer.from(hash, "hex");
  const got = scryptSync(password, Buffer.from(salt, "hex"), want.length);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The partner's key, when the username and password are right. */
export async function keyForLogin(
  username: string,
  password: string,
): Promise<string | null> {
  const name = username.trim().toLowerCase();
  if (!name || name.length > 60) return null;
  const { data } = await createAdminClient()
    .from("detail_partners")
    .select("key, password_hash")
    .eq("username", name)
    .maybeSingle();
  return data && passwordMatches(password, data.password_hash)
    ? data.key
    : null;
}

export async function partnerQuotes(
  partner: DetailPartner,
): Promise<DetailQuote[]> {
  if (partner.id === DEMO_PARTNER_ID) return demoQuotes();
  const { data } = await createAdminClient()
    .from("detail_quotes")
    .select("*")
    .eq("partner_id", partner.id)
    .order("created_at", { ascending: false })
    .limit(200);
  return (data ?? []).map((r) => toQuote(r, partner.feeBps, partner.settings));
}

export async function partnerQuote(
  partner: DetailPartner,
  id: string,
): Promise<DetailQuote | null> {
  if (partner.id === DEMO_PARTNER_ID)
    return (await demoQuotes()).find((q) => q.id === id) ?? null;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createAdminClient()
    .from("detail_quotes")
    .select("*")
    .eq("id", id)
    .eq("partner_id", partner.id)
    .maybeSingle();
  if (!data) return null;
  const quote = toQuote(data, partner.feeBps, partner.settings);
  quote.photos = await signedDetailPhotos(data.photos);
  quote.jobPhotos = await signedJobPhotos(data.job_photos);
  return quote;
}

/** What a client sees at /detail/<slug>. Drafts only with preview. */
export async function detailQuoteBySlug(
  slug: string,
  preview: boolean,
): Promise<DetailQuote | null> {
  try {
    if (isDemoSlug(slug)) {
      const q = (await demoQuotes()).find((d) => d.slug === slug) ?? null;
      return q && q.status === "draft" && !preview ? null : q;
    }
    if (!/^[0-9a-f]{8,32}$/i.test(slug)) return null;
    const admin = createAdminClient();
    const { data } = await admin
      .from("detail_quotes")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();
    if (!data) return null;
    if (data.status === "draft" && !preview) return null;
    const { data: partner } = await admin
      .from("detail_partners")
      .select("fee_bps, settings")
      .eq("id", data.partner_id)
      .maybeSingle();
    return toQuote(
      data,
      partner?.fee_bps ?? 500,
      mergeSettings(partner?.settings),
    );
  } catch (err) {
    console.error("couldn't read a detail quote:", err);
    return null;
  }
}

/** Start times already booked by this partner's other clients. */
export async function takenSlots(
  partnerId: string,
  exceptQuoteId?: string,
): Promise<string[]> {
  try {
    const { data } = await createAdminClient()
      .from("detail_quotes")
      .select("id, booked_for")
      .eq("partner_id", partnerId)
      .not("booked_for", "is", null);
    return (data ?? [])
      .filter((r) => r.id !== exceptQuoteId && isSlot(r.booked_for))
      .map((r) => r.booked_for as string);
  } catch (err) {
    console.error("couldn't read booked detail times:", err);
    return [];
  }
}

/** The partner a quote belongs to (client pages need it to find open times). */
export async function partnerIdForSlug(slug: string): Promise<string | null> {
  if (!/^[0-9a-f]{8,32}$/i.test(slug)) return null;
  const { data } = await createAdminClient()
    .from("detail_quotes")
    .select("partner_id")
    .eq("slug", slug)
    .maybeSingle();
  return data?.partner_id ?? null;
}

/**
 * Mark the quote paid when the client comes back from Stripe with a paid
 * session for it. Idempotent. Records the amount and Jordan's commission.
 */
export async function settleDetailQuote(
  slug: string,
  sessionId: string,
): Promise<void> {
  try {
    if (!isStripeConfigured || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return;
    const session = await stripeClient().checkout.sessions.retrieve(sessionId);
    if (
      session.metadata?.detail_quote !== slug ||
      session.payment_status !== "paid"
    )
      return;
    const admin = createAdminClient();
    const { data: row } = await admin
      .from("detail_quotes")
      .select("id, status, partner_id")
      .eq("slug", slug)
      .maybeSingle();
    if (!row || row.status === "paid") return;
    const { data: partner } = await admin
      .from("detail_partners")
      .select("fee_bps")
      .eq("id", row.partner_id)
      .maybeSingle();
    const amount = session.amount_total ?? 0;
    await admin
      .from("detail_quotes")
      .update({
        status: "paid",
        amount_paid_cents: amount,
        fee_cents: commission(amount, partner?.fee_bps ?? 500),
        checkout_session_id: session.id,
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .neq("status", "paid");
  } catch (err) {
    console.error("couldn't settle a detail quote:", err);
  }
}

/** The Monthly-plan visits made from a quote, newest first. */
export async function planVisits(
  quoteId: string,
): Promise<
  { slug: string; bookedFor: string | null; paidAt: string | null }[]
> {
  try {
    const { data } = await createAdminClient()
      .from("detail_quotes")
      .select("slug, booked_for, paid_at")
      .eq("parent_quote_id", quoteId)
      .order("paid_at", { ascending: false })
      .limit(24);
    return (data ?? []).map((r) => ({
      slug: r.slug,
      bookedFor: isSlot(r.booked_for) ? r.booked_for : null,
      paidAt: r.paid_at,
    }));
  } catch (err) {
    console.error("couldn't read plan visits:", err);
    return [];
  }
}

/** A partner by their login name, for their public booking link. */
export async function partnerByUsername(
  username: string,
): Promise<DetailPartner | null> {
  const name = username.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(name)) return null;
  if (name === "demo") return demoPartner();
  const { data } = await createAdminClient()
    .from("detail_partners")
    .select("key")
    .eq("username", name)
    .maybeSingle();
  return data?.key ? partnerByKey(data.key) : null;
}

/** The partner's finished jobs with photos, newest first, for the portfolio. */
export async function partnerPortfolio(
  partnerId: string,
  limit = 12,
): Promise<PortfolioJob[]> {
  if (partnerId === DEMO_PARTNER_ID) {
    return (await demoQuotes())
      .filter((q) => q.jobPhotos.length)
      .map((q) => ({
        id: q.id,
        title: vehicleSummary(q.vehicles),
        during: q.jobPhotos
          .filter((p) => p.kind === "during")
          .map((p) => p.url || p.path),
        after: q.jobPhotos
          .filter((p) => p.kind === "after")
          .map((p) => p.url || p.path),
      }));
  }
  return partnerPortfolioRows(partnerId, limit);
}
