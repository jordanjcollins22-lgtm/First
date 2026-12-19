import { notFound, redirect } from "next/navigation";

import { AutomationDetail } from "@/components/phone/automations-views";
import { SetupRequiredNotice } from "@/components/setup-required-notice";
import { windowFor } from "@/lib/automation-runs";
import { loadAutomationFlows } from "@/lib/data/automation-runs";
import { getRealProfile } from "@/lib/data/team";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * One automation: what it does, how many reached each step, and everyone
 * who went through it, newest first, each opening to every step they
 * reached and when.
 *
 * Slots: A what it is and whether it's working; B each step with how many
 * reached it; C the people.
 */
export default async function AutomationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string }> }) {
  if (!isSupabaseConfigured || !isSupabaseAdminConfigured) return <SetupRequiredNotice />;
  const { id } = await params;
  const real = await getRealProfile();
  if (!real) redirect(`/login?next=/admin/automations/${id}`);
  if (!real.roles.includes("admin")) redirect("/me");

  const { days: asked } = await searchParams;
  const win = windowFor(asked, new Date());
  const flows = await loadAutomationFlows(createAdminClient(), real.organization_id, win.since);
  const flow = flows.find((f) => f.id === id);
  if (!flow) notFound();

  return <AutomationDetail flow={flow} days={win.days} asked={asked} />;
}
