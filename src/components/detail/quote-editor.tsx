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
  applyDiscount,
  referralDiscount,
  discountLabel,
  money,
  parseDollars,
  predictExpenses,
  quotePrice,
  servicePnl,
  shortMoney,
  VEHICLE_TYPES,
  type DetailExpense,
  type DetailQuote,
  type DetailSettings,
  type DetailVehicle,
  type VehicleType,
} from "@/lib/detail-quotes";
import { DonePanel } from "@/components/detail/done-panel";
import { JobPhotos } from "@/components/detail/job-photos";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
  VehiclePhoto,
} from "@/components/detail/apex-ui";

/**
 * Apex writes a quote here. Jordan 2026-12-14: only who it's for, the
 * address, an optional date, what they asked for, the vehicles, expenses and
 * notes. Price and add-ons come from Settings. Expenses start as the Settings
 * prediction and can be changed or added to. The card fee and platform fee
 * are locked. One big button at the bottom: preview, then approve and send.
 */

type Row = { label: string; amount: string; auto?: boolean };

const dollars = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");
const toCents = (s: string) => parseDollars(s) ?? 0;
const toRows = (list: DetailExpense[]): Row[] =>
  list.map((e) => ({ label: e.label, amount: dollars(e.cents), auto: e.auto }));

const input =
  "w-full rounded-lg border bg-black px-3 py-2.5 text-[15px] text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span
        className="mb-1 block text-xs font-bold uppercase"
        style={{ color: GOLD_TEXT }}
      >
        {label}{" "}
        {hint && (
          <span className="font-normal normal-case text-white/50">{hint}</span>
        )}
      </span>
      {children}
    </label>
  );
}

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

type Step = "edit" | "preview" | "sent";

