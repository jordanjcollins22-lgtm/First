import { createAdminClient } from "@/lib/supabase/admin";
import { LANDING_PAGES, summarizeLanding, type LandingPage, type LandingStepRow, type LandingSummary } from "@/lib/landing-steps";

/** Each ad landing page, counted step by step since `since`. */
export async function getLandingSummaries(since: Date): Promise<LandingSummary[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("landing_steps")
    .select("page, visit_id, step, detail, ad, source")
    .gte("created_at", since.toISOString())
    .order("created_at")
    .limit(20000);
  if (error) throw new Error(error.message);
  // Our own check runs carry an ad tag starting "claude-test"; they aren't visitors.
  const rows = ((data ?? []) as (LandingStepRow & { page: string })[]).filter((r) => !r.ad?.startsWith("claude-test"));
  return (Object.keys(LANDING_PAGES) as LandingPage[]).map((page) =>
    summarizeLanding(
      page,
      rows.filter((r) => r.page === page),
    ),
  );
}
