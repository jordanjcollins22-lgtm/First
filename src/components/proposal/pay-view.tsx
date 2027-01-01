"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { surchargeCents, surchargeNotice } from "@/lib/card-surcharge";
import { BANK_PAY_NOTICE } from "@/lib/bank-fee";
import {
  optionsAfterAccept,
  type AcceptanceContext,
  type PaymentOption,
} from "@/lib/acceptance-path";
import {
  chooseOfflinePayment,
  choosePaymentPath,
  startProposalPayment,
} from "@/lib/actions/public-proposal-actions";
import type { OfflineMethod } from "@/lib/collect-payment";
import { PREVIEW_BLOCKED, schedulePath } from "@/lib/proposal-flow";
import { SameDayBanner } from "@/components/proposal/same-day-banner";
import { checkTipAmount, type TipOption } from "@/lib/tips";
import { PayInPlace } from "@/components/proposal/pay-in-place";

function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}


/**
 * One question, one screen, one tap.
 *
 * Paying in full is a single button that opens the card form. Splitting it
 * needs a number first, so the counts are on the card rather than behind a
 * second tap, and the button under them commits.
 */
export function PayView({
  token,
  context,
  organizationName,
  preview,
  canCharge,
  publishableKey,
  returnUrl,
  sameDayEndsAt = null,
  sameDayCents = 0,
  sameDaySalting = true,
  tipOptions = null,
  finalInvoice = false,
  depositNote = null,
  autoStart = false,
}: {
  /** Came from Accept and pay: open the card checkout straight away. */
  autoStart?: boolean;
  /** Set when what is taken now is a deposit, not the whole price. */
  depositNote?: string | null;
  /** Suggested tips, when this page asks for one (final invoices). Null hides the tip box. */
  tipOptions?: TipOption[] | null;
  /** The bill for finished work rather than a deposit on a new job. */
  finalInvoice?: boolean;
  /** False when the free salting was switched off on this proposal. */
  sameDaySalting?: boolean;
  /** The same-day 10% in the price shown, which cash or check gives back. */
  sameDayCents?: number;
  /** Accepted with the same-day bonus, still unpaid: when it ends. */
  sameDayEndsAt?: string | null;
  token: string;
  context: AcceptanceContext;
  organizationName: string;
  preview: boolean;
  /** False when we cannot take a card yet and will invoice instead. */
  canCharge: boolean;
  /** Empty when we cannot take a card on this page and must redirect. */
  publishableKey: string;
  returnUrl: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Once this is set the wallets are on screen and the options are behind
  // them, because a list of choices above a card form is a chance to change
  // your mind while holding your phone to your face.
  const [paying, setPaying] = useState<{ clientSecret: string; amount: number } | null>(null);
  // Cash or check: the choice, then the confirmation before moving on.
  const [offline, setOffline] = useState<"closed" | "choosing" | "done">("closed");
  const [offlineMessage, setOfflineMessage] = useState<string | null>(null);
  // The tip, in cents. Zero is "no tip", which is the default: a tip box
  // that starts on an amount is a tip somebody did not choose to leave.
  const [tipCents, setTipCents] = useState(0);
  const [customTip, setCustomTip] = useState("");
  const [tipError, setTipError] = useState<string | null>(null);
  // A final invoice asks how they want to pay first, then shows only that
  // way. Two payment panels at once read as two bills.
  const stepped = finalInvoice;
  const [method, setMethod] = useState<"card" | "bank" | "cash" | null>(null);
  const shows = (m: "card" | "bank" | "cash") => !stepped || method === m;

  function pickMethod(m: "card" | "bank" | "cash" | null) {
    setError(null);
    setMethod(m);
    setOffline(m === "cash" ? "choosing" : "closed");
    if (m !== "card") pickTip(0);
  }
  // Shown in the internal preview too, so the office sees what the client will.
  const asksForTip = Boolean(tipOptions && tipOptions.length > 0 && (canCharge || preview));

  function pickTip(cents: number) {
    setCustomTip("");
    setTipError(null);
    setTipCents(cents);
  }

  function typeTip(value: string) {
    setCustomTip(value);
    if (!value.trim()) {
      setTipError(null);
      setTipCents(0);
      return;
    }
    const checked = checkTipAmount(value);
    if (checked.ok) {
      setTipError(null);
      setTipCents(checked.cents);
    } else {
      setTipError(checked.message);
      setTipCents(0);
    }
  }

  function chooseOffline(method: OfflineMethod) {
    if (preview) {
      setError(PREVIEW_BLOCKED);
      return;
    }
    setError(null);
    setBusyId(method);
    start(async () => {
      const result = await chooseOfflinePayment({ token, method });
      setBusyId(null);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOfflineMessage(result.message);
      setOffline("done");
      setTimeout(() => router.push(result.next), 2500);
    });
  }

  const options = optionsAfterAccept(context);

  // Accept and pay: the tap on the proposal was the tap on Pay, so the card
  // sheet opens by itself. The ?go=card comes off the address first, so the
  // browser's Back from Stripe lands on this page with the other ways to
  // pay rather than opening the sheet again.
  const autoStarted = useRef(false);
  const autoOption = autoStart ? options.find((o) => o.id === "full") : undefined;
  const [opening, setOpening] = useState(Boolean(autoOption));
  useEffect(() => {
    if (!autoOption || autoStarted.current) return;
    autoStarted.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    choose(autoOption, false, false, () => setOpening(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  function choose(option: PaymentOption, overTime = false, byBank = false, onStopped?: () => void) {
    if (preview) {
      setError(PREVIEW_BLOCKED);
      return;
    }
    setError(null);
    setBusyId(overTime ? "over_time" : byBank ? "bank" : option.id);

    // A tip rides on the card payment for the whole amount only. The bank
    // and Klarna pay the bill; a tip on those is left at the door.
    const tip = asksForTip && option.id === "full" && !overTime && !byBank ? tipCents : 0;
    if (tip > 0 && tipError) {
      setBusyId(null);
      setError(tipError);
      return;
    }

    // Straight to the wallet sheet where we can. The redirect below is the
    // fallback for a business that has not put its publishable key in yet.
    // A tip always goes through checkout, where it is a line of its own.
    if (publishableKey && tip === 0) {
      start(async () => {
        const result = await startProposalPayment({
          token,
          pathId: option.id,
          instalments: 1,
          overTime,
          byBank,
        });
        setBusyId(null);
        onStopped?.();
        if (result.ok) setPaying({ clientSecret: result.clientSecret, amount: result.amountCents });
        else setError(result.message);
      });
      return;
    }

    start(async () => {
      const result = await choosePaymentPath({
        token,
        pathId: option.id,
        // One. Splitting is arranged by the office against an invoice now,
        // not chosen by a client on the proposal page.
        instalments: 1,
        overTime,
        byBank,
        tipCents: tip,
      });
      if (!result.ok) {
        setBusyId(null);
        onStopped?.();
        setError(result.message);
        return;
      }
      // Straight to the card form. Their browser fills it in for them there,
      // which is the whole reason it is Stripe's page and not ours.
      if (result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
        return;
      }
      router.push(result.next ?? schedulePath(token));
    });
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-4 py-10">
      <div className="text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary">
          {organizationName}
        </p>
        {/* Not "how would you like to pay" any more. There is one way, and
            asking a question with one answer reads like something is
            missing. */}
        <h1 className="mt-1 text-2xl font-bold">{finalInvoice ? "Final invoice" : "Last step"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {finalInvoice
            ? `Your balance for the finished work is ${money(context.totalCents)}.`
            : depositNote
              ? `Your deposit today is ${money(context.totalCents)}.`
              : "Settle up and pick the day you would like us."}
        </p>
        {depositNote && !finalInvoice && <p className="mt-1 text-sm text-muted-foreground">{depositNote}</p>}
      </div>

      {sameDayEndsAt && !paying && <SameDayBanner mode="kept" salting={sameDaySalting} endsAt={sameDayEndsAt} todayCents={null} fullCents={null} />}

      {preview && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-center text-xs font-semibold text-amber-700">
          Internal preview. Nothing here charges anybody.
        </div>
      )}

      {opening && !paying ? (
        // Between the Accept and pay tap and Stripe's sheet: one line, not
        // a page of buttons that would be gone again in a second.
        <p className="text-center text-base font-medium text-muted-foreground">Opening secure checkout…</p>
      ) : paying ? (
        <PayInPlace
          publishableKey={publishableKey}
          clientSecret={paying.clientSecret}
          amountLabel={money(paying.amount)}
          returnUrl={returnUrl}
        />
      ) : (
        <>
      {stepped && method === null && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4">
          <p className="font-semibold">How would you like to pay?</p>
          <Button type="button" size="xl" className="w-full" onClick={() => pickMethod("card")}>
            Card, Apple Pay or Google Pay
          </Button>
          {canCharge && (
            <Button type="button" size="xl" variant="outline" className="w-full" onClick={() => pickMethod("bank")}>
              Bank transfer (no fee)
            </Button>
          )}
          <Button type="button" size="xl" variant="outline" className="w-full" onClick={() => pickMethod("cash")}>
            Cash or check
          </Button>
        </div>
      )}

      {asksForTip && shows("card") && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4">
          <div>
            <p className="font-semibold">Add a tip for the crew</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Optional. Every dollar goes to the people who did the work.
            </p>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Button
              type="button"
              size="lg"
              variant={tipCents === 0 && !customTip ? "default" : "outline"}
              onClick={() => pickTip(0)}
            >
              No tip
            </Button>
            {tipOptions!.map((tip) => (
              <Button
                key={tip.cents}
                type="button"
                size="lg"
                variant={tipCents === tip.cents && !customTip ? "default" : "outline"}
                className="flex h-auto flex-col py-2"
                onClick={() => pickTip(tip.cents)}
              >
                <span>{tip.label}</span>
                {tip.note && <span className="text-[11px] font-normal opacity-80">{tip.note}</span>}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Other amount $</span>
            <input
              type="text"
              inputMode="decimal"
              value={customTip}
              onChange={(e) => typeTip(e.target.value)}
              placeholder="0"
              aria-label="Tip amount"
              className="h-10 w-28 rounded-lg border border-border bg-background px-3 text-base"
            />
          </label>
          {tipError && <p className="text-sm text-destructive">{tipError}</p>}
        </div>
      )}

      {shows("card") && options.map((option) => {
        const amount = option.keepsDiscount
          ? context.totalCents
          : context.totalCents + context.discountCents;
        return (
          <div
            key={option.id}
            className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4"
          >
            <div>
              <p className="font-semibold">{finalInvoice && option.id === "full" ? "Pay by card" : option.label}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {finalInvoice && option.id === "full"
                  ? "Card, Apple Pay or Google Pay on the next screen. Your receipt is emailed to you."
                  : option.detail}
              </p>
            </div>

            <Button
              type="button"
              size="xl"
              variant={option.id === "full" ? "default" : "outline"}
              className="w-full"
              disabled={pending}
              onClick={() => choose(option)}
            >
              {busyId === option.id
                ? canCharge
                  ? "Opening secure checkout…"
                  : "Just a moment…"
                : asksForTip && option.id === "full" && tipCents > 0
                  ? `Pay ${money(amount)} + ${money(tipCents)} tip by card`
                  : `${canCharge ? "Pay" : "Confirm"} ${money(amount)}${asksForTip && option.id === "full" ? " by card" : ""}`}
            </Button>

            {/* Before the tap, never on the receipt. A surcharge has to be
                disclosed ahead of the payment, and somebody who would rather
                write a cheque deserves to know that in time to. */}
            {canCharge && surchargeCents(amount) > 0 && (
              <p className="text-center text-xs text-muted-foreground">
                {surchargeNotice(amount)}
                {asksForTip && option.id === "full" && " No fee on the tip."}
              </p>
            )}
          </div>
        );
      })}

      {/* Paying straight from their bank (ACH), free to the client, for
          somebody who would otherwise write a check and drive it over. Only on the in-page form, which is where the bank sign-in
          lives. */}
      {canCharge && shows("bank") && options.some((o) => o.id === "full") && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4">
          <div>
            <p className="font-semibold">Pay from your bank</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{BANK_PAY_NOTICE}</p>
          </div>
          <Button
            type="button"
            size="xl"
            variant="outline"
            className="w-full"
            disabled={pending}
            onClick={() => choose(options.find((o) => o.id === "full")!, false, true)}
          >
            {busyId === "bank"
              ? "Opening bank payment…"
              : `Pay ${money(context.totalCents)} by bank transfer`}
          </Button>
        </div>
      )}

      {/* Paying over time: the lender pays us in full now and the client
          pays them monthly, so nothing here commits the business to terms.
          Only where we can take a payment at all. */}
      {/* Not on a final invoice: the work is done and the bill is small. */}
      {canCharge && !finalInvoice && options.some((o) => o.id === "full") && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4">
          <div>
            <p className="font-semibold">Pay over time</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Split {money(context.totalCents)} into smaller payments with Klarna. Klarna checks eligibility and shows your
              monthly amount before you agree to anything.
            </p>
          </div>
          <Button
            type="button"
            size="xl"
            variant="outline"
            className="w-full"
            disabled={pending}
            onClick={() => choose(options.find((o) => o.id === "full")!, true)}
          >
            {busyId === "over_time" ? "Opening Klarna…" : "Pay over time"}
          </Button>
        </div>
      )}

      {/* The other way to pay, for the client who would rather not pay a
          card fee. Off to the side until asked for: the card button is the
          one most people want, and a choice presented as equal gets taken
          by people who did not mean to. */}
      {stepped && method !== "cash" ? null : offline === "done" && offlineMessage ? (
        <div className="rounded-2xl border border-primary/40 bg-primary/5 p-4 text-center text-sm">{offlineMessage}</div>
      ) : offline === "choosing" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4">
          <div>
            <p className="font-semibold">Pay by cash or check</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              No card fee. Your account manager will arrange a time to collect {money(context.totalCents + (sameDayEndsAt ? sameDayCents : 0))}.
            </p>
            {sameDayEndsAt && sameDayCents > 0 && (
              <p className="mt-1 text-sm font-medium text-amber-700">
                Cash or check is the full price. The 10% off{sameDaySalting ? " and free salting are" : " is"} for paying online today.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="lg" variant="outline" disabled={pending} onClick={() => chooseOffline("check")}>
              {busyId === "check" ? "Just a moment…" : "Check"}
            </Button>
            <Button type="button" size="lg" variant="outline" disabled={pending} onClick={() => chooseOffline("cash")}>
              {busyId === "cash" ? "Just a moment…" : "Cash"}
            </Button>
          </div>
          {!stepped && (
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setOffline("closed")}>
              Never mind, I&apos;ll pay by card
            </button>
          )}
        </div>
      ) : (
        <button type="button" className="text-center text-sm text-primary underline" onClick={() => setOffline("choosing")}>
          Rather pay by cash or check?
        </button>
      )}

      {stepped && method !== null && offline !== "done" && (
        <button type="button" className="text-center text-sm text-primary underline" onClick={() => pickMethod(null)}>
          Change how I pay
        </button>
      )}

        </>
      )}

      {error && <p className="text-center text-sm text-destructive">{error}</p>}

      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <Lock className="h-3.5 w-3.5" />
        {canCharge
          ? "Card, Apple Pay, Google Pay and bank transfer, handled by Stripe."
          : "We will email your invoice, and a team member will reach out to get you booked in."}
      </p>
    </div>
  );
}
