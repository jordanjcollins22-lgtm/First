"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createDetailQuote,
  logoutDetailPartner,
} from "@/lib/actions/public-detail-actions";
import {
  money,
  servicePnl,
  vehicleSummary,
  type DetailQuote,
} from "@/lib/detail-quotes";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  Panel,
} from "@/components/detail/apex-ui";

const STATUS: Record<DetailQuote["status"], { label: string; color: string }> =
  {
    draft: { label: "In progress: approve pricing", color: "#f59e0b" },
    sent: { label: "Link ready", color: GOLD_TEXT },
    paid: { label: "Paid", color: "#22c55e" },
  };

/** Apex's home screen: their quotes, newest first, and a New quote button. */
export function PartnerHome({
  partnerName,
  feeBps,
  quotes,
}: {
  partnerName: string;
  feeBps: number;
  quotes: DetailQuote[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const paid = quotes.filter((q) => q.status === "paid");
  const paidTotal = paid.reduce((s, q) => s + (q.amountPaidCents ?? 0), 0);

  function newQuote() {
    setError(null);
    start(async () => {
      const res = await createDetailQuote();
      if (res.ok) router.push(`/detail/partner/q/${res.id}`);
      else setError(res.message);
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-16 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <ApexHeader right="QUOTES" sub={partnerName} />
        <div className="mt-3 flex justify-between text-sm">
          <button
            type="button"
            onClick={async () => {
              await logoutDetailPartner();
              router.push("/detail/login");
            }}
            className="text-white/50 underline"
          >
            Log out
          </button>
          <Link
            href={`/detail/partner/settings`}
            style={{ color: GOLD_TEXT }}
          >
            ⚙ Settings: prices, add-ons, costs
          </Link>
        </div>

        <button
          type="button"
          onClick={newQuote}
          disabled={pending}
          className="mt-5 w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
          style={{ background: GOLD }}
        >
          {pending ? "Starting…" : "+ New quote"}
        </button>
        {error && (
          <p className="mt-2 text-center text-sm text-red-400">{error}</p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3 text-center">
          <Panel>
            <div className="text-xs uppercase text-white/70">Paid sales</div>
            <div className="text-xl font-black" style={{ color: GOLD_TEXT }}>
              {money(paidTotal)}
            </div>
          </Panel>
          <Panel>
            <div className="text-xs uppercase text-white/70">Quotes</div>
            <div className="text-xl font-black" style={{ color: GOLD_TEXT }}>
              {quotes.length}
            </div>
          </Panel>
        </div>

        <div className="mt-5 space-y-3">
          {quotes.length === 0 && (
            <p className="text-center text-white/70">
              No quotes yet. Tap New quote to write your first one.
            </p>
          )}
          {quotes.map((q) => {
            const pnl = servicePnl(q.baseCents, q.expenses, feeBps);
            const s = STATUS[q.status];
            return (
              <Link
                key={q.id}
                href={`/detail/partner/q/${q.id}`}
                className="block"
              >
                <Panel>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div
                        className="text-xs font-bold uppercase"
                        style={{ color: s.color }}
                      >
                        ● {s.label}
                      </div>
                      <div className="mt-1 truncate text-lg font-bold">
                        {q.clientName || q.address || "New quote"}
                      </div>
                      <div className="truncate text-sm text-white/75">
                        {[
                          q.address && q.clientName ? q.address : "",
                          q.serviceDate,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      <div className="truncate text-sm text-white/75">
                        {vehicleSummary(q.vehicles)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className="text-xl font-black"
                        style={{ color: GOLD_TEXT }}
                      >
                        {money(
                          q.status === "paid"
                            ? (q.amountPaidCents ?? 0)
                            : q.baseCents,
                        )}
                      </div>
                      {q.status !== "paid" && q.baseCents > 0 && (
                        <div
                          className={`text-xs font-semibold ${pnl.ok ? "text-green-400" : "text-red-400"}`}
                        >
                          You keep {Math.round(pnl.margin * 100)}%
                        </div>
                      )}
                    </div>
                  </div>
                </Panel>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
