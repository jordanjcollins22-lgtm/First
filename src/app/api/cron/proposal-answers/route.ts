import { NextResponse, type NextRequest } from "next/server";

import { authorizeScheduledCall } from "@/lib/cron-auth";
import { runProposalAnswers } from "@/lib/data/proposal-answers";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";

export const maxDuration = 60;

/**
 * Every 15 minutes (pg_cron, migration 0415): reads each open proposal's
 * texts, emails, call transcripts and page taps and records the client's yes
 * or no with the reason (lib/data/proposal-answers.ts). Records only.
 */
export async function GET(request: NextRequest) {
  const refused = await authorizeScheduledCall(request, "proposal-answers");
  if (refused) return refused;
  if (!isSupabaseAdminConfigured) return NextResponse.json({ error: "Supabase admin not configured on the server." }, { status: 500 });
  const result = await runProposalAnswers(new Date(), 50_000).catch((error) => {
    log.error("proposal-answers.run-failed", error);
    return null;
  });
  return NextResponse.json({ ok: result !== null, ...(result ?? {}) });
}
