import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { firstNameOf, streetOfAddress, townOf } from "@/lib/ad-leads";
import { upsertLeadContact } from "@/lib/ghl/client";
import { JS_ORG_ID, alertTeam, note } from "@/lib/data/ad-lead-autopilot";
import { partnerLabel } from "@/lib/partner-lights";

type Db = SupabaseClient;

export interface PartnerLightsInput {
  partner: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  isTest?: boolean;
}

export type PartnerLightsResult = { ok: true } | { ok: false; error: string };

/**
 * One sign-up from a partner's lights link. Saved in ad_leads (source
 * 'partner', campaign 'partner:<slug>') so every lead his link brings in is
 * counted under him, put on a HighLevel contact tagged with the partner,
 * and texted to Jordan and Jace. Status stays 'new' and nothing goes to the
 * customer by itself: the picture and price are made by hand and approved
 * like the Facebook leads.
 */
export async function handlePartnerLights(
  input: PartnerLightsInput,
): Promise<PartnerLightsResult> {
  const db = createAdminClient() as unknown as Db;
  const label = partnerLabel(input.partner);
  const { data, error } = await db
    .from("ad_leads")
    .insert({
      organization_id: JS_ORG_ID,
      source: "partner",
      external_id: `partner:${input.partner}:${randomUUID()}`,
      form_name: `Christmas lights - partner link (${label})`,
      campaign_name: `partner:${input.partner}`,
      submitted_at: new Date().toISOString(),
      answers: { partner: input.partner },
      name: input.name,
      first_name: firstNameOf(input.name),
      phone: input.phone,
      email: input.email,
      address: input.address,
      kind: "lights",
      wants: ["roofline"],
      is_test: Boolean(input.isTest),
    })
    .select("id")
    .single();
  if (error || !data) {
    log.error("partner-lights.save_failed", error);
    return {
      ok: false,
      error: "Something went wrong on our end. Please try again.",
    };
  }
  const id = (data as { id: string }).id;
  if (input.isTest) return { ok: true };

  try {
    const [firstName, ...rest] = input.name.split(" ");
    const contactId = await upsertLeadContact({
      firstName: firstName || null,
      lastName: rest.join(" ") || null,
      email: input.email,
      phone: input.phone,
      address1: streetOfAddress(input.address),
      city: townOf(input.address),
      postalCode: input.address.match(/\b2\d{4}\b/)?.[0] ?? null,
      source: `Partner lights link (${label})`,
      tags: ["partner-lead", `partner-${input.partner}`, "christmas-lights"],
    });
    await note(
      db,
      id,
      { ghl_contact_id: contactId },
      `Signed up from ${label}'s link`,
    );
  } catch (e) {
    log.warn("partner-lights.contact_failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  await alertTeam(
    `NEW LIGHTS SIGN-UP from ${label}'s link: ${input.name}, ${input.address}, ${input.phone}, ${input.email}. Nothing has been sent to them yet; build their picture and price.`,
  );
  return { ok: true };
}
