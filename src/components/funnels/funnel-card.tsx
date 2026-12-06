import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import type { Chain } from "@/lib/funnel-report";

function minutesText(m: number | null): string | null {
  if (m == null) return null;
  if (m < 1) return "under a minute";
  if (m < 90) return `${Math.round(m)} min`;
  if (m < 48 * 60) return `${Math.round(m / 60)} hr`;
  return `${Math.round(m / 1440)} days`;
}

/**
 * One funnel, page by page: a bar for how many reached each page against
 * everyone who started, how many went on and how many stopped. The page that
 * lost the most people is marked. Tap a page for the rest.
 */
export function FunnelCard({
  title,
  blurb,
  chain,
  extra,
  pageExtra,
}: {
  title: string;
  blurb: string;
  chain: Chain;
  /** Under the pages: a breakdown, such as where people came from. */
  extra?: ReactNode;
  /** More inside a page's dropdown, by page id. */
  pageExtra?: Record<string, ReactNode>;
}) {
  return (
    <Card className="mb-4 p-4">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="text-sm text-muted-foreground">
          {chain.finished} of {chain.started}
        </span>
      </div>
      <p className="mb-3 text-sm text-muted-foreground">{blurb}</p>
      {chain.started === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody yet in this period.</p>
      ) : (
        <ol className="space-y-1.5">
          {chain.rows.map((row, i) => {
            const worst = row.page.id === chain.worstPageId;
            const last = i === chain.rows.length - 1;
            const time = minutesText(row.medianMinutes);
            return (
              <li key={row.page.id}>
                <details className={`group rounded-xl border ${worst ? "border-red-400 bg-red-50/60 dark:bg-red-950/30" : "border-border bg-card"}`}>
                  <summary className="cursor-pointer list-none px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium">
                        {i + 1}. {row.page.name}
                      </span>
                      <span className="tabular-nums">{row.reached}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full ${worst ? "bg-red-500" : "bg-emerald-600"}`}
                        style={{ width: `${Math.max(row.reached > 0 ? 3 : 0, row.ofStartPct ?? 0)}%` }}
                      />
                    </div>
                    {!last && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        {row.wentOnPct ?? 0}% went on · {row.stopped} stopped here
                        {worst && <span className="ml-1 font-semibold text-red-600">· most people stop here</span>}
                      </div>
                    )}
                  </summary>
                  <div className="space-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                    <p>{row.page.what}</p>
                    <p>{row.ofStartPct ?? 0}% of everyone who started got here.</p>
                    {time && <p>Typical time before the next page: {time}.</p>}
                    {pageExtra?.[row.page.id]}
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
      {extra}
    </Card>
  );
}

/** A small table: one line per group with its counts. */
export function GroupTable({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: string[];
  rows: { label: string; values: number[] }[];
}) {
  if (rows.length === 0) return null;
  return (
    <details className="mt-3 rounded-xl border border-border">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{title}</summary>
      <div className="overflow-x-auto px-3 pb-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-2 font-normal" />
              {columns.map((c) => (
                <th key={c} className="py-1 pl-2 text-right font-normal">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <td className="py-1 pr-2">{r.label}</td>
                {r.values.map((v, i) => (
                  <td key={i} className="py-1 pl-2 text-right tabular-nums">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
