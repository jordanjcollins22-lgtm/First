"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  deleteDetailQuote,
  saveDetailQuote,
} from "@/lib/actions/public-detail-actions";
import {
  addOnPnl,
  blockers,
  DEFAULT_ADD_ONS,
  DEFAULT_VEHICLE_PRICE,
  defaultExpenses,
  money,
  parseDollars,
  servicePnl,
  VEHICLE_TYPES,
  type DetailAddOn,
  type DetailExpense,
  type DetailQuote,
  type DetailVehicle,
  type VehicleType,
} from "@/lib/detail-quotes";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
  VehiclePhoto,
} from "@/components/detail/apex-ui";

/**
 * Apex writes a quote here: the job, the vehicles, the price, add-ons and
 * their own expenses, with a live P&L. The card fee and the platform fee are
 * locked on every quote. The client link only turns on once every price keeps
 * Apex 50% or more.
 */

type Row = { label: string; amount: string };
type AddOnRow = { key: string; label: string; price: string; cost: string };

const dollars = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");
const toCents = (s: string) => parseDollars(s) ?? 0;

const input =
  "w-full rounded-lg border bg-black px-3 py-2.5 text-[15px] text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span
        className="mb-1 block text-xs font-bold uppercase"
        style={{ color: GOLD_TEXT }}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

function MoneyInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/60">
        $
      </span>
      <input
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${input} pl-6`}
        style={inputStyle}
      />
    </div>
  );
}

function Pct({ margin, ok }: { margin: number; ok: boolean }) {
  return (
    <span className={`font-bold ${ok ? "text-green-400" : "text-red-400"}`}>
      {Math.round(margin * 100)}%
    </span>
  );
}

export function QuoteEditor({
  partnerKey,
  quote,
}: {
  partnerKey: string;
  quote: DetailQuote;
}) {
  const router = useRouter();
  const locked = quote.status === "paid";
  const feePct = quote.feeBps / 100;

  const [clientName, setClientName] = useState(quote.clientName);
  const [address, setAddress] = useState(quote.address);
  const [serviceDate, setServiceDate] = useState(quote.serviceDate);
  const [request, setRequest] = useState(quote.request);
  const [vehicles, setVehicles] = useState<DetailVehicle[]>(quote.vehicles);
  const [serviceTitle, setServiceTitle] = useState(quote.serviceTitle);
  const [serviceSubtitle, setServiceSubtitle] = useState(quote.serviceSubtitle);
  const [serviceBlurb, setServiceBlurb] = useState(quote.serviceBlurb);
  const [completionTime, setCompletionTime] = useState(quote.completionTime);
  const [price, setPrice] = useState(
    quote.baseCents ? dollars(quote.baseCents) : "",
  );
  const [addOns, setAddOns] = useState<AddOnRow[]>(
    quote.addOns.map((a) => ({
      key: a.key,
      label: a.label,
      price: dollars(a.cents),
      cost: dollars(a.costCents),
    })),
  );
  const [expenses, setExpenses] = useState<Row[]>(
    quote.expenses.map((e) => ({ label: e.label, amount: dollars(e.cents) })),
  );
  const [notes, setNotes] = useState(quote.notes.join("\n"));

  const [status, setStatus] = useState(quote.status);
  const [message, setMessage] = useState<{
    text: string;
    bad?: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const parsed = useMemo(() => {
    const ao: DetailAddOn[] = addOns
      .map((a) => ({
        key: a.key,
        label: a.label.trim(),
        cents: toCents(a.price),
        costCents: toCents(a.cost),
      }))
      .filter((a) => a.label && a.cents > 0);
    const ex: DetailExpense[] = expenses.map((e) => ({
      label: e.label.trim() || "Expense",
      cents: toCents(e.amount),
    }));
    return { baseCents: toCents(price), addOns: ao, expenses: ex };
  }, [addOns, expenses, price]);

  const pnl = servicePnl(parsed.baseCents, parsed.expenses, quote.feeBps);
  const why = blockers({ ...parsed, feeBps: quote.feeBps, vehicles, address });
  const standardPrice = vehicles.reduce(
    (s, v) => s + DEFAULT_VEHICLE_PRICE[v.type],
    0,
  );
  const clientUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/detail/${quote.slug}`
      : `/detail/${quote.slug}`;

  function addVehicle() {
    const n = vehicles.length + 1;
    setVehicles([
      ...vehicles,
      { key: `v${Date.now().toString(36)}`, name: "", type: "SUV" },
    ]);
    if (!price && n === 1) setPrice(dollars(DEFAULT_VEHICLE_PRICE.SUV));
  }

  function updateVehicle(i: number, patch: Partial<DetailVehicle>) {
    setVehicles(vehicles.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  }

  function save(approve: boolean) {
    setMessage(null);
    start(async () => {
      const res = await saveDetailQuote(
        partnerKey,
        quote.id,
        {
          clientName,
          address,
          serviceDate,
          request,
          vehicles,
          serviceTitle,
          serviceSubtitle,
          serviceBlurb,
          completionTime,
          baseCents: parsed.baseCents,
          addOns: parsed.addOns,
          expenses: parsed.expenses,
          notes: notes.split("\n"),
        },
        approve,
      );
      if (!res.ok) {
        setMessage({ text: res.message, bad: true });
        return;
      }
      setStatus(res.status === "sent" ? "sent" : "draft");
      setMessage({
        text: approve
          ? "Pricing approved. Your client link is ready below."
          : "Saved.",
      });
      router.refresh();
    });
  }

  function remove() {
    if (!window.confirm("Delete this quote?")) return;
    start(async () => {
      const res = await deleteDetailQuote(partnerKey, quote.id);
      if (res.ok) router.push(`/detail/partner/${partnerKey}`);
      else setMessage({ text: res.message, bad: true });
    });
  }

  async function copy() {
    const text = `Hi${clientName ? ` ${clientName.split(" ")[0]}` : ""}! Here's your Apex Shine detailing quote. Tap any extras you'd like and approve it right from the link: ${clientUrl}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this:", text);
    }
  }

  const missingDefaults = DEFAULT_ADD_ONS.filter(
    (d) => !addOns.some((a) => a.key === d.key),
  );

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
        <ApexHeader right={status === "draft" ? "NEW QUOTE" : "QUOTE"} />

        {status === "draft" && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "#f59e0b", color: "#fbbf24" }}
          >
            In progress. Check the job and your costs, then approve the pricing
            to get the client link.
          </div>
        )}
        {locked && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-sm text-green-400"
            style={{ borderColor: "#22c55e" }}
          >
            Paid {money(quote.amountPaidCents ?? 0)}. This quote can&apos;t
            change now.
          </div>
        )}

        <fieldset disabled={locked || pending} className="contents">
          {/* Job */}
          <div className="mt-5">
            <GoldTab>The job</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <Field label="Client name">
                <input
                  className={input}
                  style={inputStyle}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="First and last name"
                />
              </Field>
              <Field label="Address of the detail">
                <input
                  className={input}
                  style={inputStyle}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, city, ZIP"
                  autoComplete="street-address"
                />
              </Field>
              <Field label="Service date">
                <input
                  className={input}
                  style={inputStyle}
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  placeholder="e.g. Saturday, December 19 (or leave blank for TBD)"
                />
              </Field>
              <Field label="What they asked for">
                <textarea
                  className={input}
                  style={inputStyle}
                  rows={3}
                  value={request}
                  onChange={(e) => setRequest(e.target.value)}
                  placeholder="e.g. Full detail on both cars, dog hair in the back seat"
                />
              </Field>
            </Panel>
          </div>

          {/* Vehicles */}
          <div className="mt-5">
            <GoldTab>Vehicles</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              {vehicles.map((v, i) => (
                <div key={v.key} className="flex items-center gap-2">
                  <VehiclePhoto vehicle={v} small />
                  <div className="grid flex-1 grid-cols-[1fr_auto] gap-2">
                    <input
                      className={input}
                      style={inputStyle}
                      value={v.name}
                      onChange={(e) =>
                        updateVehicle(i, { name: e.target.value })
                      }
                      placeholder="e.g. Chevy Truck"
                    />
                    <select
                      className={input}
                      style={inputStyle}
                      value={v.type}
                      onChange={(e) =>
                        updateVehicle(i, {
                          type: e.target.value as VehicleType,
                        })
                      }
                    >
                      {VEHICLE_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setVehicles(vehicles.filter((_, j) => j !== i))
                    }
                    className="px-2 text-xl text-white/60"
                    aria-label="Remove vehicle"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addVehicle}
                className="w-full rounded-lg border border-dashed py-2.5 text-sm font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                + Add vehicle
              </button>
            </Panel>
          </div>

          {/* Service + price */}
          <div className="mt-5">
            <GoldTab>Service & price</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Service">
                  <input
                    className={input}
                    style={inputStyle}
                    value={serviceTitle}
                    onChange={(e) => setServiceTitle(e.target.value)}
                  />
                </Field>
                <Field label="Subtitle">
                  <input
                    className={input}
                    style={inputStyle}
                    value={serviceSubtitle}
                    onChange={(e) => setServiceSubtitle(e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field
                  label={
                    vehicles.length > 1
                      ? `Price (all ${vehicles.length})`
                      : "Price"
                  }
                >
                  <MoneyInput
                    value={price}
                    onChange={setPrice}
                    placeholder="0"
                  />
                </Field>
                <Field label="Time to finish">
                  <input
                    className={input}
                    style={inputStyle}
                    value={completionTime}
                    onChange={(e) => setCompletionTime(e.target.value)}
                    placeholder="e.g. 6 – 8 Hours"
                  />
                </Field>
              </div>
              {vehicles.length > 0 && standardPrice !== parsed.baseCents && (
                <button
                  type="button"
                  onClick={() => setPrice(dollars(standardPrice))}
                  className="text-sm underline"
                  style={{ color: GOLD_TEXT }}
                >
                  Use the standard price for these vehicles:{" "}
                  {money(standardPrice)}
                </button>
              )}
              <Field label="Description the client sees">
                <textarea
                  className={input}
                  style={inputStyle}
                  rows={2}
                  value={serviceBlurb}
                  onChange={(e) => setServiceBlurb(e.target.value)}
                />
              </Field>
            </Panel>
          </div>

          {/* Expenses */}
          <div className="mt-5">
            <GoldTab>Your expenses</GoldTab>
            <Panel className="space-y-2 rounded-tl-none">
              <p className="text-sm text-white/75">
                Everything this job costs you: labor, supplies, gas, anything
                else. Change these to your real numbers.
              </p>
              {expenses.map((e, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[1fr_7rem_auto] items-center gap-2"
                >
                  <input
                    className={input}
                    style={inputStyle}
                    value={e.label}
                    onChange={(ev) =>
                      setExpenses(
                        expenses.map((x, j) =>
                          j === i ? { ...x, label: ev.target.value } : x,
                        ),
                      )
                    }
                  />
                  <MoneyInput
                    value={e.amount}
                    onChange={(v) =>
                      setExpenses(
                        expenses.map((x, j) =>
                          j === i ? { ...x, amount: v } : x,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setExpenses(expenses.filter((_, j) => j !== i))
                    }
                    className="px-2 text-xl text-white/60"
                    aria-label="Remove expense"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setExpenses([...expenses, { label: "", amount: "" }])
                  }
                  className="rounded-lg border border-dashed px-3 py-2 text-sm font-bold uppercase"
                  style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                >
                  + Add expense
                </button>
                {expenses.length === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpenses(
                        defaultExpenses(vehicles.length).map((e) => ({
                          label: e.label,
                          amount: dollars(e.cents),
                        })),
                      )
                    }
                    className="rounded-lg border px-3 py-2 text-sm font-bold uppercase"
                    style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                  >
                    Fill in labor, supplies, gas
                  </button>
                )}
              </div>
            </Panel>
          </div>

          {/* P&L */}
          <div className="mt-5">
            <GoldTab>Profit & loss</GoldTab>
            <Panel className="rounded-tl-none text-[15px]">
              <div className="flex justify-between py-1">
                <span>Price</span>
                <span className="font-bold">{money(pnl.priceCents)}</span>
              </div>
              <div className="flex justify-between py-1 text-white/80">
                <span>🔒 Card fee (2.9% + 30¢)</span>
                <span>−{money(pnl.stripeCents)}</span>
              </div>
              <div className="flex justify-between py-1 text-white/80">
                <span>🔒 Platform fee ({feePct}%)</span>
                <span>−{money(pnl.feeCents)}</span>
              </div>
              {parsed.expenses.map((e, i) => (
                <div
                  key={i}
                  className="flex justify-between py-1 text-white/80"
                >
                  <span>{e.label}</span>
                  <span>−{money(e.cents)}</span>
                </div>
              ))}
              <div className="mt-2 flex items-end justify-between border-t border-white/20 pt-2">
                <span className="text-lg font-black">You keep</span>
                <span className="text-right">
                  <span
                    className="text-2xl font-black"
                    style={{ color: pnl.ok ? GOLD_TEXT : "#f87171" }}
                  >
                    {money(pnl.grossCents)}
                  </span>{" "}
                  <Pct margin={pnl.margin} ok={pnl.ok} />
                </span>
              </div>
              {!pnl.ok && pnl.priceCents > 0 && (
                <div className="mt-2 rounded-lg border border-red-400/60 p-2 text-sm text-red-300">
                  Under 50%. Raise the price to {money(pnl.priceFor50Cents)} or
                  lower your expenses.{" "}
                  <button
                    type="button"
                    onClick={() => setPrice(dollars(pnl.priceFor50Cents))}
                    className="font-bold underline"
                  >
                    Use {money(pnl.priceFor50Cents)}
                  </button>
                </div>
              )}
              <p className="mt-2 text-xs text-white/55">
                The card fee and platform fee come out of every sale and
                can&apos;t be changed. Add-ons are figured the same way, below.
              </p>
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
                  quote.feeBps,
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
                      <Field label="Client pays">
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
                      </Field>
                      <Field label="Your cost">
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
                      </Field>
                      <div className="pb-2.5 text-center text-sm">
                        <div className="text-[10px] uppercase text-white/60">
                          You keep
                        </div>
                        <Pct margin={p.margin} ok={p.ok} />
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-2">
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
                  className="rounded-lg border border-dashed px-3 py-2 text-sm font-bold uppercase"
                  style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                >
                  + Add-on
                </button>
                {missingDefaults.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() =>
                      setAddOns([
                        ...addOns,
                        {
                          key: d.key,
                          label: d.label,
                          price: dollars(d.cents),
                          cost: dollars(d.costCents),
                        },
                      ])
                    }
                    className="rounded-lg border px-3 py-2 text-xs"
                    style={{
                      borderColor: "rgba(233,191,79,0.4)",
                      color: GOLD_TEXT,
                    }}
                  >
                    + {d.label}
                  </button>
                ))}
              </div>
            </Panel>
          </div>

          {/* Notes */}
          <div className="mt-5">
            <GoldTab>Notes for the client</GoldTab>
            <Panel className="rounded-tl-none">
              <textarea
                className={input}
                style={inputStyle}
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="One note per line"
              />
            </Panel>
          </div>
        </fieldset>

        {/* Client link */}
        {status !== "draft" && (
          <Panel className="mt-5">
            <div
              className="text-lg font-black uppercase"
              style={{ color: GOLD_TEXT }}
            >
              Client link
            </div>
            <div
              className="mt-2 break-all rounded-lg border px-3 py-2 text-sm"
              style={inputStyle}
            >
              {clientUrl}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={copy}
                className="rounded-lg py-3 font-black uppercase text-black"
                style={{ background: GOLD }}
              >
                {copied ? "Copied!" : "Copy text + link"}
              </button>
              <a
                href={`/detail/${quote.slug}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border py-3 text-center font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                Open it
              </a>
            </div>
          </Panel>
        )}

        {message && (
          <p
            className={`mt-4 text-center text-sm ${message.bad ? "text-red-400" : "text-green-400"}`}
          >
            {message.text}
          </p>
        )}

        {!locked && (
          <div className="mt-6 flex justify-center gap-6 text-sm">
            <a
              href={`/detail/${quote.slug}?preview=1`}
              target="_blank"
              rel="noreferrer"
              className="underline"
              style={{ color: GOLD_TEXT }}
            >
              Preview what the client sees
            </a>
            <button
              type="button"
              onClick={remove}
              className="text-white/50 underline"
            >
              Delete quote
            </button>
          </div>
        )}

        {/* Bottom bar */}
        {!locked && (
          <div
            className="fixed inset-x-0 bottom-0 z-10 border-t bg-black/95 px-3 py-3 backdrop-blur"
            style={{ borderColor: GOLD_TEXT }}
          >
            <div className="mx-auto max-w-xl">
              {status === "draft" && why.length > 0 && (
                <p className="mb-2 text-center text-xs text-red-300">
                  {why[0]}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => save(false)}
                  disabled={pending}
                  className="rounded-xl border px-4 py-3 font-bold uppercase disabled:opacity-60"
                  style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                >
                  Save
                </button>
                {status === "draft" ? (
                  <button
                    type="button"
                    onClick={() => save(true)}
                    disabled={pending || why.length > 0}
                    className="flex-1 rounded-xl py-3 font-black uppercase text-black disabled:opacity-40"
                    style={{ background: GOLD }}
                  >
                    {pending ? "Working…" : "Approve pricing & make link"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={copy}
                    className="flex-1 rounded-xl py-3 font-black uppercase text-black"
                    style={{ background: GOLD }}
                  >
                    {copied ? "Copied!" : "Copy client link"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
