"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";

const noop = () => () => {};
import { saveDetailSettings } from "@/lib/actions/public-detail-actions";
import {
  addOnPnl,
  affiliateCode,
  cancellationLines,
  monthlyOffer,
  parseDollars,
  predictExpenses,
  productUseCents,
  servicePnl,
  settingsProblems,
  shortMoney,
  timeLabel,
  VEHICLE_TYPES,
  WEEKDAYS,
  withCosts,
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
type URow = { productId: string; amount: string };
type ARow = {
  key: string;
  label: string;
  price: string;
  minutes: string;
  uses: URow[];
};
type PRow = {
  id: string;
  name: string;
  url: string;
  price: string;
  size: string;
  unit: string;
  perDetail: string;
};
type DRow = {
  key: string;
  label: string;
  kind: "percent" | "dollars";
  amount: string;
};
const numOr0 = (v: string) => Math.max(0, Number(v) || 0);

export function PartnerSettings({
  settings,
  feeBps,
  username = "",
}: {
  settings: DetailSettings;
  feeBps: number;
  /** The end of their public booking link. */
  username?: string;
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
  const [products, setProducts] = useState<PRow[]>(
    settings.products.map((p) => ({
      id: p.id,
      name: p.name,
      url: p.url,
      price: dollars(p.priceCents),
      size: String(p.size || ""),
      unit: p.unit,
      perDetail: String(p.perDetail || ""),
    })),
  );
  const [travel, setTravel] = useState(dollars(settings.travelCents));
  const [markup, setMarkup] = useState(String(settings.materialMarkupPct));
  const [addOns, setAddOns] = useState<ARow[]>(
    settings.addOns.map((a) => ({
      key: a.key,
      label: a.label,
      price: dollars(a.cents),
      minutes: String(a.minutes ?? 0),
      uses: (a.uses ?? []).map((u) => ({
        productId: u.productId,
        amount: String(u.amount),
      })),
    })),
  );

  const [discounts, setDiscounts] = useState<DRow[]>(
    settings.discounts.map((d) => ({
      key: d.key,
      label: d.label,
      kind: d.kind,
      amount: d.kind === "dollars" ? dollars(d.amount) : String(d.amount),
    })),
  );
  const [sameDayPct, setSameDayPct] = useState(
    String(settings.cancellation.sameDayPct),
  );
  const [lateHours, setLateHours] = useState(
    String(settings.cancellation.lateHours),
  );
  const [latePct, setLatePct] = useState(String(settings.cancellation.latePct));
  const [workDays, setWorkDays] = useState<number[]>(settings.booking.days);
  const [startTimes, setStartTimes] = useState<string[]>(
    settings.booking.times,
  );
  const [newTime, setNewTime] = useState("");
  const [notifyEmail, setNotifyEmail] = useState(settings.booking.notifyEmail);
  const [daysAhead, setDaysAhead] = useState(
    String(settings.booking.daysAhead),
  );
  const [planOn, setPlanOn] = useState(settings.monthly.enabled);
  const [planTitle, setPlanTitle] = useState(settings.monthly.title);
  const [planPct, setPlanPct] = useState(String(settings.monthly.pctOff));
  const [planIncludes, setPlanIncludes] = useState(
    settings.monthly.includes.join("\n"),
  );
  const [referOn, setReferOn] = useState(settings.referral.enabled);
  const [friendOff, setFriendOff] = useState(
    dollars(settings.referral.friendOffCents),
  );
  const [reward, setReward] = useState(dollars(settings.referral.rewardCents));
  const [affiliates, setAffiliates] = useState(settings.affiliates);
  const [affiliatePct, setAffiliatePct] = useState(
    String(settings.affiliatePct),
  );
  const [newAffiliate, setNewAffiliate] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "https://app.jslandscapingmd.com",
  );
  const bookUrl = `${origin}/detail/book/${username}`;
  async function copyLink(code: string | null) {
    const url = code ? `${bookUrl}?ref=${code}` : bookUrl;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code ?? "");
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }

  const current: DetailSettings = withCosts({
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
    suppliesPerVehicleCents: 0,
    products: products
      .map((p) => ({
        id: p.id,
        name: p.name.trim(),
        url: p.url.trim(),
        priceCents: toCents(p.price),
        size: numOr0(p.size),
        unit: p.unit.trim(),
        perDetail: numOr0(p.perDetail),
      }))
      .filter((p) => p.name),
    materialMarkupPct: Math.min(500, numOr0(markup)),
    travelCents: toCents(travel),
    addOns: addOns
      .map((a) => ({
        key: a.key,
        label: a.label.trim(),
        cents: toCents(a.price),
        costCents: 0,
        minutes: numOr0(a.minutes),
        uses: a.uses
          .map((u) => ({ productId: u.productId, amount: numOr0(u.amount) }))
          .filter((u) => u.productId && u.amount > 0),
      }))
      .filter((a) => a.label && a.cents > 0),
    discounts: discounts
      .map((d) => ({
        key: d.key,
        label: d.label.trim(),
        kind: d.kind,
        amount:
          d.kind === "dollars"
            ? toCents(d.amount)
            : Math.min(100, numOr0(d.amount)),
      }))
      .filter((d) => d.label && d.amount > 0),
    cancellation: {
      sameDayPct: Math.min(100, Math.max(0, Number(sameDayPct) || 0)),
      lateHours: Math.min(168, Math.max(0, Number(lateHours) || 0)),
      latePct: Math.min(100, Math.max(0, Number(latePct) || 0)),
    },
    booking: {
      days: [...workDays].sort(),
      times: [...startTimes].sort(),
      daysAhead: Math.min(90, Math.max(1, Math.round(Number(daysAhead) || 21))),
      notifyEmail: notifyEmail.trim(),
    },
    monthly: {
      enabled: planOn,
      title: planTitle.trim() || "Monthly Shine",
      pctOff: Math.min(90, numOr0(planPct)),
      includes: planIncludes
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
    },
    referral: {
      enabled: referOn,
      friendOffCents: toCents(friendOff),
      rewardCents: toCents(reward),
    },
    affiliates,
    affiliatePct: Math.min(50, numOr0(affiliatePct)),
  });
  const named = current.products;
  const setProduct = (i: number, patch: Partial<PRow>) =>
    setProducts(products.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setAddOn = (i: number, patch: Partial<ARow>) =>
    setAddOns(addOns.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const problems = settingsProblems(current, feeBps);

  function save() {
    setMessage(null);
    start(async () => {
      const res = await saveDetailSettings(current);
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
          href={"/detail/partner"}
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
                them on any one quote. Supplies are worked out from your
                products below, plus the material markup (tax, shipping, waste).
                Add-on product costs get the same markup.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <Label>Technician pay /hr</Label>
                  <MoneyInput value={rate} onChange={setRate} />
                </label>
                <div>
                  <Label>Supplies/vehicle</Label>
                  <div
                    className="rounded-lg border px-3 py-2.5 text-[15px] font-bold"
                    style={{ ...inputStyle, color: GOLD_TEXT }}
                  >
                    {shortMoney(current.suppliesPerVehicleCents)}
                  </div>
                </div>
                <label>
                  <Label>Gas per job</Label>
                  <MoneyInput value={travel} onChange={setTravel} />
                </label>
                <label>
                  <Label>Material markup %</Label>
                  <input
                    inputMode="numeric"
                    className={input}
                    style={inputStyle}
                    value={markup}
                    onChange={(e) => setMarkup(e.target.value)}
                  />
                </label>
              </div>
            </Panel>
          </div>

          {/* Products */}
          <div className="mt-5">
            <GoldTab>Products you use</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Add what you buy, what you pay, how much is in it, and how much
                one vehicle&apos;s detail uses. Supplies and add-on costs are
                worked out from this, so nothing is a guess.
              </p>
              {products.length === 0 && (
                <p className="text-sm font-bold text-amber-300">
                  No products yet, so supplies count as $0 on quotes.
                </p>
              )}
              {products.map((p, i) => {
                const per = productUseCents(
                  {
                    id: p.id,
                    name: p.name,
                    url: p.url,
                    priceCents: toCents(p.price),
                    size: numOr0(p.size),
                    unit: p.unit,
                    perDetail: numOr0(p.perDetail),
                  },
                  numOr0(p.perDetail),
                );
                const unitCents =
                  numOr0(p.size) > 0 ? toCents(p.price) / numOr0(p.size) : 0;
                return (
                  <div
                    key={p.id}
                    className="space-y-2 border-b border-white/10 pb-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        className={input}
                        style={inputStyle}
                        value={p.name}
                        placeholder="Product name"
                        onChange={(e) =>
                          setProduct(i, { name: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProducts(products.filter((_, j) => j !== i))
                        }
                        className="px-1 text-xl text-white/60"
                        aria-label="Remove product"
                      >
                        ×
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        className={`${input} text-sm`}
                        style={inputStyle}
                        value={p.url}
                        placeholder="Link (https://...)"
                        inputMode="url"
                        onChange={(e) => setProduct(i, { url: e.target.value })}
                      />
                      {/^https?:\/\//i.test(p.url) && (
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 text-sm underline"
                          style={{ color: GOLD_TEXT }}
                        >
                          Open
                        </a>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <label>
                        <Label>You pay</Label>
                        <MoneyInput
                          value={p.price}
                          onChange={(v) => setProduct(i, { price: v })}
                        />
                      </label>
                      <label>
                        <Label>Size</Label>
                        <input
                          inputMode="decimal"
                          className={input}
                          style={inputStyle}
                          value={p.size}
                          placeholder="128"
                          onChange={(e) =>
                            setProduct(i, { size: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        <Label>Unit</Label>
                        <input
                          className={input}
                          style={inputStyle}
                          value={p.unit}
                          placeholder="oz"
                          onChange={(e) =>
                            setProduct(i, { unit: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        <Label>Per detail</Label>
                        <input
                          inputMode="decimal"
                          className={input}
                          style={inputStyle}
                          value={p.perDetail}
                          placeholder="0"
                          onChange={(e) =>
                            setProduct(i, { perDetail: e.target.value })
                          }
                        />
                      </label>
                    </div>
                    <p className="text-xs text-white/60">
                      {unitCents > 0
                        ? `${shortMoney(Math.round(unitCents * 100) / 100)} per ${p.unit || "unit"} · ${numOr0(p.perDetail) > 0 ? `${shortMoney(Math.round(per))} per detail` : "not used on a standard detail"}`
                        : "Enter what you pay and the size to price it."}
                    </p>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  setProducts([
                    ...products,
                    {
                      id: `p-${Date.now().toString(36)}`,
                      name: "",
                      url: "",
                      price: "",
                      size: "",
                      unit: "oz",
                      perDetail: "",
                    },
                  ])
                }
                className="w-full rounded-lg border border-dashed py-2.5 text-sm font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                + Product
              </button>
              <p className="text-right text-sm">
                Supplies per vehicle:{" "}
                <b style={{ color: GOLD_TEXT }}>
                  {shortMoney(current.suppliesPerVehicleCents)}
                </b>
              </p>
            </Panel>
          </div>

          {/* Add-ons */}
          <div className="mt-5">
            <GoldTab>Add-ons (per vehicle)</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Cost = extra tech minutes at your hourly pay + the products it
                uses, per vehicle.
              </p>
              {addOns.map((a, i) => {
                const costCents =
                  current.addOns.find((x) => x.key === a.key)?.costCents ?? 0;
                const p = addOnPnl(
                  {
                    key: a.key,
                    label: a.label,
                    cents: toCents(a.price),
                    costCents,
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
                        onChange={(e) => setAddOn(i, { label: e.target.value })}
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
                    <div className="grid grid-cols-[1fr_1fr_1fr_4rem] items-end gap-2">
                      <label>
                        <Label>Client pays</Label>
                        <MoneyInput
                          value={a.price}
                          onChange={(v) => setAddOn(i, { price: v })}
                        />
                      </label>
                      <label>
                        <Label>Extra mins</Label>
                        <input
                          inputMode="numeric"
                          className={input}
                          style={inputStyle}
                          value={a.minutes}
                          onChange={(e) =>
                            setAddOn(i, { minutes: e.target.value })
                          }
                        />
                      </label>
                      <div>
                        <Label>Your cost</Label>
                        <div
                          className="rounded-lg border px-3 py-2.5 text-[15px] font-bold"
                          style={{ ...inputStyle, color: GOLD_TEXT }}
                        >
                          {shortMoney(costCents)}
                        </div>
                      </div>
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
                    {a.uses.map((u, k) => {
                      const prod = named.find((x) => x.id === u.productId);
                      return (
                        <div
                          key={k}
                          className="flex items-center gap-2 text-sm"
                        >
                          <select
                            className={`${input} text-sm`}
                            style={inputStyle}
                            value={u.productId}
                            onChange={(e) =>
                              setAddOn(i, {
                                uses: a.uses.map((x, m) =>
                                  m === k
                                    ? { ...x, productId: e.target.value }
                                    : x,
                                ),
                              })
                            }
                          >
                            <option value="">Pick a product</option>
                            {named.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                          <input
                            inputMode="decimal"
                            className={`${input} w-20 text-sm`}
                            style={inputStyle}
                            value={u.amount}
                            placeholder="Amt"
                            onChange={(e) =>
                              setAddOn(i, {
                                uses: a.uses.map((x, m) =>
                                  m === k
                                    ? { ...x, amount: e.target.value }
                                    : x,
                                ),
                              })
                            }
                          />
                          <span className="w-8 shrink-0 text-white/60">
                            {prod?.unit ?? ""}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAddOn(i, {
                                uses: a.uses.filter((_, m) => m !== k),
                              })
                            }
                            className="px-1 text-lg text-white/60"
                            aria-label="Remove product from add-on"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      disabled={named.length === 0}
                      onClick={() =>
                        setAddOn(i, {
                          uses: [...a.uses, { productId: "", amount: "" }],
                        })
                      }
                      className="text-xs underline disabled:opacity-40"
                      style={{ color: GOLD_TEXT }}
                    >
                      {named.length === 0
                        ? "Add products above to use them here"
                        : "+ Product used"}
                    </button>
                    {!p.ok && p.priceCents > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setAddOn(i, { price: dollars(p.priceFor50Cents) })
                        }
                        className="block text-xs text-red-300 underline"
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
                      minutes: "0",
                      uses: [],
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

          {/* Discounts */}
          <div className="mt-5">
            <GoldTab>Discounts</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Pick one of these on any quote. It comes off the detail price
                (not add-ons). A quote can&apos;t be sent if the discount drops
                you under 50%.
              </p>
              {discounts.map((d, i) => (
                <div
                  key={d.key}
                  className="grid grid-cols-[minmax(0,1fr)_4.5rem_3.75rem_auto] items-center gap-2"
                >
                  <input
                    className={input}
                    style={inputStyle}
                    value={d.label}
                    placeholder="e.g. First-time client"
                    onChange={(e) =>
                      setDiscounts(
                        discounts.map((x, j) =>
                          j === i ? { ...x, label: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <input
                    inputMode="decimal"
                    className={input}
                    style={inputStyle}
                    value={d.amount}
                    placeholder="10"
                    onChange={(e) =>
                      setDiscounts(
                        discounts.map((x, j) =>
                          j === i ? { ...x, amount: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <select
                    className={`${input} px-2`}
                    style={inputStyle}
                    value={d.kind}
                    onChange={(e) =>
                      setDiscounts(
                        discounts.map((x, j) =>
                          j === i
                            ? {
                                ...x,
                                kind:
                                  e.target.value === "dollars"
                                    ? "dollars"
                                    : "percent",
                              }
                            : x,
                        ),
                      )
                    }
                  >
                    <option value="percent">%</option>
                    <option value="dollars">$</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setDiscounts(discounts.filter((_, j) => j !== i))
                    }
                    className="px-1 text-xl text-white/60"
                    aria-label="Remove discount"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setDiscounts([
                    ...discounts,
                    {
                      key: `disc-${Date.now().toString(36)}`,
                      label: "",
                      kind: "percent",
                      amount: "",
                    },
                  ])
                }
                className="w-full rounded-lg border border-dashed py-2.5 text-sm font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                + Discount
              </button>
            </Panel>
          </div>

          {/* Booking */}
          <div className="mt-5">
            <GoldTab>Booking schedule</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                After a client pays, their page asks them to pick one of these
                days and start times. One job per start time. Booked jobs show
                on your Schedule.
              </p>
              <div>
                <Label>Days you work</Label>
                <div className="mt-1 grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((w, d) => {
                    const on = workDays.includes(d);
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() =>
                          setWorkDays(
                            on
                              ? workDays.filter((x) => x !== d)
                              : [...workDays, d],
                          )
                        }
                        className="rounded-lg border py-2 text-xs font-bold"
                        style={
                          on
                            ? {
                                background: GOLD,
                                color: "#000",
                                borderColor: GOLD_TEXT,
                              }
                            : { borderColor: "rgba(255,255,255,0.25)" }
                        }
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <Label>Start times</Label>
                <div className="mt-1 flex flex-wrap gap-2">
                  {[...startTimes].sort().map((t) => (
                    <span
                      key={t}
                      className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-bold"
                      style={{ borderColor: GOLD_TEXT }}
                    >
                      {timeLabel(t)}
                      <button
                        type="button"
                        aria-label={`Remove ${timeLabel(t)}`}
                        onClick={() =>
                          setStartTimes(startTimes.filter((x) => x !== t))
                        }
                        className="text-white/50"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="time"
                    className={input}
                    style={inputStyle}
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        /^\d{2}:\d{2}$/.test(newTime) &&
                        !startTimes.includes(newTime)
                      )
                        setStartTimes([...startTimes, newTime]);
                      setNewTime("");
                    }}
                    className="shrink-0 rounded-lg px-4 text-sm font-bold text-black"
                    style={{ background: GOLD }}
                  >
                    + Add time
                  </button>
                </div>
              </div>
              <label className="block">
                <Label>Clients can book up to (days ahead)</Label>
                <input
                  inputMode="numeric"
                  className={input}
                  style={inputStyle}
                  value={daysAhead}
                  onChange={(e) => setDaysAhead(e.target.value)}
                />
              </label>
              <label className="block">
                <Label>Email me when a client books</Label>
                <input
                  type="email"
                  className={input}
                  style={inputStyle}
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                />
              </label>
              {(workDays.length === 0 || startTimes.length === 0) && (
                <p className="text-xs text-amber-400">
                  With no days or no times, clients get &quot;we&apos;ll text
                  you to set your day&quot; instead of a time picker.
                </p>
              )}
            </Panel>
          </div>

          {/* After the detail: monthly plan + refer a friend */}
          <div className="mt-5">
            <GoldTab>After the detail</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Once you mark a job done, the client&apos;s page offers the
                monthly plan and their own refer-a-friend link.
              </p>
              <label className="flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={planOn}
                  onChange={(e) => setPlanOn(e.target.checked)}
                />
                Offer a monthly plan
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <Label>Plan name</Label>
                  <input
                    className={input}
                    style={inputStyle}
                    value={planTitle}
                    onChange={(e) => setPlanTitle(e.target.value)}
                  />
                </label>
                <label>
                  <Label>% off one-time price</Label>
                  <input
                    inputMode="numeric"
                    className={input}
                    style={inputStyle}
                    value={planPct}
                    onChange={(e) => setPlanPct(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid grid-cols-5 gap-1 text-center text-xs">
                {VEHICLE_TYPES.map((t) => {
                  const offer = monthlyOffer(
                    current,
                    [{ key: t, name: t, type: t }],
                    feeBps,
                  );
                  return (
                    <div
                      key={t}
                      className="rounded border border-white/15 py-1"
                    >
                      <div className="text-white/60">{t}</div>
                      <div className="font-bold" style={{ color: GOLD_TEXT }}>
                        {offer ? `${shortMoney(offer.cents)}/mo` : "Off"}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-white/50">
                Rounded to $5, and never under what keeps you at 50%.
              </p>
              <label className="block">
                <Label>What a monthly visit includes</Label>
                <textarea
                  className={`${input} text-sm`}
                  style={inputStyle}
                  rows={4}
                  value={planIncludes}
                  onChange={(e) => setPlanIncludes(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 pt-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={referOn}
                  onChange={(e) => setReferOn(e.target.checked)}
                />
                Refer a friend
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <Label>Friend gets off</Label>
                  <MoneyInput value={friendOff} onChange={setFriendOff} />
                </label>
                <label>
                  <Label>Client gets (once friend pays)</Label>
                  <MoneyInput value={reward} onChange={setReward} />
                </label>
              </div>
            </Panel>
          </div>

          {/* Booking link + affiliates */}
          <div className="mt-5">
            <GoldTab>Booking link &amp; affiliates</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Anyone can ask for a quote here and send photos of their
                vehicles. It lands on your home screen as a new request.
              </p>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 truncate rounded-lg border border-white/20 px-3 py-2 text-sm">
                  {bookUrl}
                </div>
                <button
                  type="button"
                  onClick={() => copyLink(null)}
                  className="shrink-0 rounded-lg px-3 py-2 text-sm font-black uppercase text-black"
                  style={{ background: GOLD }}
                >
                  {copiedCode === "" ? "Copied" : "Copy"}
                </button>
              </div>
              <Label>Affiliates (their own link, credited when it books)</Label>
              <ul className="space-y-2">
                {affiliates.map((a) => (
                  <li
                    key={a.code}
                    className="flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{a.name}</div>
                      <div className="truncate text-xs text-white/60">
                        …/detail/book/{username}?ref={a.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyLink(a.code)}
                      className="shrink-0 rounded border px-2 py-1 text-xs font-bold uppercase"
                      style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                    >
                      {copiedCode === a.code ? "Copied" : "Copy link"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${a.name}`}
                      onClick={() =>
                        setAffiliates(
                          affiliates.filter((x) => x.code !== a.code),
                        )
                      }
                      className="shrink-0 px-1 text-white/50"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <input
                  className={input}
                  style={inputStyle}
                  placeholder="New affiliate's name"
                  value={newAffiliate}
                  onChange={(e) => setNewAffiliate(e.target.value)}
                />
                <button
                  type="button"
                  disabled={!newAffiliate.trim()}
                  onClick={() => {
                    const name = newAffiliate.trim();
                    setAffiliates([
                      ...affiliates,
                      {
                        name,
                        code: affiliateCode(
                          name,
                          affiliates.map((a) => a.code),
                        ),
                      },
                    ]);
                    setNewAffiliate("");
                  }}
                  className="shrink-0 rounded-lg px-4 text-sm font-black uppercase text-black disabled:opacity-40"
                  style={{ background: GOLD }}
                >
                  + Add
                </button>
              </div>
              <label className="block w-40">
                <Label>Affiliate earns % of paid job</Label>
                <input
                  inputMode="numeric"
                  className={input}
                  style={inputStyle}
                  value={affiliatePct}
                  onChange={(e) => setAffiliatePct(e.target.value)}
                />
              </label>
            </Panel>
          </div>

          {/* Cancellations */}
          <div className="mt-5">
            <GoldTab>Cancellations</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <p className="text-sm text-white/70">
                Shown on every quote above the pay button. Charged as a percent
                of what they paid.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  <Label>Same day %</Label>
                  <input
                    inputMode="numeric"
                    className={input}
                    style={inputStyle}
                    value={sameDayPct}
                    onChange={(e) => setSameDayPct(e.target.value)}
                  />
                </label>
                <label>
                  <Label>Notice (hrs)</Label>
                  <input
                    inputMode="numeric"
                    className={input}
                    style={inputStyle}
                    value={lateHours}
                    onChange={(e) => setLateHours(e.target.value)}
                  />
                </label>
                <label>
                  <Label>Late %</Label>
                  <input
                    inputMode="numeric"
                    className={input}
                    style={inputStyle}
                    value={latePct}
                    onChange={(e) => setLatePct(e.target.value)}
                  />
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
