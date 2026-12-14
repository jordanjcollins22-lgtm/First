"use client";

import { useEffect, useState } from "react";
import { Gift, Snowflake, Timer } from "lucide-react";

import { FREE_SALTING_VALUE_CENTS, SAME_DAY_PERCENT } from "@/lib/same-day-offer";

const money = (cents: number) =>
  `$${(Math.round(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: Math.round(cents) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const pad = (n: number) => String(n).padStart(2, "0");

/** Hours, minutes and seconds left, or null before the clock starts in the browser. */
export function useLeft(ends: number): { h: number; m: number; s: number; over: boolean } | null {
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
  if (now == null) return null;
  const left = Math.max(0, Math.floor((ends - now) / 1000));
  return { h: Math.floor(left / 3600), m: Math.floor((left % 3600) / 60), s: left % 60, over: left === 0 };
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-[3.5rem] flex-col items-center rounded-lg bg-white/10 px-2 py-1.5 ring-1 ring-white/20">
      <span className="font-mono text-2xl font-bold tabular-nums leading-none">{value}</span>
      <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-white/70">{label}</span>
    </div>
  );
}

/**
 * The same-day offer, counting down to midnight Eastern. Gone once the time
 * is up, so the page reads at the full price from then on; the server makes
 * the same call when they accept, so a page left open past midnight cannot
 * take the 10%.
 *
 * mode "offer": the card right above the price, before they accept.
 * mode "kept": on the pay page, once accepted with the offer.
 * mode "strip": one line at the top of the proposal, tapping down to the price.
 * mode "inline": a short block inside the price box, with today's price.
 */
export function SameDayBanner({
  endsAt,
  todayCents,
  fullCents,
  mode = "offer",
  salting = true,
}: {
  endsAt: string;
  /** What they pay today with the 10% off. */
  todayCents: number | null;
  /** The price without it. */
  fullCents: number | null;
  mode?: "offer" | "kept" | "strip" | "inline";
  /** False on a proposal with the free salting switched off: the 10% only. */
  salting?: boolean;
}) {
  const left = useLeft(Date.parse(endsAt));
  if (left?.over) return null;
  const clock = left ? `${left.h}:${pad(left.m)}:${pad(left.s)}` : "";
  const saveCents = todayCents != null && fullCents != null ? fullCents - todayCents : null;

  if (mode === "inline") {
    return (
      <div id="same-day-offer" className="mt-3 w-full scroll-mt-4 rounded-xl bg-amber-50 px-3 py-2.5 text-left text-emerald-950 ring-1 ring-amber-300">
        <div className="flex items-center justify-between gap-2">
          <p className="text-base font-bold">
            {todayCents != null ? `${money(todayCents)} if you book today` : `Book today: ${SAME_DAY_PERCENT}% off`}
          </p>
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 font-mono text-xs font-bold tabular-nums">
            <Timer className="h-3.5 w-3.5" />
            {clock || "Today"}
          </span>
        </div>
        <p className="mt-0.5 text-sm text-emerald-900/80">
          {SAME_DAY_PERCENT}% off{saveCents != null && saveCents > 0 ? ` (you save ${money(saveCents)})` : ""}{salting ? " plus a free salting this winter" : ""}. Accept and pay online by
          midnight.
        </p>
      </div>
    );
  }

  if (mode === "strip") {
    return (
      <a
        href="#same-day-offer"
        className="flex items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-emerald-800 to-teal-700 px-4 py-2.5 text-white shadow-md"
      >
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Gift className="h-4 w-4 shrink-0 text-amber-300" />
          Book today: {SAME_DAY_PERCENT}% off{salting ? " + free salting" : ""}
        </span>
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-emerald-950">
          <Timer className="h-3.5 w-3.5" />
          {clock || "Today"}
        </span>
      </a>
    );
  }

  return (
    <div id="same-day-offer" className="scroll-mt-4 overflow-hidden rounded-2xl shadow-lg ring-1 ring-emerald-900/10">
      {/* The clock, on the brand green. */}
      <div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 px-4 pb-4 pt-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-amber-300">
            <Gift className="h-4 w-4" />
            {mode === "offer" ? "Book-today bonus" : "Your book-today price"}
          </p>
          <p className="text-xs font-medium text-white/80">Ends at midnight</p>
        </div>
        <p className="mt-2 text-xl font-bold leading-snug">
          {mode === "offer"
            ? `Book today and save ${SAME_DAY_PERCENT}%${salting ? ", plus a free salting" : ""}.`
            : `Pay before midnight to keep your ${SAME_DAY_PERCENT}% off${salting ? " and free salting" : ""}.`}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <Tile value={left ? String(left.h) : "--"} label="Hours" />
          <span className="text-xl font-bold text-white/60">:</span>
          <Tile value={left ? pad(left.m) : "--"} label="Min" />
          <span className="text-xl font-bold text-white/60">:</span>
          <Tile value={left ? pad(left.s) : "--"} label="Sec" />
        </div>
      </div>

      {/* What it's worth to them. */}
      <div className="flex flex-col gap-3 bg-gradient-to-b from-amber-50 to-white px-4 py-4 text-emerald-950">
        {todayCents != null && fullCents != null && saveCents != null && saveCents > 0 && (
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900/60">Today only</p>
              <p className="text-4xl font-extrabold leading-none text-emerald-800">{money(todayCents)}</p>
              <p className="mt-1 text-sm text-emerald-900/60">
                <span className="line-through">{money(fullCents)}</span> after midnight
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-amber-400 px-3 py-1 text-sm font-bold text-emerald-950 shadow-sm">You save {money(saveCents)}</span>
          </div>
        )}
        {salting && (
        <div className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-emerald-900/10">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700">
            <Snowflake className="h-5 w-5" />
          </span>
          <p className="text-sm leading-snug">
            <span className="font-semibold">Plus a free salting this winter.</span> We salt your driveway and walks when the snow comes, worth up to{" "}
            {money(FREE_SALTING_VALUE_CENTS)}.
          </p>
        </div>
        )}
        <p className="text-xs text-emerald-900/60">
          Accept and pay online today by card, Apple Pay, Google Pay or bank. At midnight it goes back to the full price.
        </p>
      </div>
    </div>
  );
}
