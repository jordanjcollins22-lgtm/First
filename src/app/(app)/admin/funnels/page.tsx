import Link from "next/link";
import { redirect } from "next/navigation";

import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/env";
import { getCurrentProfile } from "@/lib/data/team";
import { getLandingSummaries } from "@/lib/data/landing-steps";
import { SetupRequiredNotice } from "@/components/setup-required-notice";
import type { LandingSummary } from "@/lib/landing-steps";

/**
 * Where people leave the ad landing pages (Jordan 2026-12-23): the salting
 * and junk pages, screen by screen, and which ad each visit came from.
 * Counts start the day this was added; nothing before Dec 23 2026 exists.
 */
export const dynamic = "force-dynamic";

const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

export default async function FunnelsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!isSupabaseConfigured || !isSupabaseAdminConfigured) return <SetupRequiredNotice />;
  const profile = await getCurrentProfile();
  if (!profile?.roles.includes("admin")) redirect("/me");

  const { days: raw } = await searchParams;
  const days = RANGES.some((r) => String(r.days) === raw) ? Number(raw) : 7;
  const since = new Date();
  if (days === 1) since.setHours(0, 0, 0, 0);
  else since.setDate(since.getDate() - days);

  let pages: LandingSummary[] | null = null;
  try {
    pages = await getLandingSummaries(since);
  } catch (err) {
    console.error("Funnels page failed to load:", err);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">Funnels</h1>
        <p className="text-sm text-muted-foreground">Where people leave the pages our ads send them to.</p>
      </div>

      <nav className="flex gap-2">
        {RANGES.map((r) => (
          <Link
            key={r.days}
            href={`/admin/funnels?days=${r.days}`}
            className={`rounded-full border px-4 py-2 text-sm font-medium ${r.days === days ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
          >
            {r.label}
          </Link>
        ))}
      </nav>

      {!pages && <p className="text-sm text-destructive">Couldn&apos;t load the counts. Try again in a minute.</p>}
      {pages?.map((p) => <PageCard key={p.page} summary={p} />)}
    </div>
  );
}

function PageCard({ summary }: { summary: LandingSummary }) {
  const top = Math.max(1, summary.steps[0]?.reached ?? 0);
  return (
    <section className="rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{summary.name}</h2>
        <span className="text-sm text-muted-foreground">
          {summary.visits} {summary.visits === 1 ? "visit" : "visits"} · {summary.path}
        </span>
      </div>

      {summary.visits === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nobody has opened it in this window.</p>
      ) : (
        <>
          {summary.biggestDrop && (
            <p className="mt-2 text-sm">
              Most people leave after <b>{summary.biggestDrop.after.toLowerCase()}</b> ({summary.biggestDrop.lost} left there).
            </p>
          )}
          <ol className="mt-3 flex flex-col gap-2">
            {summary.steps.map((s) => (
              <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                <span className="text-sm">{s.label}</span>
                <span className="text-sm font-semibold tabular-nums">
                  {s.reached}
                  {s.pctOfPrevious !== null && <span className="ml-1 font-normal text-muted-foreground">({s.pctOfPrevious}%)</span>}
                </span>
                <div className="col-span-2 h-2.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(s.reached / top) * 100}%` }} />
                </div>
              </li>
            ))}
          </ol>

          <details className="mt-4">
            <summary className="cursor-pointer py-2 text-sm font-medium">By ad</summary>
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {summary.byAd.map((a) => (
                <li key={a.ad} className="flex justify-between gap-3">
                  <span>{a.ad}</span>
                  <span className="text-muted-foreground">
                    {a.visits} {a.visits === 1 ? "visit" : "visits"}, furthest: {a.furthest.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          </details>

          {summary.errors.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer py-2 text-sm font-medium">What stopped them</summary>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {summary.errors.map((e) => (
                  <li key={e.detail} className="flex justify-between gap-3">
                    <span>{e.detail}</span>
                    <span className="text-muted-foreground">{e.count}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
