"use client";

import { useState, useSyncExternalStore, useTransition } from "react";

const noop = () => () => {};
import {
  cancelDetailPlan,
  startDetailPlanCheckout,
} from "@/lib/actions/detail-after-actions";
import { shortMoney, slotLabel, type DetailQuote } from "@/lib/detail-quotes";
import {
  Check,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
} from "@/components/detail/apex-ui";

export interface PlanVisit {
  slug: string;
  bookedFor: string | null;
  paidAt: string | null;
}

/**
 * The client's page once Apex marks the detail done (Jordan 2026-12-19):
 * thank you, the Monthly plan, and their own refer-a-friend link.
 */
export function AfterDetail({
  quote,
  visits,
  preview = false,
}: {
  quote: DetailQuote;
  visits: PlanVisit[];
  preview?: boolean;
}) {
  const first = quote.clientName.trim().split(" ")[0];
  return (
    <>
      <Panel className="mt-4 text-center">
        <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
          All done{first ? `, ${first}` : ""}. Thank you!
        </div>
        <p className="mt-1 text-sm text-white/85">
          We hope you love how it turned out. Here&apos;s how to keep it this
          way.
        </p>
      </Panel>
      {quote.plan?.status === "active" ? (
        <OnPlan quote={quote} visits={visits} />
      ) : (
        quote.monthlyOffer && <PlanOffer quote={quote} preview={preview} />
      )}
      {quote.referral.enabled && <ReferFriend quote={quote} />}
    </>
  );
}

function PlanOffer({
  quote,
  preview,
}: {
  quote: DetailQuote;
  preview: boolean;
}) {
  const offer = quote.monthlyOffer!;
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const saves = offer.oneTimeCents - offer.cents;
  const many = quote.vehicles.length > 1;

  function join() {
    setError(null);
    if (preview) {
      setError("Preview only. On the client's page this opens the card form.");
      return;
    }
    start(async () => {
      const res = await startDetailPlanCheckout(quote.slug);
      if (res.ok) window.location.href = res.url;
      else setError(res.message);
    });
  }

  return (
    <div className="mt-4">
      <GoldTab>Keep it this clean</GoldTab>
      <Panel className="rounded-tl-none">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-xl font-black">{offer.title}</div>
            <div className="text-sm text-white/70">
              {many ? `All ${quote.vehicles.length} vehicles` : "Your vehicle"},
              every month
            </div>
          </div>
          <div className="text-right">
            <div className="text-3xl font-black" style={{ color: GOLD_TEXT }}>
              {shortMoney(offer.cents)}
              <span className="text-base font-bold text-white/70">/mo</span>
            </div>
            {saves > 0 && (
              <div className="text-xs text-white/60 line-through">
                {shortMoney(offer.oneTimeCents)} one-time
              </div>
            )}
          </div>
        </div>
        <ul className="mt-3 space-y-1.5 text-[15px]">
          {offer.includes.map((x) => (
            <li key={x} className="flex gap-2">
              <Check />
              <span>{x}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={join}
          disabled={pending}
          className="mt-4 w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
          style={{ background: GOLD }}
        >
          {pending ? "Opening…" : `Start ${offer.title} →`}
        </button>
        <p className="mt-2 text-center text-xs text-white/60">
          Billed today, then once a month. After each payment you pick your day.
          Cancel anytime from this page.
        </p>
        {error && (
          <p className="mt-2 text-center text-sm text-red-400">{error}</p>
        )}
      </Panel>
    </div>
  );
}

function OnPlan({
  quote,
  visits,
}: {
  quote: DetailQuote;
  visits: PlanVisit[];
}) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const next = visits.find((v) => !v.bookedFor);
  const booked = visits.filter((v) => v.bookedFor);

  function cancel() {
    // Tap twice, no window.confirm: in-app browsers swallow it.
    if (!confirm) return setConfirm(true);
    start(async () => {
      const res = await cancelDetailPlan(quote.slug);
      if (res.ok) setCancelled(true);
      else setMsg(res.message);
    });
  }

  return (
    <div className="mt-4">
      <GoldTab>Your plan</GoldTab>
      <Panel className="rounded-tl-none">
        <div className="text-xl font-black">
          {cancelled
            ? "Your plan is cancelled."
            : `You're on ${quote.monthlyOffer?.title ?? "the monthly plan"}: ${shortMoney(quote.plan!.monthlyCents)}/mo`}
        </div>
        {!cancelled && next && (
          <a
            href={`/detail/${next.slug}`}
            className="mt-3 block w-full rounded-xl py-4 text-center text-lg font-black uppercase text-black"
            style={{ background: GOLD }}
          >
            Pick this month&apos;s day →
          </a>
        )}
        {booked.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-white/80">
            {booked.map((v) => (
              <li key={v.slug}>✓ Booked: {slotLabel(v.bookedFor!)}</li>
            ))}
          </ul>
        )}
        {!cancelled && (
          <button
            type="button"
            onClick={cancel}
            disabled={pending}
            className={`mt-4 text-sm ${confirm ? "rounded border border-red-400 px-2 py-1 font-bold text-red-300" : "text-white/50 underline"}`}
          >
            {pending
              ? "Cancelling…"
              : confirm
                ? "Tap again to cancel the plan"
                : "Cancel plan"}
          </button>
        )}
        {msg && <p className="mt-2 text-sm text-red-400">{msg}</p>}
      </Panel>
    </div>
  );
}

function ReferFriend({ quote }: { quote: DetailQuote }) {
  const [copied, setCopied] = useState(false);
  const r = quote.referral;
  // The full address only once in the browser, so server and client render the same.
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "https://app.jslandscapingmd.com",
  );
  const link = `${origin}/detail/friend/${quote.slug}`;
  const message = `I just had my car detailed by Apex Shine Mobile Detailing and it looks brand new. They come to you. Use my link to get ${shortMoney(r.friendOffCents)} off your first detail: ${link}`;

  async function share() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ text: message });
        return;
      } catch {
        // Closed the share sheet: fall through to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this:", message);
    }
  }

  return (
    <div className="mt-4">
      <GoldTab>Refer a friend</GoldTab>
      <Panel className="rounded-tl-none text-center">
        <div className="text-2xl font-black">
          Give {shortMoney(r.friendOffCents)}, get {shortMoney(r.rewardCents)}
        </div>
        <p className="mt-1 text-sm text-white/80">
          Your friends get {shortMoney(r.friendOffCents)} off their first
          detail. You get {shortMoney(r.rewardCents)} off your next one for
          every friend who books.
        </p>
        <div className="mt-3 break-all rounded-lg border border-white/20 px-3 py-2 text-sm text-white/80">
          {link}
        </div>
        <button
          type="button"
          onClick={share}
          className="mt-3 w-full rounded-xl border py-3 font-black uppercase"
          style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
        >
          {copied ? "Copied! Paste it in a text" : "Share my link"}
        </button>
      </Panel>
    </div>
  );
}
