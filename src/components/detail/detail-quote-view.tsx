"use client";

import { useMemo, useState, useTransition } from "react";
import { startDetailCheckout } from "@/lib/actions/public-detail-actions";
import {
  money,
  pricePicks,
  totalCents,
  type DetailQuote,
} from "@/lib/detail-quotes";

/**
 * Apex Shine's quote, in their black-and-gold look: the vehicles, what the
 * detail includes, add-ons ticked per vehicle, and one button to pay.
 */

const GOLD =
  "linear-gradient(135deg, #fbe38e 0%, #e2b33c 40%, #b8860b 70%, #f5d77a 100%)";
const GOLD_TEXT = "#e9bf4f";

function GoldTab({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="inline-block px-4 py-1.5 text-[15px] font-extrabold uppercase tracking-wide text-black"
      style={{
        background: GOLD,
        clipPath: "polygon(0 0, 92% 0, 100% 100%, 0 100%)",
        paddingRight: "2rem",
      }}
    >
      {children}
    </div>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border p-4 ${className}`}
      style={{
        borderColor: GOLD_TEXT,
        background: "linear-gradient(180deg, #0d0d0d 0%, #050505 100%)",
        boxShadow: "0 0 18px rgba(233,191,79,0.12)",
      }}
    >
      {children}
    </section>
  );
}

function Check() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="mt-0.5 h-4 w-4 shrink-0"
      fill="none"
      stroke={GOLD_TEXT}
      strokeWidth="3"
    >
      <path d="M4 10.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DetailQuoteView({
  quote,
  paidCents,
}: {
  quote: DetailQuote;
  paidCents: number | null;
}) {
  const [picks, setPicks] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const priced = useMemo(() => pricePicks(quote, picks), [quote, picks]);
  const total = totalCents(quote, priced);

  function toggle(pick: string) {
    setPicks((cur) =>
      cur.includes(pick) ? cur.filter((p) => p !== pick) : [...cur, pick],
    );
  }

  function pay() {
    setError(null);
    start(async () => {
      const res = await startDetailCheckout({ slug: quote.slug, picks });
      if (res.ok) window.location.href = res.url;
      else setError(res.message);
    });
  }

  return (
    <div
      className="min-h-screen w-full bg-black"
      style={{ background: "#000" }}
    >
      <main
        className="mx-auto w-full max-w-xl px-3 pb-32 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        {/* Header */}
        <header
          className="flex items-center gap-3 border-b pb-4"
          style={{ borderColor: GOLD_TEXT }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/detail/apex-shine-logo.jpg"
            alt="Apex Shine"
            className="h-16 w-16 rounded-full"
          />
          <div className="min-w-0">
            <div
              className="text-2xl font-black italic leading-none tracking-tight"
              style={{ color: GOLD_TEXT }}
            >
              APEX SHINE
            </div>
            <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.3em] text-white/90">
              Mobile Detailing
            </div>
          </div>
          <div className="ml-auto shrink-0 text-right">
            <div className="text-base font-black italic leading-tight">
              DETAILING
              <br />
              <span className="text-xl" style={{ color: GOLD_TEXT }}>
                QUOTE
              </span>
            </div>
            <div className="mt-1 text-[9px] uppercase tracking-[0.2em] text-white/80">
              Cleaner cars. Anywhere.
            </div>
          </div>
        </header>
        <div className="mt-2 grid grid-cols-3 text-center text-[11px] font-semibold uppercase text-white/90">
          <span>Premium products</span>
          <span>Professional results</span>
          <span>We come to you</span>
        </div>

        {paidCents != null && (
          <Panel className="mt-4 text-center">
            <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
              Paid. Thank you!
            </div>
            <p className="mt-1 text-sm text-white/85">
              We received {money(paidCents)}. You&apos;re booked for{" "}
              {quote.serviceDate}. We&apos;ll text you to confirm the time, then
              we come to you.
            </p>
          </Panel>
        )}

        {/* Vehicles */}
        <div className="mt-4">
          <GoldTab>Vehicle information</GoldTab>
          <Panel className="mt-0 rounded-tl-none">
            <div className="space-y-3">
              {quote.vehicles.map((v) => (
                <div key={v.key} className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={v.photo}
                    alt={v.name}
                    className="h-20 w-32 shrink-0 rounded-lg border object-cover"
                    style={{ borderColor: GOLD_TEXT }}
                  />
                  <div>
                    <div
                      className="text-xs font-bold uppercase"
                      style={{ color: GOLD_TEXT }}
                    >
                      {v.tag}
                    </div>
                    <div className="text-xl font-bold">{v.name}</div>
                  </div>
                </div>
              ))}
            </div>
            <dl className="mt-4 divide-y divide-white/15 border-t border-white/15 text-sm">
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-white/80">Service date</dt>
                <dd className="text-right font-bold">{quote.serviceDate}</dd>
              </div>
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-white/80">Location</dt>
                <dd className="text-right font-bold">{quote.location}</dd>
              </div>
            </dl>
          </Panel>
        </div>

        {/* Service */}
        <div className="mt-5">
          <GoldTab>Service selection</GoldTab>
          <Panel className="rounded-tl-none">
            <div
              className="flex items-center gap-3 rounded-xl border p-3"
              style={{ borderColor: GOLD_TEXT }}
            >
              <span className="text-3xl" style={{ color: GOLD_TEXT }}>
                ★
              </span>
              <div className="flex-1">
                <div className="text-xl font-black uppercase leading-tight">
                  {quote.serviceTitle}
                </div>
                <div className="text-sm font-semibold uppercase text-white/85">
                  {quote.serviceSubtitle}
                </div>
              </div>
              <div
                className="text-right text-sm font-extrabold uppercase leading-tight"
                style={{ color: GOLD_TEXT }}
              >
                Both
                <br />
                vehicles
              </div>
            </div>
            <p
              className="mt-3 rounded-lg px-3 py-2 text-sm font-medium text-black"
              style={{ background: GOLD }}
            >
              {quote.serviceBlurb}
            </p>
            <div
              className="mt-3 text-sm font-extrabold uppercase"
              style={{ color: GOLD_TEXT }}
            >
              Includes:
            </div>
            <div className="mt-2 grid grid-cols-2 gap-4">
              {[
                ["Exterior", quote.exterior],
                ["Interior", quote.interior],
              ].map(([title, items]) => (
                <div key={title as string}>
                  <div
                    className="mb-2 rounded px-2 py-1 text-sm font-extrabold uppercase text-black"
                    style={{ background: GOLD }}
                  >
                    {title as string}
                  </div>
                  <ul className="space-y-1.5 text-[13px]">
                    {(items as string[]).map((item) => (
                      <li key={item} className="flex gap-1.5">
                        <Check />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        {/* Add-ons */}
        <Panel className="mt-5">
          <div
            className="text-xl font-black uppercase"
            style={{ color: GOLD_TEXT }}
          >
            Additional services
          </div>
          <div
            className="text-sm font-semibold uppercase"
            style={{ color: GOLD_TEXT }}
          >
            (Optional{" "}
            <span className="text-white">– tap to add, per vehicle</span>)
          </div>
          <div className="mt-3 space-y-4">
            {quote.vehicles.map((v) => (
              <div key={v.key}>
                <div className="mb-1 text-sm font-bold">{v.name}</div>
                <ul className="divide-y divide-white/10">
                  {quote.addOns.map((a) => {
                    const pick = `${v.key}:${a.key}`;
                    const on = picks.includes(pick);
                    return (
                      <li key={pick}>
                        <button
                          type="button"
                          disabled={paidCents != null}
                          onClick={() => toggle(pick)}
                          className="flex w-full items-center gap-3 py-2.5 text-left"
                          aria-pressed={on}
                        >
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded border-2 text-sm font-black text-black"
                            style={{
                              borderColor: GOLD_TEXT,
                              background: on ? GOLD : "transparent",
                            }}
                          >
                            {on ? "✓" : ""}
                          </span>
                          <span className="flex-1 text-[15px]">{a.label}</span>
                          <span className="font-semibold">
                            {money(a.cents).replace(".00", "")}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Panel>

        {/* Summary */}
        <div className="mt-5">
          <GoldTab>Quote summary</GoldTab>
          <Panel className="rounded-tl-none">
            <div className="flex justify-between gap-3 text-[15px]">
              <span>{quote.baseLabel}</span>
              <span className="font-bold">{money(quote.baseCents)}</span>
            </div>
            {priced.map((p) => (
              <div
                key={`${p.vehicle.key}:${p.addOn.key}`}
                className="mt-1.5 flex justify-between gap-3 text-sm text-white/85"
              >
                <span>
                  {p.addOn.label} ({p.vehicle.name})
                </span>
                <span>{money(p.addOn.cents)}</span>
              </div>
            ))}
            <div className="mt-3 flex items-end justify-between border-t border-white/20 pt-3">
              <span className="text-2xl font-black">Total Due</span>
              <span
                className="text-3xl font-black"
                style={{ color: GOLD_TEXT }}
              >
                {money(total)}
              </span>
            </div>
            <div className="mt-2 border-t border-white/20 pt-2 text-sm text-white/85">
              ⏱ Estimated Completion Time: {quote.completionTime}
            </div>
          </Panel>
        </div>

        {/* Notes + next steps */}
        <Panel className="mt-5">
          <div
            className="text-lg font-black uppercase"
            style={{ color: GOLD_TEXT }}
          >
            Condition notes
          </div>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm marker:text-[#e9bf4f]">
            {quote.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Panel>
        <Panel className="mt-5">
          <div
            className="text-lg font-black uppercase"
            style={{ color: GOLD_TEXT }}
          >
            Next steps
          </div>
          <ol className="mt-3 space-y-3">
            {[
              "Approve and pay this quote below",
              `We confirm your time on ${quote.serviceDate}`,
              "We come to you and handle the rest!",
            ].map((s, i) => (
              <li key={s} className="flex items-center gap-3">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg font-black text-black"
                  style={{ background: GOLD }}
                >
                  {i + 1}
                </span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
        </Panel>

        {/* Pinned pay bar */}
        {paidCents == null && (
          <div
            className="fixed inset-x-0 bottom-0 z-10 border-t bg-black/95 px-3 py-3 backdrop-blur"
            style={{ borderColor: GOLD_TEXT }}
          >
            <div className="mx-auto flex max-w-xl items-center gap-3">
              <div className="leading-tight">
                <div className="text-xs uppercase text-white/70">Total due</div>
                <div
                  className="text-2xl font-black"
                  style={{ color: GOLD_TEXT }}
                >
                  {money(total)}
                </div>
              </div>
              <button
                type="button"
                onClick={pay}
                disabled={pending}
                className="ml-auto flex-1 rounded-xl px-4 py-3.5 text-base font-black uppercase text-black disabled:opacity-60"
                style={{ background: GOLD }}
              >
                {pending ? "Opening…" : "Approve & pay"}
              </button>
            </div>
            {error && (
              <p className="mx-auto mt-2 max-w-xl text-center text-sm text-red-400">
                {error}
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
