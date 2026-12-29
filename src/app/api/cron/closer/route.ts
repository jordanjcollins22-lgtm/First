import { NextResponse, type NextRequest } from "next/server";

import { authorizeScheduledCall } from "@/lib/cron-auth";
import { runCloser } from "@/lib/data/closer";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";

export const maxDuration = 60;

/**
 * Every 5 minutes (pg_cron, migration 0411): the AI closer works every sent
 * proposal and every captured lead one step, and saves what it would do
 * (lib/data/closer.ts). Shadow mode: nothing is sent.
 */
export async function GET(request: NextRequest) {
  const refused = await authorizeScheduledCall(request, "closer");
  if (refused) return refused;
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured on the server." }, { status: 500 });
  const result = await runCloser(new Date(), 45_000).catch((error) => {
    log.error("closer.run-failed", error);
    return null;
  });
  return NextResponse.json({ ok: result !== null, ...(result ?? {}) });
}
