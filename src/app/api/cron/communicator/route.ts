import { NextResponse, type NextRequest } from "next/server";

import { authorizeScheduledCall } from "@/lib/cron-auth";
import { runCommunicator } from "@/lib/data/communicator";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";

export const maxDuration = 60;

/**
 * Every minute (pg_cron, migration 0402): the one communicator AI reads every
 * new contact trigger and every message HighLevel captured, and saves what it
 * understood and would do (lib/data/communicator.ts). Its own route so a slow
 * AI answer never holds up the inbox sweep.
 */
export async function GET(request: NextRequest) {
  const refused = await authorizeScheduledCall(request, "communicator");
  if (refused) return refused;
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured on the server." }, { status: 500 });
  const result = await runCommunicator(new Date(), 35_000).catch((error) => {
    log.error("communicator.run-failed", error);
    return null;
  });
  return NextResponse.json({ ok: result !== null, ...(result ?? {}) });
}
