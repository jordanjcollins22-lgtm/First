"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { JS_ORG_ID, alertTeam } from "@/lib/data/ad-lead-autopilot";
import { parsePriceCents, subBidJob } from "@/lib/sub-bids";
import { untyped } from "@/lib/data/client-automations";

export type SubBidResult = { ok: true } | { ok: false; error: string };

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * A contractor's price from /bid/<ref>. Saved in sub_bids and texted to Jace
 * and Jordan. Results, never throws: a thrown action loses its message in
 * production.
 */
export async function sendSubBid(raw: {
  ref: string;
  company: string;
  contactName: string;
  phone: string;
  email: string;
  price: string;
  startDate: string;
  needsSiteVisit: boolean;
  notes: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<SubBidResult> {
  if (clean(raw.website, 200)) return { ok: true };
  const job = subBidJob(clean(raw.ref, 80));
  if (!job) return { ok: false, error: "This bid page isn't active." };
  if (!job.open) return { ok: false, error: "This job is no longer taking bids. Thank you." };

  const company = clean(raw.company, 160);
  const contactName = clean(raw.contactName, 120);
  const email = clean(raw.email, 200).toLowerCase();
  const notes = typeof raw.notes === "string" ? raw.notes.trim().slice(0, 2000) : "";
  const digits = clean(raw.phone, 40).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const priceCents = parsePriceCents(clean(raw.price, 30));
  const startDate = clean(raw.startDate, 10);

  if (company.length < 2) return { ok: false, error: "Enter your company name." };
  if (digits.length !== 10) return { ok: false, error: "Enter a 10-digit phone number." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Check your email address." };
  if (!priceCents) return { ok: false, error: "Enter your total price, like 4500." };
  if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return { ok: false, error: "Pick the earliest start date." };

  try {
    const { error } = await untyped(createAdminClient())
      .from("sub_bids")
      .insert({
        organization_id: JS_ORG_ID,
        job_ref: job.ref,
        company,
        contact_name: contactName || null,
        phone: `+1${digits}`,
        email: email || null,
        price_cents: priceCents,
        start_date: startDate || null,
        needs_site_visit: Boolean(raw.needsSiteVisit),
        notes: notes || null,
        is_test: Boolean(raw.test),
      });
    if (error) {
      log.error("sub-bid.insert-failed", error);
      return { ok: false, error: "Something went wrong on our end. Please try again, or text your price to Jace." };
    }
    if (!raw.test) {
      const dollars = (priceCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
      const phone = `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
      await alertTeam(
        `New sub bid: ${job.title}. ${company}${contactName ? ` (${contactName})` : ""} ${phone}, ${dollars}` +
          `${startDate ? `, can start ${startDate}` : ""}${raw.needsSiteVisit ? ", wants a site visit first" : ""}.`
      );
    }
    return { ok: true };
  } catch (error) {
    log.error("sub-bid.threw", error);
    return { ok: false, error: "Something went wrong on our end. Please try again, or text your price to Jace." };
  }
}
