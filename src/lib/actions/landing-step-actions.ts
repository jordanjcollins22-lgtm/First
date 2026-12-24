"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/env";
import { clip, isLandingPage, isLandingStep, isVisitId } from "@/lib/landing-steps";

let orgId: string | null | undefined;

/** One organisation runs this app; the landing pages sell for it. */
async function organizationId(admin: ReturnType<typeof createAdminClient>): Promise<string | null> {
  if (orgId !== undefined) return orgId;
  const { data } = await admin.from("organizations").select("id").order("created_at").limit(1).maybeSingle();
  orgId = (data?.id as string | undefined) ?? null;
  return orgId;
}

/**
 * A screen of an ad landing page, reached. Called from the page in the
 * background: never throws, never slows the page, and a repeat of the same
 * step in the same visit is ignored (unique per page, visit and step).
 */
export async function recordLandingStep(input: {
  page: unknown;
  visit: unknown;
  step: unknown;
  detail?: unknown;
  source?: unknown;
  ad?: unknown;
}): Promise<void> {
  try {
    if (!isSupabaseAdminConfigured) return;
    const { page, visit, step } = input;
    if (!isLandingPage(page) || !isVisitId(visit) || !isLandingStep(page, step)) return;
    const admin = createAdminClient();
    const { error } = await admin.from("landing_steps").upsert(
      {
        organization_id: await organizationId(admin),
        page,
        visit_id: visit,
        step,
        detail: clip(input.detail),
        source: clip(input.source),
        ad: clip(input.ad),
      },
      { onConflict: "page,visit_id,step", ignoreDuplicates: true },
    );
    if (error) console.error("[landing] step not recorded:", page, step, error.message);
  } catch (err) {
    console.error("[landing] step not recorded:", err);
  }
}
