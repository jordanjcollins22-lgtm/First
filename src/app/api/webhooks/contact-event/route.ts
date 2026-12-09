import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { readHighLevelBody, triggerItem } from "@/lib/contact-triggers/catalog";
import { JS_ORG_ID } from "@/lib/data/ad-lead-autopilot";
import { recordContactEvent } from "@/lib/data/contact-events";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * One door for HighLevel workflow triggers that the message capture does
 * not already cover (Jordan, Dec 9): Facebook and Instagram comments,
 * answered calls, voicemails, customer emails, the website form and chat.
 *
 * Each HighLevel workflow ends in a Webhook (POST) action to
 *   https://app.jslandscapingmd.com/api/webhooks/contact-event?item=<key>&secret=<GHL_WEBHOOK_SECRET>
 * where <key> is the item from src/lib/contact-triggers/catalog.ts (for
 * example item=fb-page-comment or item=47). HighLevel sends the contact and
 * the trigger's data; we save it as a contact_event. Nothing is sent back
 * to the customer from here.
 */
export const dynamic = "force-dynamic";

function secretOk(request: NextRequest): boolean {
  const expected = process.env.CONTACT_EVENT_SECRET ?? process.env.GHL_WEBHOOK_SECRET;
  if (!expected) return process.env.NODE_ENV !== "production";
  const provided = request.headers.get("x-webhook-secret") ?? request.nextUrl.searchParams.get("secret");
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured" }, { status: 503 });
  if (!secretOk(request)) {
    log.warn("contact_event.rejected", { reason: "bad shared secret" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const item = triggerItem(request.nextUrl.searchParams.get("item"));
  if (!item) return NextResponse.json({ error: "Unknown or missing ?item=" }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const read = readHighLevelBody(body);
  const outcome = await recordContactEvent(createAdminClient() as unknown as SupabaseClient, {
    organizationId: JS_ORG_ID,
    item: item.key,
    source: "highlevel",
    ...read,
    raw: body,
  });
  return NextResponse.json({ ok: outcome !== "failed", item: item.n, outcome }, { status: outcome === "failed" ? 500 : 200 });
}
