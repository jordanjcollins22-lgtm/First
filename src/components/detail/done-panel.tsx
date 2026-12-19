"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { markDetailDone } from "@/lib/actions/detail-after-actions";
import { shortMoney, type DetailQuote } from "@/lib/detail-quotes";
import { GOLD, GOLD_TEXT, Panel } from "@/components/detail/apex-ui";

const noop = () => () => {};

/**
 * On a paid job: Apex taps Done when the detail is finished. That turns the
 * client's page into the after-detail page (monthly plan + refer a friend) and
 * gives Apex the thank-you text to send with the link.
 */
export function DonePanel({ quote }: { quote: DetailQuote }) {
  // Built in the browser only after hydrating, so server and client render the same.
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "https://app.jslandscapingmd.com",
  );
  const clientUrl = `${origin}/detail/${quote.slug}`;
  const router = useRouter();
  const [doneAt, setDoneAt] = useState(quote.doneAt);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const first = quote.clientName.trim().split(" ")[0];
  const offer = quote.monthlyOffer;
  const r = quote.referral;
  const text = [
    `Hi${first ? ` ${first}` : ""}, thank you for choosing Apex Shine today! We hope you love how it turned out.`,
    offer && !quote.plan
      ? `Want it to stay this clean? Our ${offer.title} plan is ${shortMoney(offer.cents)}/month and you can cancel anytime.`
      : "",
    r.enabled
      ? `Know someone who'd like this? Your link gives friends ${shortMoney(r.friendOffCents)} off, and you get ${shortMoney(r.rewardCents)} off your next detail for each one who books.`
      : "",
    `Everything is here: ${clientUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  function mark(done: boolean) {
    setError(null);
    start(async () => {
      const res = await markDetailDone(quote.id, done);
      if (res.ok) {
        setDoneAt(res.doneAt);
        router.refresh();
      } else setError(res.message);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this:", text);
    }
  }

  if (!doneAt)
    return (
      <Panel className="mt-3">
        <div className="text-sm text-white/80">
          Finished the detail? Tap Done. Their page then offers the monthly plan
          and their refer-a-friend link.
        </div>
        <button
          type="button"
          onClick={() => mark(true)}
          disabled={pending}
          className="mt-3 w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
          style={{ background: GOLD }}
        >
          {pending ? "Saving…" : "✓ Detail done"}
        </button>
        {error && (
          <p className="mt-2 text-center text-sm text-red-400">{error}</p>
        )}
      </Panel>
    );

  return (
    <Panel className="mt-3">
      <div className="text-sm font-bold text-green-400">
        ✓ Done.{" "}
        {quote.plan?.status === "active"
          ? `On the monthly plan (${shortMoney(quote.plan.monthlyCents)}/mo).`
          : "Send them this so they see the monthly plan and their friend link:"}
      </div>
      <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-white/15 p-2 text-sm text-white/85">
        {text}
      </pre>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={copy}
          className="flex-1 rounded-xl py-3 font-black uppercase text-black"
          style={{ background: GOLD }}
        >
          {copied ? "Copied!" : "Copy text"}
        </button>
        <button
          type="button"
          onClick={() => mark(false)}
          disabled={pending}
          className="rounded-xl border px-4 py-3 text-sm font-bold uppercase"
          style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
        >
          Undo
        </button>
      </div>
      {error && (
        <p className="mt-2 text-center text-sm text-red-400">{error}</p>
      )}
    </Panel>
  );
}
