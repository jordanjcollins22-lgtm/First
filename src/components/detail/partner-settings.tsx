"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveDetailSettings } from "@/lib/actions/public-detail-actions";
import {
  addOnPnl,
  cancellationLines,
  parseDollars,
  predictExpenses,
  servicePnl,
  settingsProblems,
  shortMoney,
  VEHICLE_TYPES,
  type DetailSettings,
  type VehicleType,
} from "@/lib/detail-quotes";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
} from "@/components/detail/apex-ui";

/**
 * Apex's price list, set once: what each kind of vehicle costs the client and
 * takes in hours, their labor rate, supplies and gas (which predict every
 * quote's expenses), and the add-on menu. Add-ons that don't keep 50% after
 * fees can't be saved.
 */

const dollars = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");
const toCents = (s: string) => parseDollars(s) ?? 0;
const input =
  "w-full rounded-lg border bg-black px-3 py-2.5 text-[15px] text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

function MoneyInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/60">
        $
      </span>
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${input} pl-6`}
        style={inputStyle}
      />
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="mb-1 block text-xs font-bold uppercase"
      style={{ color: GOLD_TEXT }}
    >
      {children}
    </span>
  );
}

type VRow = { price: string; hours: string };
type ARow = { key: string; label: string; price: string; cost: string };

export function PartnerSettings({
  partnerKey,
  settings,
  feeBps,
}: {
  partnerKey: string;
  settings: DetailSettings;
  feeBps: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{
    text: string;
    bad?: boolean;
  } | null>(null);

  const [serviceTitle, setServiceTitle] = useState(settings.serviceTitle);
  const [serviceSubtitle, setServiceSubtitle] = useState(
    settings.serviceSubtitle,
  );
  const [serviceBlurb, setServiceBlurb] = useState(settings.serviceBlurb);
  const [exterior, setExterior] = useState(settings.exterior.join("\n"));
  const [interior, setInterior] = useState(settings.interior.join("\n"));
  const [vehicles, setVehicles] = useState<Record<VehicleType, VRow>>(
    () =>
      Object.fromEntries(
        VEHICLE_TYPES.map((t) => [
          t,
          {
            price: dollars(settings.vehicles[t].priceCents),
            hours: String(settings.vehicles[t].hours),
          },
        ]),
      ) as Record<VehicleType, VRow>,
  );
  const [rate, setRate] = useState(dollars(settings.laborRateCents));
  const [supplies, setSupplies] = useState(
    dollars(settings.suppliesPerVehicleCents),
  );
  const [travel, setTravel] = useState(dollars(settings.travelCents));
  const [addOns, setAddOns] = useState<ARow[]>(
    settings.addOns.map((a) => ({
      key: a.key,
      label: a.label,
      price: dollars(a.cents),
      cost: dollars(a.costCents),
    })),
  );

  const [sameDayPct, setSameDayPct] = useState(String(settings.cancellation.sameDayPct));
  const [lateHours, setLateHours] = useState(String(settings.cancellation.lateHours));
  const [latePct, setLatePct] = useState(String(settings.cancellation.latePct));

  const current: DetailSettings = {
    serviceTitle,
    serviceSubtitle,
    serviceBlurb,
    exterior: exterior
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    interior: interior
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    vehicles: Object.fromEntries(
      VEHICLE_TYPES.map((t) => [
        t,
        {
          priceCents: toCents(vehicles[t].price),
          hours: Number(vehicles[t].hours) || 0,
        },
      ]),
    ) as DetailSettings["vehicles"],
    laborRateCents: toCents(rate),
    suppliesPerVehicleCents: toCents(supplies),
    travelCents: toCents(travel),
    addOns: addOns
      .map((a) => ({
        key: a.key,
        label: a.label.trim(),
        cents: toCents(a.price),
        costCents: toCents(a.cost),
      }))
      .filter((a) => a.label && a.cents > 0),
    cancellation: {
      sameDayPct: Math.min(100, Math.max(0, Number(sameDayPct) || 0)),
      lateHours: Math.min(168, Math.max(0, Number(lateHours) || 0)),
      latePct: Math.min(100, Math.max(0, Number(latePct) || 0)),
    },
  };
  const problems = settingsProblems(current, feeBps);

  function save() {
    setMessage(null);
    start(async () => {
      const res = await saveDetailSettings(partnerKey, current);
      setMessage(
        res.ok
          ? { text: "Saved. New quotes use these prices." }
          : { text: res.message, bad: true },
      );
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-40 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <Link
          href={`/detail/partner/${partnerKey}`}
          className="mb-3 inline-block text-sm"
          style={{ color: GOLD_TEXT }}
        >
          ← All quotes
        </Link>
        <ApexHeader right="SETTINGS" />

        <fieldset disabled={pending} className="contents">
          {/* Vehicle prices */}
          <div className="mt-5">
            <GoldTab>Prices by vehicle</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                What one vehicle of each kind costs for the{" "}
                {serviceTitle || "detail"}, and how long it takes you. &quot;You
                keep&quot; is for a job with just that one vehicle.
              </p>
              <div className="grid grid-cols-[4rem_1fr_4.5rem_3.5rem] gap-2 text-[10px] font-bold uppercase text-white/60">
                <span />
                <span>Price</span>
                <span>Tech hours</span>
                <span className="text-center">You keep</span>
              </div>
              {VEHICLE_TYPES.map((t) => {
                const one = [{ key: "x", name: "", type: t }];
                const pnl = servicePnl(
                  current.vehicles[t].priceCents,
                  predictExpenses(current, one),
                  feeBps,
                );
                return (
                  <div
                    key={t}
                    className="grid grid-cols-[4rem_1fr_4.5rem_3.5rem] items-center gap-2"
                  >
                    <span className="font-bold">{t}</span>
                    <MoneyInput
                      value={vehicles[t].price}
                      onChange={(v) =>
                        setVehicles({
                          ...vehicles,
                          [t]: { ...vehicles[t], price: v },
                        })
                      }
                    />
                    <input
                      inputMode="decimal"
                      className={input}
                      style={inputStyle}
                      value={vehicles[t].hours}
                      onChange={(e) =>
                        setVehicles({
                          ...vehicles,
                          [t]: { ...vehicles[t], hours: e.target.value },
                        })
                      }
                    />
                    <span
                      className={`text-center text-sm font-bold ${pnl.ok ? "text-green-400" : "text-amber-300"}`}
                    >
                      {Math.round(pnl.margin * 100)}%
                    </span>
                  </div>
                );
              })}
              <p className="text-xs text-white/50">
                If a job would keep under 50%, its quote raises the price just
                enough to get back to 50%.
              </p>
            </Panel>
          </div>

          {/* Costs */}
          <div className="mt-5">
            <GoldTab>Your costs</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                These fill in the expenses on every quote. You can still change
                them on any one quote.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  <Label>Technician pay /hr</Label>
                  <MoneyInput value={rate} onChange={setRate} />
                </label>
                <label>
                  <Label>Supplies/vehicle</Label>
                  <MoneyInput value={supplies} onChange={setSupplies} />
                </label>
                <label>
                  <Label>Gas per job</Label>
                  <MoneyInput value={travel} onChange={setTravel} />
                </label>
              </div>
            </Panel>
          </div>

          {/* Add-ons */}
          <div className="mt-5">
            <GoldTab>Add-ons (per vehicle)</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              {addOns.map((a, i) => {
                const p = addOnPnl(
                  {
                    key: a.key,
                    label: a.label,
                    cents: toCents(a.price),
                    costCents: toCents(a.cost),
                  },
                  feeBps,
                );
                return (
                  <div
                    key={a.key}
                    className="space-y-2 border-b border-white/10 pb-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        className={input}
                        style={inputStyle}
                        value={a.label}
                        placeholder="Add-on name"
                        onChange={(e) =>
                          setAddOns(
                            addOns.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAddOns(addOns.filter((_, j) => j !== i))
                        }
                        className="px-1 text-xl text-white/60"
                        aria-label="Remove add-on"
                      >
                        ×
                      </button>
                    </div>
                    <div className="grid grid-cols-[1fr_1fr_4.5rem] items-end gap-2">
                      <label>
                        <Label>Client pays</Label>
                        <MoneyInput
                          value={a.price}
                          onChange={(v) =>
                            setAddOns(
                              addOns.map((x, j) =>
                                j === i ? { ...x, price: v } : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        <Label>Your cost</Label>
                        <MoneyInput
                          value={a.cost}
                          onChange={(v) =>
                            setAddOns(
                              addOns.map((x, j) =>
                                j === i ? { ...x, cost: v } : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <div className="pb-2.5 text-center text-sm">
                        <div className="text-[10px] uppercase text-white/60">
                          You keep
                        </div>
                        <span
                          className={`font-bold ${p.ok ? "text-green-400" : "text-red-400"}`}
                        >
                          {Math.round(p.margin * 100)}%
                        </span>
                      </div>
                    </div>
                    {!p.ok && p.priceCents > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setAddOns(
                            addOns.map((x, j) =>
                              j === i
                                ? { ...x, price: dollars(p.priceFor50Cents) }
                                : x,
                            ),
                          )
                        }
                        className="text-xs text-red-300 underline"
                      >
                        Under 50%. Use {shortMoney(p.priceFor50Cents)}
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  setAddOns([
                    ...addOns,
                    {
                      key: `addon-${Date.now().toString(36)}`,
                      label: "",
                      price: "",
                      cost: "",
                    },
                  ])
                }
                className="w-full rounded-lg border border-dashed py-2.5 text-sm font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                + Add-on
              </button>
            </Panel>
          </div>

          {/* Cancellations */}
          <div className="mt-5">
            <GoldTab>Cancellations</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">Shown on every quote above the pay button. Charged as a percent of what they paid.</p>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  <Label>Same day %</Label>
                  <input inputMode="numeric" className={input} style={inputStyle} value={sameDayPct} onChange={(e) => setSameDayPct(e.target.value)} />
                </label>
                <label>
                  <Label>Notice (hrs)</Label>
                  <input inputMode="numeric" className={input} style={inputStyle} value={lateHours} onChange={(e) => setLateHours(e.target.value)} />
                </label>
                <label>
                  <Label>Late %</Label>
                  <input inputMode="numeric" className={input} style={inputStyle} value={latePct} onChange={(e) => setLatePct(e.target.value)} />
                </label>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-xs text-white/70">
                {cancellationLines(current.cancellation).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </Panel>
          </div>

          {/* What the client reads */}
          <div className="mt-5">
            <GoldTab>Service wording</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <Label>Service</Label>
                  <input
                    className={input}
                    style={inputStyle}
                    value={serviceTitle}
                    onChange={(e) => setServiceTitle(e.target.value)}
                  />
                </label>
                <label>
                  <Label>Subtitle</Label>
                  <input
                    className={input}
                    style={inputStyle}
                    value={serviceSubtitle}
                    onChange={(e) => setServiceSubtitle(e.target.value)}
                  />
                </label>
              </div>
              <label className="block">
                <Label>Description</Label>
                <textarea
                  className={input}
                  style={inputStyle}
                  rows={2}
                  value={serviceBlurb}
                  onChange={(e) => setServiceBlurb(e.target.value)}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <Label>Exterior includes</Label>
                  <textarea
                    className={`${input} text-sm`}
                    style={inputStyle}
                    rows={7}
                    value={exterior}
                    onChange={(e) => setExterior(e.target.value)}
                  />
                </label>
                <label>
                  <Label>Interior includes</Label>
                  <textarea
                    className={`${input} text-sm`}
                    style={inputStyle}
                    rows={7}
                    value={interior}
                    onChange={(e) => setInterior(e.target.value)}
                  />
                </label>
              </div>
              <p className="text-xs text-white/50">One item per line.</p>
            </Panel>
          </div>
        </fieldset>

        <div
          className="fixed inset-x-0 bottom-0 z-10 border-t bg-black/95 px-3 py-3 backdrop-blur"
          style={{ borderColor: GOLD_TEXT }}
        >
          <div className="mx-auto max-w-xl">
            {message && (
              <p
                className={`mb-2 text-center text-sm ${message.bad ? "text-red-400" : "text-green-400"}`}
              >
                {message.text}
              </p>
            )}
            {!message && problems.length > 0 && (
              <p className="mb-2 text-center text-xs text-red-300">
                {problems[0]}
              </p>
            )}
            <button
              type="button"
              onClick={save}
              disabled={pending || problems.length > 0}
              className="w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-40"
              style={{ background: GOLD }}
            >
              {pending ? "Saving…" : "Save settings"}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
