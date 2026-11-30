import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseAdminConfigured } from "@/lib/env";
import { e164, firstNameOf, type AdLeadInput } from "@/lib/ad-leads";
import { handleAdLead } from "@/lib/data/ad-lead-autopilot";

export const maxDuration = 60;

/**
 * A lead form answer from anywhere that isn't Meta's own webhook: a test
 * lead, Zapier or Make, a website form. Same autopilot as a Facebook lead.
 *
 * POST JSON { name, phone, email, address, answers: { question: answer },
 * form_name, test } with the shared secret (AD_LEAD_WEBHOOK_SECRET, else
 * GHL_WEBHOOK_SECRET) as x-webhook-secret or ?secret=. Answers in the
 * response, after the whole flow ran, so a test sees what happened.
 */
function secretOk(request: NextRequest): boolean {
  const expected = process.env.AD_LEAD_WEBHOOK_SECRET ?? process.env.GHL_WEBHOOK_SECRET;
  if (!expected) return false;
  const provided = request.headers.get("x-webhook-secret") ?? request.nextUrl.searchParams.get("secret");
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured." }, { status: 500 });
  if (!secretOk(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries((body.answers ?? {}) as Record<string, unknown>)) {
    const value = Array.isArray(v) ? v.map(String).join(", ") : str(v);
    if (value) answers[k] = value;
  }
  const name = str(body.name);
  const lead: AdLeadInput = {
    source: body.test ? "test" : "ghl",
    externalId: str(body.id) ?? `post:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    formName: str(body.form_name),
    adName: str(body.ad_name),
    name,
    firstName: firstNameOf(name),
    phone: e164(str(body.phone)),
    email: str(body.email)?.toLowerCase() ?? null,
    address: str(body.address),
    answers,
    isTest: Boolean(body.test),
  };
  const result = await handleAdLead(lead, { sameLead: Boolean(body.test) });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
