import { NextResponse, type NextRequest } from "next/server";

import { authorizeCron } from "@/lib/cron-auth";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { remindIndeedApplicants } from "@/lib/data/indeed-invite";

/**
 * The one "Still interested?" reminder to Indeed applicants who were sent our
 * application link a day ago and haven't filled it in. The reminder itself
 * has existed since the invites did; nothing in this app was calling it.
 * Vercel runs this once a day.
 */
export async function GET(request: NextRequest) {
  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Supabase admin isn't configured." }, { status: 503 });
  }
  const refused = authorizeCron(request, "hiring-reminders");
  if (refused) return refused;

  const result = await remindIndeedApplicants(createAdminClient());
  log.info("hiring.reminders_run", result);
  return NextResponse.json({ ok: true, ...result });
}
