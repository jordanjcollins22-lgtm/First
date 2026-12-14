"use client";

import { useMemo, useState, useTransition } from "react";
import { startDetailCheckout } from "@/lib/actions/public-detail-actions";
import {
  cancellationLines,
  discountLabel,
  money,
  pricePicks,
  shortMoney,
  totalCents,
  type DetailQuote,
} from "@/lib/detail-quotes";
import {
  ApexHeader,
  Check,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
  VehiclePhoto,
} from "@/components/detail/apex-ui";

/**
 * Apex Shine's quote for their client, in their black-and-gold look: the
 * vehicles, what the detail includes, add-ons ticked per vehicle, and one
 * button to pay.
 */
export function DetailQuoteView({
  quote,
  preview,
  embedded = false,
}: {
  quote: DetailQuote;
  preview: boolean;
  /** Inside the partner's preview screen, which has its own buttons. */
  embedded?: boolean;
}) {
  const paidCents =
    quote.status === "paid" ? (quote.amountPaidCents ?? 0) : null;
  const many = quote.vehicles.length > 1;
  const [picks, setPicks] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const priced = useMemo(() => pricePicks(quote, picks), [quote, picks]);
  const total = totalCents(quote, priced);
  const baseLabel = `${quote.serviceTitle}${many ? ` (${quote.vehicles.length} Vehicles)` : ""}`;

  function toggle(pick: string) {
    setPicks((cur) =>
      cur.includes(pick) ? cur.filter((p) => p !== pick) : [...cur, pick],
    );
  }

  function pay() {
    setError(null);
    if (preview) {
      setError(
        "Preview only. This link takes payments once the pricing is approved.",
      );
      return;
    }
    start(async () => {
      const res = await startDetailCheckout({ slug: quote.slug, picks });
      if (res.ok) window.location.href = res.url;
      else setError(res.message);
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-32 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <ApexHeader right="QUOTE" />

        {preview && !embedded && (
          <div
            className="mt-3 rounded-lg border border-dashed px-3 py-2 text-center text-sm"
            style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
          >
            Preview: this is what the client will see. Payments are off until
            the pricing is approved.
          </div>
        )}

        {paidCents != null && (
          <Panel className="mt-4 text-center">
            <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
              Paid. Thank you!
            </div>
            <p className="mt-1 text-sm text-white/85">
              We received {money(paidCents)}.
              {quote.serviceDate
                ? ` You're booked for ${quote.serviceDate}.`
                : ""}{" "}
              We&apos;ll text you to confirm the time, then we come to you.
            </p>
          </Panel>
        )}

        {/* Vehicles */}
        <div className="mt-4">
          <GoldTab>Vehicle information</GoldTab>
          <Panel className="rounded-tl-none">
            <div className="space-y-3">
              {quote.vehicles.map((v, i) => (
                <div key={v.key} className="flex items-center gap-3">
                  <VehiclePhoto vehicle={v} />
                  <div>
                    <div
                      className="text-xs font-bold uppercase"
                      style={{ color: GOLD_TEXT }}
                    >
                      Vehicle {i + 1}
                    </div>
                    <div className="text-xl font-bold">{v.name || v.type}</div>
                  </div>
                </div>
              ))}
            </div>
            <dl className="mt-4 divide-y divide-white/15 border-t border-white/15 text-sm">
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-white/80">Service date</dt>
                <dd className="text-right font-bold">
                  {quote.serviceDate || "TBD"}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-white/80">Location</dt>
                <dd className="text-right font-bold">
                  {quote.address || "Mobile Detail"}
                </dd>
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
              {many && (
                <div
                  className="text-right text-sm font-extrabold uppercase leading-tight"
                  style={{ color: GOLD_TEXT }}
                >
                  {quote.vehicles.length === 2
                    ? "Both"
                    : `All ${quote.vehicles.length}`}
                  <br />
                  vehicles
                </div>
              )}
            </div>
            {quote.serviceBlurb && (
              <p
                className="mt-3 rounded-lg px-3 py-2 text-sm font-medium text-black"
                style={{ background: GOLD }}
              >
                {quote.serviceBlurb}
              </p>
            )}
            {(quote.exterior.length > 0 || quote.interior.length > 0) && (
              <>
                <div
                  className="mt-3 text-sm font-extrabold uppercase"
                  style={{ color: GOLD_TEXT }}
                >
                  Includes:
                </div>
                <div className="mt-2 grid grid-cols-2 gap-4">
                  {(
                    [
                      ["Exterior", quote.exterior],
                      ["Interior", quote.interior],
                    ] as const
                  )
                    .filter(([, items]) => items.length > 0)
                    .map(([title, items]) => (
                      <div key={title}>
                        <div
                          className="mb-2 rounded px-2 py-1 text-sm font-extrabold uppercase text-black"
                          style={{ background: GOLD }}
                        >
                          {title}
                        </div>
                        <ul className="space-y-1.5 text-[13px]">
                          {items.map((item) => (
                            <li key={item} className="flex gap-1.5">
                              <Check />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </div>
              </>
            )}
          </Panel>
        </div>

        {/* Add-ons */}
        {quote.addOns.length > 0 && (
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
              <span className="text-white">
                – tap to add{many ? ", per vehicle" : ""}
              </span>
              )
            </div>
            <div className="mt-3 space-y-4">
              {quote.vehicles.map((v) => (
                <div key={v.key}>
                  {many && (
                    <div className="mb-1 text-sm font-bold">
                      {v.name || v.type}
                    </div>
                  )}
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
                            <span className="flex-1 text-[15px]">
                              {a.label}
                            </span>
                            <span className="font-semibold">
                              {shortMoney(a.cents)}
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
        )}

        {/* Summary */}
        <div className="mt-5">
          <GoldTab>Quote summary</GoldTab>
          <Panel className="rounded-tl-none">
            <div className="flex justify-between gap-3 text-[15px]">
              <span>{baseLabel}</span>
              <span className="font-bold">
                {money(
                  quote.discount ? quote.discount.beforeCents : quote.baseCents,
                )}
              </span>
            </div>
            {quote.discount && (
              <div className="mt-1.5 flex justify-between gap-3 text-sm font-bold text-green-400">
                <span>
                  {quote.discount.label} ({discountLabel(quote.discount)})
                </span>
                <span>−{money(quote.discount.cents)}</span>
              </div>
            )}
            {priced.map((p) => (
              <div
                key={`${p.vehicle.key}:${p.addOn.key}`}
                className="mt-1.5 flex justify-between gap-3 text-sm text-white/85"
              >
                <span>
                  {p.addOn.label}
                  {many ? ` (${p.vehicle.name || p.vehicle.type})` : ""}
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
                {money(paidCents ?? total)}
              </span>
            </div>
            {quote.completionTime && (
              <div className="mt-2 border-t border-white/20 pt-2 text-sm text-white/85">
                ⏱ Estimated Completion Time: {quote.completionTime}
              </div>
            )}
          </Panel>
        </div>

        {quote.notes.length > 0 && (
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
        )}
        <Panel className="mt-5">
          <div
            className="text-lg font-black uppercase"
            style={{ color: GOLD_TEXT }}
          >
            Cancellation policy
          </div>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm marker:text-[#e9bf4f]">
            {cancellationLines(quote.cancellation).map((l) => (
              <li key={l}>{l}</li>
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
              quote.serviceDate
                ? `We confirm your time on ${quote.serviceDate}`
                : "We text you to set a date and time",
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
        {paidCents == null && !embedded && (
          <div
            className="fixed inset-x-0 bottom-0 z-10 border-t bg-black/95 px-3 py-3 backdrop-blur"
            style={{ borderColor: GOLD_TEXT }}
          >
            <p className="mx-auto mb-2 max-w-xl text-center text-[11px] text-white/60">
              By paying you agree to our cancellation policy above.
            </p>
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
