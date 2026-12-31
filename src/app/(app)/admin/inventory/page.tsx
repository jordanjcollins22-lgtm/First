import Link from "next/link";
import { redirect } from "next/navigation";

import { SetupRequiredNotice } from "@/components/setup-required-notice";
import { CreatePickList } from "@/components/inventory/create-pick-list";
import { ClearProblemButton } from "@/components/inventory/clear-problem";
import { InventoryItemRow } from "@/components/inventory/item-row";
import { TOOL_GROUPS } from "@/lib/data/inventory";
import { loadInventoryOverview } from "@/lib/data/inventory-office";
import { getCurrentProfile } from "@/lib/data/team";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/env";
import { inventoryPickPath } from "@/lib/inventory";

export const dynamic = "force-dynamic";

const STATUS = { open: "To pick", picked: "Picked, out on the job", returned: "Returned" } as const;

/**
 * The office's inventory (Jordan, Dec 30 2026): what we have, what jobs have
 * reserved, what's out on a job, every job's pick list, and anything the
 * pick page flagged. On hand is the sum of the ledger, never typed over: a count
 * writes the difference.
 */
export default async function InventoryPage() {
  if (!isSupabaseConfigured || !isSupabaseAdminConfigured) return <SetupRequiredNotice />;
  const profile = await getCurrentProfile();
  if (!profile?.roles.includes("admin")) redirect("/me");

  const data = await loadInventoryOverview(profile.organization_id);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">Inventory</h1>
        <p className="text-sm text-muted-foreground">What we have, what each job has reserved, and what&apos;s out on a job.</p>
      </div>

      {!data ? (
        <p className="rounded-lg border border-amber-400 bg-amber-50 p-4 text-sm">
          The inventory tables aren&apos;t in the database yet. Paste inventory/0414-inventory-paste.sql into the Supabase SQL editor.
        </p>
      ) : (
        <>
          {(data.problems.length > 0 || data.notBack.length > 0) && (
            <section className="flex flex-col gap-2 rounded-xl border-2 border-red-600 bg-red-50 p-4 text-red-950">
              <h2 className="text-sm font-bold uppercase tracking-wider">Needs you</h2>
              {data.problems.map((p) => (
                <p key={`${p.jobId}-${p.lineKey}`} className="text-sm">
                  <span className="font-semibold">
                    Job #{p.jobNumber ?? "?"} {p.lineKey} {p.label}:
                  </span>{" "}
                  {p.issue}
                  <ClearProblemButton jobId={p.jobId} lineKey={p.lineKey} />
                </p>
              ))}
              {data.notBack.map((p) => (
                <p key={`nb-${p.jobId}-${p.lineKey}`} className="text-sm">
                  <span className="font-semibold">
                    Job #{p.jobNumber ?? "?"} {p.lineKey} {p.label}:
                  </span>{" "}
                  {p.issue}
                </p>
              ))}
            </section>
          )}

          <CreatePickList catalog={data.items.map((i) => ({ name: i.name, kind: i.kind }))} groups={TOOL_GROUPS} />

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Pick lists</h2>
            {data.picks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No job has a pick list yet.</p>
            ) : (
              <div className="overflow-hidden rounded-xl border">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-left">
                    <tr>
                      <th className="px-3 py-2">Job</th>
                      <th className="px-3 py-2">Work day</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">On pallet</th>
                      <th className="px-3 py-2">Returned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.picks.map((p) => (
                      <tr key={p.jobId} className="border-t">
                        <td className="px-3 py-2">
                          <Link href={inventoryPickPath(p.jobId)} className="font-medium text-teal-700 underline">
                            #{p.jobNumber ?? "?"} {p.clientName}
                          </Link>
                        </td>
                        <td className="px-3 py-2">{p.workDate ?? "Not set"}</td>
                        <td className="px-3 py-2">{STATUS[p.status]}</td>
                        <td className="px-3 py-2">
                          {p.onPallet} of {p.lines}
                        </td>
                        <td className="px-3 py-2">
                          {p.returned} of {p.lines}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Items</h2>
            <p className="text-xs text-muted-foreground">
              Available = on hand minus what open jobs have reserved. &quot;Not counted&quot; until someone counts the shelf. Shelf labels look like A1-2
              (rack A, shelf 1, bin 2).
            </p>
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted text-left">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2">Group</th>
                    <th className="px-3 py-2">Shelf</th>
                    <th className="px-3 py-2">On hand</th>
                    <th className="px-3 py-2">Reserved</th>
                    <th className="px-3 py-2">Available</th>
                    <th className="px-3 py-2">Out on jobs</th>
                    <th className="px-3 py-2">Count / receive</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((i) => (
                    <InventoryItemRow key={i.id} item={i} groupName={i.toolGroup ? TOOL_GROUPS[i.toolGroup] ?? i.toolGroup : null} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
