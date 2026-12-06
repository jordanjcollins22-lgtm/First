"use client";

import { useEffect, useState } from "react";
import { Snowflake, Timer } from "lucide-react";

import { countdown, FREE_SALTING_VALUE_CENTS, SAME_DAY_PERCENT } from "@/lib/same-day-offer";

const money = (cents: number) => `$${Math.round(cents / 100).toLocaleString()}`;

/**
 * The same-day offer, counting down to midnight Eastern. Gone once the time
 * is up, so the page reads at the full price from then on; the server makes
 * the same call when they accept, so a page left open past midnight cannot
 * take the 10%.
 *
 * mode "offer": on the proposal, before they accept.
 * mode "kept": on the pay page, once accepted with the offer.
 * mode "strip": one line at the top of the proposal.
 */
export function SameDayBanner({
  endsAt,
  todayCents,
  fullCents,
  mode = "offer",
}: {
  endsAt: string;
  /** What they pay today with the 10% off. */
  todayCents: number | null;
  /** The price without it. */
  fullCents: number | null;
  mode?: "offer" | "kept" | "strip";
}) {
  const ends = Date.parse(endsAt);
  // Rendered on the server first, so the first paint holds no ticking value
  // that would not match: the clock starts once the page is in the browser.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  if (now != null && now >= ends) return null;
  const left = now == null ? "" : countdown(ends, now);

  if (mode === "strip") {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-400 px-3 py-2 text-sm font-semibold text-amber-950">
        <span>Book today: {SAME_DAY_PERCENT}% off + a free salting</span>
        <span className="flex shrink-0 items-center gap-1 font-mono text-xs">
          <Timer className="h-3.5 w-3.5" />
          {left || "Ends midnight"}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/30 dark:text-amber-50">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-wide">{mode === "offer" ? "Book today bonus" : "Your book-today price"}</p>
        <p className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-400 px-2.5 py-1 font-mono text-xs font-bold text-amber-950" aria-live="off">
          <Timer className="h-3.5 w-3.5" />
          {left ? `Ends in ${left}` : "Ends at midnight"}
        </p>
      </div>
      <p className="text-lg font-bold leading-snug">
        {mode === "offer"
          ? `Accept and pay in full today: ${SAME_DAY_PERCENT}% off plus a free salting treatment this winter.`
          : `Pay before midnight to keep your ${SAME_DAY_PERCENT}% off and your free salting treatment.`}
      </p>
      {todayCents != null && fullCents != null && todayCents < fullCents && (
        <p className="text-sm">
          <span className="line-through opacity-70">{money(fullCents)}</span>{" "}
          <span className="text-xl font-bold">{money(todayCents)}</span> today
        </p>
      )}
      <p className="flex items-start gap-2 text-sm">
        <Snowflake className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          One free salting of your driveway and walks when the snow comes, worth up to {money(FREE_SALTING_VALUE_CENTS)}. Pay online
          today by card, Apple Pay, Google Pay or bank. At midnight it goes back to the full price.
        </span>
      </p>
    </div>
  );
}
