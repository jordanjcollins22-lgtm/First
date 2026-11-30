import { createHmac, timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";

import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { getMetaSecrets } from "@/lib/data/meta";
import { handleMetaLeadId, JS_ORG_ID } from "@/lib/data/ad-lead-autopilot";

export const maxDuration = 60;

/**
 * Meta's lead webhook: the moment somebody sends a Facebook or Instagram
 * lead form, Meta posts its id here (field "leadgen") and the app closes
 * it (lib/data/ad-lead-autopilot.ts). The every-minute check in the
 * HighLevel sweep reads the same forms, so a missed post costs a minute.
 *
 * GET is Meta's one-time check when the webhook is set up: it sends the
 * verify token typed in the app dashboard (META_WEBHOOK_VERIFY_TOKEN) and
 * we echo its challenge. POST bodies are signed with the app secret
 * (X-Hub-Signature-256); an unsigned or wrongly signed one is refused.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN ?? "js-landscaping-ad-leads";
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === expected) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

function signatureOk(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

type Change = { field?: string; value?: { leadgen_id?: string; page_id?: string; form_id?: string } };

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured." }, { status: 500 });
  const raw = await request.text();
  const secrets = await getMetaSecrets(JS_ORG_ID);
  const secret = secrets?.appSecret ?? process.env.META_APP_SECRET ?? null;
  if (!secret || !signatureOk(raw, request.headers.get("x-hub-signature-256"), secret)) {
    log.warn("ad-lead.meta-webhook.rejected", { reason: secret ? "bad signature" : "no app secret saved" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: { entry?: { changes?: Change[] }[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const leads = (body.entry ?? []).flatMap((e) => e.changes ?? []).filter((c) => c.field === "leadgen" && c.value?.leadgen_id);
  after(async () => {
    for (const c of leads) {
      await handleMetaLeadId(c.value!.leadgen_id!, c.value!.page_id ?? null, c.value!.form_id ?? null)
        .then((r) => log.info("ad-lead.meta-webhook.done", { status: r.status, skipped: r.skipped, error: r.error }))
        .catch((error) => log.error("ad-lead.meta-webhook.failed", error));
    }
  });
  return NextResponse.json({ ok: true, leads: leads.length });
}