export function QuoteEditor({
  quote,
  settings,
  feeBps,
}: {
  quote: DetailQuote;
  settings: DetailSettings;
  feeBps: number;
}) {
  const router = useRouter();
  const locked = quote.status === "paid";
  const feePct = feeBps / 100;

  const [clientName, setClientName] = useState(quote.clientName);
  const [address, setAddress] = useState(quote.address);
  const [serviceDate, setServiceDate] = useState(quote.serviceDate);
  const [request, setRequest] = useState(quote.request);
  const [vehicles, setVehicles] = useState<DetailVehicle[]>(quote.vehicles);
  const [expenses, setExpenses] = useState<Row[]>(() =>
    quote.expenses.length > 0
      ? toRows(quote.expenses)
      : toRows(predictExpenses(settings, quote.vehicles)),
  );
  const [notes, setNotes] = useState(quote.notes.join("\n"));
  // A referred friend starts with their friend discount on.
  const [discountKey, setDiscountKey] = useState(
    quote.discount?.key ??
      (quote.referredByName && quote.status === "draft" ? "referral" : ""),
  );
  const discounts = quote.referredByName
    ? [
        referralDiscount(settings.referral, quote.referredByName),
        ...settings.discounts,
      ]
    : settings.discounts;

  const [status, setStatus] = useState(quote.status);
  const [step, setStep] = useState<Step>("edit");
  const [previewKey, setPreviewKey] = useState(0);
  const [message, setMessage] = useState<{
    text: string;
    bad?: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();

  const parsedExpenses: DetailExpense[] = useMemo(
    () =>
      expenses.map((e) => ({
        label: e.label.trim() || "Expense",
        cents: toCents(e.amount),
        ...(e.auto ? { auto: true } : {}),
      })),
    [expenses],
  );
  const price = quotePrice(settings, vehicles, parsedExpenses, feeBps);
  const chosen = discounts.find((x) => x.key === discountKey);
  const disc = applyDiscount(price.baseCents, chosen, parsedExpenses, feeBps);
  const pnl = servicePnl(disc.baseCents, parsedExpenses, feeBps);
  const addOns = settings.addOns.filter(
    (a) => a.label.trim() && a.cents > 0 && addOnPnl(a, feeBps).ok,
  );

  const missing = [
    !clientName.trim() && "who it's for",
    !address.trim() && "the address",
    vehicles.length === 0 && "a vehicle",
  ].filter(Boolean) as string[];
  const clientUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/detail/${quote.slug}`
      : `/detail/${quote.slug}`;

  /** Vehicles changed: swap the predicted lines for fresh ones, keep anything the partner typed. */
  function setVehiclesAndPredict(next: DetailVehicle[]) {
    setVehicles(next);
    setExpenses((cur) => [
      ...toRows(predictExpenses(settings, next)),
      ...cur.filter((e) => !e.auto),
    ]);
  }

  function addVehicle() {
    setVehiclesAndPredict([
      ...vehicles,
      { key: `v${Date.now().toString(36)}`, name: "", type: "SUV" },
    ]);
  }

  function updateVehicle(i: number, patch: Partial<DetailVehicle>) {
    const next = vehicles.map((v, j) => (j === i ? { ...v, ...patch } : v));
    // Only the type changes the prediction; renaming leaves edited numbers alone.
    if (patch.type) setVehiclesAndPredict(next);
    else setVehicles(next);
  }

  function editExpense(i: number, patch: Partial<Row>) {
    setExpenses(
      expenses.map((x, j) => (j === i ? { ...x, ...patch, auto: false } : x)),
    );
  }

  function payload() {
    return {
      clientName,
      address,
      serviceDate,
      request,
      vehicles,
      expenses: parsedExpenses,
      notes: notes.split("\n"),
      discountKey: chosen ? chosen.key : "",
    };
  }

  function preview() {
    setMessage(null);
    if (missing.length) {
      setMessage({ text: `Add ${missing.join(", ")} first.`, bad: true });
      return;
    }
    start(async () => {
      const res = await saveDetailQuote(quote.id, payload(), false);
      if (!res.ok) return setMessage({ text: res.message, bad: true });
      setPreviewKey(Date.now());
      setStep("preview");
      window.scrollTo(0, 0);
    });
  }

  function approve() {
    setMessage(null);
    start(async () => {
      const res = await saveDetailQuote(quote.id, payload(), true);
      if (!res.ok) {
        setStep("edit");
        return setMessage({ text: res.message, bad: true });
      }
      setStatus("sent");
      setStep("sent");
      router.refresh();
    });
  }

  function saveOnly() {
    setMessage(null);
    start(async () => {
      const res = await saveDetailQuote(quote.id, payload(), false);
      setMessage(
        res.ok ? { text: "Saved." } : { text: res.message, bad: true },
      );
      if (res.ok) router.refresh();
    });
  }

  function remove() {
    // No window.confirm: in-app browsers (Facebook, Messenger, some home-screen
    // apps) silently return false, so the button did nothing. Tap twice instead.
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    start(async () => {
      const res = await deleteDetailQuote(quote.id);
      if (res.ok) {
        router.push("/detail/partner");
        router.refresh();
      } else setMessage({ text: res.message, bad: true });
    });
  }

  function messageText() {
    const first = clientName.trim().split(" ")[0];
    return `Hi${first ? ` ${first}` : ""}, thank you for requesting a quote from Apex Shine Mobile Detailing! Here's your quote. Tap the link below to see it, add any extras you'd like, and approve it:\n\n${clientUrl}\n\nIf you have any questions, feel free to reach out. We look forward to working with you!`;
  }

  async function copy() {
    const text = messageText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this:", text);
    }
  }

  // ------------------------------------------------------------ preview step
  if (step === "preview") {
    return (
      <div
        className="fixed inset-0 flex flex-col"
        style={{ background: "#000" }}
      >
        <div
          className="border-b px-3 py-2 text-center text-sm font-bold uppercase"
          style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
        >
          This is what {clientName.trim().split(" ")[0] || "the client"} will
          see
        </div>
        <iframe
          key={previewKey}
          src={`/detail/${quote.slug}?preview=1&embed=1&t=${previewKey}`}
          className="w-full flex-1 border-0"
          title="Client preview"
        />
        <div
          className="border-t bg-black px-3 py-3"
          style={{ borderColor: GOLD_TEXT }}
        >
          <div className="mx-auto flex max-w-xl gap-2">
            <button
              type="button"
              onClick={() => setStep("edit")}
              disabled={pending}
              className="rounded-xl border px-4 py-4 font-bold uppercase"
              style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
            >
              ← Edit
            </button>
            <button
              type="button"
              onClick={approve}
              disabled={pending || disc.tooBig}
              className="flex-1 rounded-xl py-4 text-base font-black uppercase text-black disabled:opacity-60"
              style={{ background: GOLD }}
            >
              {pending
                ? "Working…"
                : status === "sent"
                  ? "Update client link"
                  : "Approve & send to client"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ sent step
  if (step === "sent") {
    return (
      <div className="min-h-screen w-full" style={{ background: "#000" }}>
        <main
          className="mx-auto w-full max-w-xl px-3 pb-16 pt-4 text-white"
          style={{
            fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          }}
        >
          <ApexHeader right="SENT" />
          <Panel className="mt-6 text-center">
            <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
              Approved. Send it to{" "}
              {clientName.trim().split(" ")[0] || "your client"}.
            </div>
            <p className="mt-2 text-sm text-white/80">
              One tap copies this whole message with the link. Paste it in a
              text to them.
            </p>
            <div
              className="mt-4 whitespace-pre-line break-words rounded-lg border px-3 py-2 text-left text-sm"
              style={inputStyle}
            >
              {messageText()}
            </div>
            <button
              type="button"
              onClick={copy}
              className="mt-3 w-full rounded-xl py-4 text-lg font-black uppercase text-black"
              style={{ background: GOLD }}
            >
              {copied ? "Copied! Paste it in a text" : "Copy text + link"}
            </button>
            <div className="mt-4 flex justify-center gap-6 text-sm">
              <button
                type="button"
                onClick={() => setStep("edit")}
                className="underline"
                style={{ color: GOLD_TEXT }}
              >
                Back to the quote
              </button>
              <Link
                href={"/detail/partner"}
                className="underline"
                style={{ color: GOLD_TEXT }}
              >
                All quotes
              </Link>
            </div>
          </Panel>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------ edit step
  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-40 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <div className="mb-3 flex justify-between text-sm">
          <Link href={"/detail/partner"} style={{ color: GOLD_TEXT }}>
            ← All quotes
          </Link>
          <Link href={`/detail/partner/settings`} style={{ color: GOLD_TEXT }}>
            ⚙ Settings
          </Link>
        </div>
        <ApexHeader right={status === "draft" ? "NEW QUOTE" : "QUOTE"} />

        {status === "sent" && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
          >
            The client link is live. Changes you save show up on it right away.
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
        {locked && quote.kind === "quote" && <DonePanel quote={quote} />}
        {locked && <JobPhotos quote={quote} />}
        {!quote.referredByName && quote.source === "book" && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
          >
            📥 Came in through your booking link
            {quote.affiliateName ? `, sent by ${quote.affiliateName}` : ""}.
            {quote.clientPhone ? ` Text them at ${quote.clientPhone}.` : ""}
          </div>
        )}
        {quote.photos.length > 0 && (
          <div className="mt-3">
            <GoldTab>Their photos</GoldTab>
            <Panel className="rounded-tl-none">
              <div className="grid grid-cols-3 gap-2">
                {quote.photos.map((url, i) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="block aspect-square overflow-hidden rounded-lg bg-white/10"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`Photo ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </a>
                ))}
              </div>
              <p className="mt-2 text-xs text-white/50">
                Tap a photo to open it full size.
              </p>
            </Panel>
          </div>
        )}
        {quote.referredByName && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
          >
            🎁 Referred by {quote.referredByName}. Their friend discount is on
            this quote. Text them at{" "}
            {quote.clientPhone || "the number in the request"}.
          </div>
        )}

        <fieldset disabled={locked || pending} className="contents">
          <div className="mt-5">
            <GoldTab>Who it&apos;s for</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <Field label="Name">
                <input
                  className={input}
                  style={inputStyle}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="First and last name"
                />
              </Field>
              <Field label="Address">
                <input
                  className={input}
                  style={inputStyle}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, city, ZIP"
                  autoComplete="street-address"
                />
              </Field>
              <Field
                label="Service date"
                hint="(optional, set it once they accept)"
              >
                <input
                  className={input}
                  style={inputStyle}
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  placeholder="Leave blank for TBD"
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

          <div className="mt-5">
            <GoldTab>Vehicles</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              {vehicles.length === 0 && (
                <p className="text-sm text-white/60">No vehicles yet.</p>
              )}
              {vehicles.map((v, i) => (
                <div key={v.key} className="flex items-center gap-2">
                  <VehiclePhoto vehicle={v} small />
                  <div className="grid flex-1 grid-cols-1 gap-2">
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
                        <option key={t} value={t}>
                          {t} · {shortMoney(settings.vehicles[t].priceCents)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setVehiclesAndPredict(vehicles.filter((_, j) => j !== i))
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

          <div className="mt-5">
            <GoldTab>Expenses</GoldTab>
            <Panel className="space-y-2 rounded-tl-none">
              <p className="text-sm text-white/70">
                Filled in from your Settings. Change any number, or add an
                expense this job has.
              </p>
              {expenses.map((e, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[1fr_6.5rem_auto] items-center gap-2"
                >
                  <div className="relative">
                    <input
                      className={input}
                      style={inputStyle}
                      value={e.label}
                      placeholder="What is it?"
                      onChange={(ev) =>
                        editExpense(i, { label: ev.target.value })
                      }
                    />
                    {e.auto && (
                      <span className="pointer-events-none absolute -top-2 right-2 rounded bg-black px-1 text-[10px] uppercase text-white/50">
                        predicted
                      </span>
                    )}
                  </div>
                  <MoneyInput
                    value={e.amount}
                    onChange={(v) => editExpense(i, { amount: v })}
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
              <button
                type="button"
                onClick={() =>
                  setExpenses([...expenses, { label: "", amount: "" }])
                }
                className="w-full rounded-lg border border-dashed py-2.5 text-sm font-bold uppercase"
                style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
              >
                + Add expense
              </button>
            </Panel>
          </div>

          {discounts.length > 0 && (
            <div className="mt-5">
              <GoldTab>Discount</GoldTab>
              <Panel className="space-y-2 rounded-tl-none">
                <select
                  className={input}
                  style={inputStyle}
                  value={chosen ? chosen.key : ""}
                  onChange={(e) => setDiscountKey(e.target.value)}
                >
                  <option value="">No discount</option>
                  {discounts.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label} ({discountLabel(d)})
                    </option>
                  ))}
                </select>
                {disc.tooBig && (
                  <p className="rounded border border-red-400/70 px-2 py-1 text-xs text-red-300">
                    This discount takes the job under 50%. The most you can take
                    off is {money(disc.maxOffCents)}. Pick a smaller one to send
                    it.
                  </p>
                )}
              </Panel>
            </div>
          )}

          <div className="mt-5">
            <GoldTab>Profit & loss</GoldTab>
            <Panel className="rounded-tl-none text-[15px]">
              <div className="flex justify-between py-1">
                <span>
                  Price{" "}
                  {vehicles.length > 1 ? `(${vehicles.length} vehicles)` : ""}
                </span>
                <span className="font-bold">
                  {money(
                    disc.discount ? disc.discount.beforeCents : price.baseCents,
                  )}
                </span>
              </div>
              {disc.discount && (
                <div className="flex justify-between py-1 text-green-400">
                  <span>
                    {disc.discount.label} ({discountLabel(disc.discount)})
                  </span>
                  <span>−{money(disc.discount.cents)}</span>
                </div>
              )}
              {price.raised && (
                <p className="mb-1 rounded border border-amber-400/60 px-2 py-1 text-xs text-amber-300">
                  Your Settings price is {money(price.listCents)}, but this
                  job&apos;s expenses would drop you under 50%, so it&apos;s
                  raised to {money(price.baseCents)}.
                </p>
              )}
              <div className="flex justify-between py-1 text-white/80">
                <span>🔒 Card fee (2.9% + 30¢)</span>
                <span>−{money(pnl.stripeCents)}</span>
              </div>
              <div className="flex justify-between py-1 text-white/80">
                <span>🔒 Platform fee ({feePct}%)</span>
                <span>−{money(pnl.feeCents)}</span>
              </div>
              {parsedExpenses.map((e, i) => (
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
                    style={{ color: GOLD_TEXT }}
                  >
                    {money(pnl.grossCents)}
                  </span>{" "}
                  <span className="font-bold text-green-400">
                    {disc.baseCents > 0
                      ? `${Math.round(pnl.margin * 100)}%`
                      : ""}
                  </span>
                </span>
              </div>
              {addOns.length > 0 && (
                <div className="mt-3 border-t border-white/20 pt-2 text-sm text-white/70">
                  <div
                    className="mb-1 text-xs font-bold uppercase"
                    style={{ color: GOLD_TEXT }}
                  >
                    Add-ons the client can pick
                  </div>
                  {addOns.map((a) => (
                    <div key={a.key} className="flex justify-between">
                      <span>{a.label}</span>
                      <span>
                        {shortMoney(a.cents)} · keep{" "}
                        {Math.round(addOnPnl(a, feeBps).margin * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs text-white/50">
                Prices and add-ons come from{" "}
                <Link href={`/detail/partner/settings`} className="underline">
                  Settings
                </Link>
                . The card fee and platform fee are on every sale and can&apos;t
                be changed.
              </p>
            </Panel>
          </div>

          <div className="mt-5">
            <GoldTab>Notes</GoldTab>
            <Panel className="rounded-tl-none">
              <textarea
                className={input}
                style={inputStyle}
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Anything the client should know, one per line"
              />
            </Panel>
          </div>
        </fieldset>

        {message && (
          <p
            className={`mt-4 text-center text-sm ${message.bad ? "text-red-400" : "text-green-400"}`}
          >
            {message.text}
          </p>
        )}

        {!locked && (
          <div className="mt-6 flex justify-center gap-6 text-sm">
            <button
              type="button"
              onClick={saveOnly}
              disabled={pending}
              className="underline"
              style={{ color: GOLD_TEXT }}
            >
              Save for later
            </button>
            {status !== "paid" && (
              <button
                type="button"
                onClick={remove}
                disabled={pending}
                className={
                  confirmDelete
                    ? "rounded border border-red-400 px-2 py-1 font-bold text-red-300"
                    : "text-white/50 underline"
                }
              >
                {confirmDelete
                  ? status === "sent"
                    ? "Tap again: the client's link stops working"
                    : "Tap again to delete"
                  : "Delete quote"}
              </button>
            )}
          </div>
        )}

        {!locked && (
          <div
            className="fixed inset-x-0 bottom-0 z-10 border-t bg-black/95 px-3 py-3 backdrop-blur"
            style={{ borderColor: GOLD_TEXT }}
          >
            <div className="mx-auto max-w-xl">
              <div className="flex gap-2">
                {status === "sent" && (
                  <button
                    type="button"
                    onClick={copy}
                    className="rounded-xl border px-4 py-4 text-sm font-bold uppercase"
                    style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                  >
                    {copied ? "Copied!" : "Copy link"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={preview}
                  disabled={pending}
                  className="flex-1 rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
                  style={{ background: GOLD }}
                >
                  {pending
                    ? "Working…"
                    : status === "sent"
                      ? "Preview changes →"
                      : "Preview & send →"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
