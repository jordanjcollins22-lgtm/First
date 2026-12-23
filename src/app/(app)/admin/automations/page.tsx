import { redirect } from "next/navigation";

import { AutomationsList } from "@/components/phone/automations-views";
import { SetupRequiredNotice } from "@/components/setup-required-notice";
import { windowFor } from "@/lib/automation-runs";
import { loadAutomationFlows } from "@/lib/data/automation-runs";
import { getRealProfile } from "@/lib/data/team";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Automations, for the owner: every automation the business runs, whether
 * it is working, and how many people went through it. Tap one to see each
 * person and every step they reached.
 *
 * Slots (they never move): A how many are working, with the time window;
 * B what needs a look; C every automation by area.
 */
export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!isSupabaseConfigured || !isSupabaseAdminConfigured) return <SetupRequiredNotice />;
  const real = await getRealProfile();
  if (!real) redirect("/login?next=/admin/automations");
  if (!real.roles.includes("admin")) redirect("/me");

  const { days: asked } = await searchParams;
  const win = windowFor(asked, new Date());
  const flows = await loadAutomationFlows(createAdminClient(), real.organization_id, win.since);

  return <AutomationsList flows={flows} days={win.days} asked={asked} />;
}
