import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { JS_ORG_ID } from "@/lib/data/ad-lead-autopilot";
import { recordContactEvent } from "@/lib/data/contact-events";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Google Ads lead form assets (item 25). In Google Ads, the lead form's
 * "Webhook integration" takes this URL and a key; Google posts each lead
 * here with that key as google_key. Set GOOGLE_LEAD_FORM_KEY in Vercel to
 * the same key. "Send test data" in Google Ads saves a test row.
 */
export const dynamic = "force-dynamic";

type Column = { column_id?: string; column_name?: string; string_value?: string };

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured" }, { status: 503 });
  let body: { google_key?: string; lead_id?: string; user_column_data?: Column[]; is_test?: boolean; campaign_id?: number | string; form_id?: number | string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const expected = process.env.GOOGLE_LEAD_FORM_KEY;
  const given = body.google_key ?? "";
  const ok = expected ? given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected)) : false;
  if (!ok) {
    log.warn("google_lead_form.rejected", { reason: expected ? "bad key" : "GOOGLE_LEAD_FORM_KEY not set" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const col = (...ids: string[]) =>
    (body.user_column_data ?? []).find((c) => ids.includes(String(c.column_id ?? "").toUpperCase()))?.string_value?.trim() || null;
  const name = col("FULL_NAME") ?? ([col("FIRST_NAME"), col("LAST_NAME")].filter(Boolean).join(" ") || null);
  const rest = (body.user_column_data ?? [])
    .filter((c) => !["FULL_NAME", "FIRST_NAME", "LAST_NAME", "PHONE_NUMBER", "EMAIL"].includes(String(c.column_id ?? "").toUpperCase()))
    .map((c) => `${c.column_name ?? c.column_id}: ${c.string_value ?? ""}`)
    .join("\n");

  const outcome = await recordContactEvent(createAdminClient() as unknown as SupabaseClient, {
    organizationId: JS_ORG_ID,
    item: "google-ads-lead-form",
    source: "google",
    externalId: body.lead_id ? `${body.is_test ? "test-" : ""}${body.lead_id}` : null,
    personName: name,
    phone: col("PHONE_NUMBER"),
    email: col("EMAIL"),
    body: [body.is_test ? "(Google test lead)" : null, rest || null].filter(Boolean).join("\n") || null,
    raw: { ...body, google_key: undefined },
  });
  // Google only needs a 200 to count it delivered.
  return NextResponse.json({ ok: outcome !== "failed", outcome }, { status: outcome === "failed" ? 500 : 200 });
}
