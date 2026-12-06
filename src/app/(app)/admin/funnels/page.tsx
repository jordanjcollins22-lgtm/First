import Link from "next/link";
import { redirect } from "next/navigation";

import { FunnelCard, GroupTable } from "@/components/funnels/funnel-card";
import { SetupRequiredNotice } from "@/components/setup-required-notice";
import { isSupabaseConfigured } from "@/lib/env";
import { getFunnelReport } from "@/lib/data/funnel-report";
import { getCurrentProfile } from "@/lib/data/team";
import { canSeeJobMoney } from "@/lib/roles";

export const dynamic = "force-dynamic";

const RANGES = [
  { key: "7", label: "7 days", days: 7 },
  { key: "30", label: "30 days", days: 30 },
  { key: "90", label: "90 days", days: 90 },
  { key: "all", label: "All time", days: null },
] as const;

/**
 * Every booking funnel, page by page: where people arrive, how many go on
 * and the page where most of them stop. Owner and account manager only.
 */
export default async function FunnelsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!isSupabaseConfigured) return <SetupRequiredNotice />;
  const profile = await getCurrentProfile();
  if (!profile || !canSeeJobMoney(profile.roles)) redirect("/me");

  const { days } = await searchParams;
  const range = RANGES.find((r) => r.key === days) ?? RANGES[1];
  const report = await getFunnelReport(profile.organization_id, range.days);
  const p = report.proposals;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-2xl font-bold">Funnels</h1>
      <p className="mb-3 text-sm text-muted-foreground">Each page of every booking funnel, and where people stop. Tap a page for more.</p>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Period">
        {RANGES.map((r) => (
          <Link
            key={r.key}
            href={`/admin/funnels?days=${r.key}`}
            className={`rounded-full border px-3 py-1 text-sm ${r.key === range.key ? "border-emerald-700 bg-emerald-700 text-white" : "border-border"}`}
          >
            {r.label}
          </Link>
        ))}
      </nav>

      <FunnelCard
        title="Booking page"
        blurb="app.jslandscapingmd.com/book, from the address to paying."
        chain={report.booking}
        extra={
          <GroupTable
            title="Where they came from"
            columns={["Opened", "Leads", "Paid"]}
            rows={report.bookingSources.map((s) => ({ label: s.label, values: [s.opened, s.leads, s.paid] }))}
          />
        }
      />

      <FunnelCard
        title="Links we sent"
        blurb="Comments, posts, texts and affiliate links, from sent to paid."
        chain={report.links.chain}
        extra={
          <>
            <GroupTable
              title="By who sent it"
              columns={["Links", "Clicked", "Leads", "Paid"]}
              rows={report.links.bySender.map((g) => ({ label: g.label, values: [g.links, g.clicked, g.leads, g.paid] }))}
            />
            <GroupTable
              title="By where it went"
              columns={["Links", "Clicked", "Leads", "Paid"]}
              rows={report.links.byKind.map((g) => ({ label: g.label, values: [g.links, g.clicked, g.leads, g.paid] }))}
            />
          </>
        }
      />

      <FunnelCard
        title="Proposals"
        blurb="The proposal link, from sent to paid."
        chain={p.chain}
        pageExtra={{
          opened:
            p.sections.length > 0 ? (
              <div className="pt-1">
                <p className="font-medium text-foreground">How far down they read</p>
                <ul className="mt-1 space-y-0.5">
                  {p.sections.map((s) => (
                    <li key={s.id} className="flex justify-between gap-2">
                      <span>{s.name}</span>
                      <span className="tabular-nums">
                        {s.pctOfOpened ?? 0}%{s.medianSeconds != null ? ` · ${Math.round(s.medianSeconds)}s` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          accepted: p.declined > 0 ? <p>Said no: {p.declined}.</p> : null,
        }}
      />

      <FunnelCard
        title="Estimate links we sent"
        blurb="Map links the team sent to a client, from opening to paying."
        chain={report.estimateLinks}
      />

      <p className="mt-6 text-xs text-muted-foreground">
        Facebook ad forms and HighLevel forms aren&apos;t counted here yet: their numbers stay in Meta and HighLevel.
      </p>
    </div>
  );
}
