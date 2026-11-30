import { timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";

import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { quoteLead } from "@/lib/data/lead-quote";
import { handleGhlFacebookContact } from "@/lib/data/ad-lead-autopilot";

export const maxDuration = 60;

/**
 * A new lead, from HighLevel's "Speed to Lead - 5 Minute Response"
 * workflow: a Webhook (POST) step on each lead branch (Christmas lights
 * form, website form, missed call) sends the contact here. The app prices
 * it and texts the account manager the price and the draft reply for a Yes
 * or No (lib/data/lead-quote.ts). Answered at once; the pricing runs after.
 *
 * Reads the contact id from contact_id / contactId / contact.id, and the
 * kind of lead from lead_kind / customData.lead_kind when the step sends it.
 * Shared secret: when GHL_WEBHOOK_SECRET is set, send it as the
 * x-webhook-secret header or ?secret= on the URL.
 */
function secretOk(request: NextRequest): boolean {
  const expected = process.env.GHL_WEBHOOK_SECRET;
  if (!expected) return true;
  const provided = request.headers.get("x-webhook-secret") ?? request.nextUrl.searchParams.get("secret");
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function pick(...values: unknown[]): string | null {
  for (const v of values) if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Supabase admin not configured on the server." }, { status: 500 });
  }
  if (!secretOk(request)) {
    log.warn("lead-quote.webhook.rejected", { reason: "bad shared secret" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const contact = (body.contact ?? {}) as Record<string, unknown>;
  const custom = (body.customData ?? {}) as Record<string, unknown>;
  const contactId = pick(body.contact_id, body.contactId, contact.id, custom.contact_id);
  if (!contactId) return NextResponse.json({ ok: true, ignored: "no contact id", receivedKeys: Object.keys(body) });
  const kind = pick(body.lead_kind, custom.lead_kind, request.nextUrl.searchParams.get("kind"));

  // A Facebook / Instagram lead form (HighLevel's own Facebook sync made the
  // contact): closed on autopilot like one read from Meta (Jordan, Nov 30).
  const source = pick(contact.source, body.source, custom.source) ?? "";
  if (/facebook|instagram|lead form|instant form/i.test(`${kind ?? ""} ${source}`)) {
    after(() =>
      handleGhlFacebookContact(contactId)
        .then((r) => {
          if (!r.ok) log.warn("ad-lead.ghl-failed", { error: r.error });
        })
        .catch((error) => log.error("ad-lead.ghl-failed", error))
    );
    return NextResponse.json({ ok: true, queued: "ad-lead" });
  }

  after(() =>
    quoteLead({ contactId, kind })
      .then((r) => {
        if (!r.ok) log.warn("lead-quote.failed", { error: r.error });
      })
      .catch((error) => log.error("lead-quote.failed", error))
  );
  return NextResponse.json({ ok: true, queued: true });
}
