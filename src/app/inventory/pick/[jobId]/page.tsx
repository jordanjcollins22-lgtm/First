import type { Metadata } from "next";

import { PickList } from "@/components/inventory/pick-list";
import { jobIdFromCrewToken } from "@/lib/crew-link";
import { TOOL_GROUPS, loadJobPick } from "@/lib/data/inventory";
import { isSupabaseConfigured } from "@/lib/env";
import { etStamp } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pick list · JS Landscaping",
  robots: { index: false, follow: false },
};

/** "2026-12-31" reads as "Thu, Dec 31". */
function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * What the QR on a job's printed Schedule (S-1) opens: where to go to pick
 * the job's order, and the order itself, line for line as the Schedule
 * lists it. Once everything is on the pallet it says so and that nothing is
 * needed. At end of day the same page takes the returns.
 *
 * No login (the job's random id is the key, like /crew). No prices and no
 * client contact details: the crew page rule.
 */
export default async function PickPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId: raw } = await params;
  const jobId = isSupabaseConfigured ? jobIdFromCrewToken(raw) : null;
  const pick = jobId ? await loadJobPick(jobId) : null;

  if (!pick) {
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">JS Landscaping · Inventory</p>
        <p className="mt-2 text-lg font-semibold">There&apos;s no pick list for this job yet.</p>
        <p className="mt-1 text-sm text-muted-foreground">Ask the office to set it up. Until then, pick from the printed Schedule.</p>
      </main>
    );
  }

  const title = pick.jobNumber ? `Job #${pick.jobNumber}` : "Job";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pb-16 pt-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">JS Landscaping · Pick list</p>
        <h1 className="text-2xl font-bold leading-tight">{pick.clientName}</h1>
        <p className="text-sm text-muted-foreground">
          {title} · {pick.jobName}
          {pick.workDate ? ` · Work day ${dayLabel(pick.workDate)}` : ""}
        </p>
      </header>

      {pick.status === "open" ? (
        <section className="rounded-xl border-2 border-teal-700 bg-teal-50 p-4 text-teal-950">
          <h2 className="text-lg font-bold">Pick this order</h2>
          <p className="text-xs font-semibold uppercase tracking-wider">Account manager&apos;s pick list</p>
          <p className="mt-1 text-base">
            Go to: <span className="font-semibold">{pick.pickFrom || "the shop storage shelves"}</span>
          </p>
          <p className="mt-1 text-sm">
            Account manager: put every item below on this job&apos;s pallet, initial its Pallet box, then put the pallet on the vehicle.
            Each line shows its shelf; a line that says &quot;Shelf not labeled yet&quot; is still found by name.
          </p>
        </section>
      ) : pick.status === "picked" ? (
        <section className="rounded-xl border-2 border-green-700 bg-green-50 p-5 text-green-950">
          <h2 className="text-xl font-bold">This order has already been picked.</h2>
          <p className="mt-1 text-base">Nothing needed. Everything is on the pallet.</p>
          {pick.picked ? (
            <p className="mt-2 text-sm">
              Picked by {pick.picked.by ?? "the account manager"}, {etStamp(pick.picked.at)}
            </p>
          ) : null}
          <p className="mt-3 text-sm font-medium">End of day: the crew brings every item back and initials its Returned box below.</p>
        </section>
      ) : (
        <section className="rounded-xl border-2 border-green-700 bg-green-50 p-5 text-green-950">
          <h2 className="text-xl font-bold">This order has been picked and returned.</h2>
          <p className="mt-1 text-base">Nothing needed.</p>
          {pick.returned ? (
            <p className="mt-2 text-sm">
              Returned by {pick.returned.by ?? "whoever put it back"}, {etStamp(pick.returned.at)}
            </p>
          ) : null}
        </section>
      )}

      <PickList pick={pick} groups={TOOL_GROUPS} />
    </main>
  );
}
