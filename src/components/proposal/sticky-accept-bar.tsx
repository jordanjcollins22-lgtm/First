"use client";

import { useEffect, useState, type RefObject } from "react";
import { Timer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useLeft } from "@/components/proposal/same-day-banner";

const money = (cents: number) => `$${Math.round(cents / 100).toLocaleString()}`;
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Accept and pay, always on screen while the client reads.
 *
 * The real Accept sits under the terms at the very end of the page, four to
 * six phone screens down, and a client ready to book had to scroll past
 * everything to find it. This bar rides the bottom of the screen with the
 * price, and gets out of the way once the real buttons are in view so the
 * same choice is never on screen twice.
 */
export function StickyAcceptBar({
  watchRef,
  fullCents,
  todayCents,
  sameDayEndsAt,
  needsOption,
  pending,
  error,
  liftForPreview,
  onAccept,
  onChooseOption,
}: {
  /** The real Accept buttons: the bar hides while they are on screen. */
  watchRef: RefObject<HTMLElement | null>;
  /** Their price with what they have picked, or null until an option is picked. */
  fullCents: number | null;
  /** Today's price under the same-day offer, or null when there is none. */
  todayCents: number | null;
  sameDayEndsAt: string | null;
  /** More than one option and none picked yet: the button takes them to pick. */
  needsOption: boolean;
  pending: boolean;
  error: string | null;
  /** The office's preview has its own Send bar at the bottom; sit above it. */
  liftForPreview: boolean;
  onAccept: () => void;
  onChooseOption: () => void;
}) {
  const [buttonsInView, setButtonsInView] = useState(false);
  const left = useLeft(sameDayEndsAt ? Date.parse(sameDayEndsAt) : 0);
  const offerOn = Boolean(sameDayEndsAt) && todayCents != null && !left?.over;

  useEffect(() => {
    const el = watchRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setButtonsInView(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [watchRef]);

  if (buttonsInView) return null;

  return (
    <div
      className={`sticky z-30 -mx-4 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur ${
        liftForPreview ? "bottom-28" : "bottom-0"
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {needsOption || fullCents == null ? (
            <p className="text-sm font-semibold leading-tight">Pick the option that suits you</p>
          ) : offerOn ? (
            <>
              <p className="text-lg font-bold leading-tight">
                {money(todayCents!)}{" "}
                <span className="text-sm font-normal text-muted-foreground line-through">{money(fullCents)}</span>
              </p>
              <p className="flex items-center gap-1 text-xs font-semibold text-amber-700">
                <Timer className="h-3.5 w-3.5" />
                {left ? `Book today, ${left.h}:${pad(left.m)}:${pad(left.s)} left` : "Book today"}
              </p>
            </>
          ) : (
            <>
              <p className="text-lg font-bold leading-tight">{money(fullCents)}</p>
              <p className="text-xs text-muted-foreground">Total for the work above</p>
            </>
          )}
        </div>
        <Button
          type="button"
          size="xl"
          className="shrink-0"
          disabled={pending}
          onClick={needsOption ? onChooseOption : onAccept}
        >
          {needsOption ? "Choose an option" : "Accept and pay"}
        </Button>
      </div>
      {!needsOption && (
        <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
          Accepting agrees to the scope and the{" "}
          <a href="#proposal-terms" className="underline">
            terms on this page
          </a>
          , then takes you to pay.
        </p>
      )}
      {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
    </div>
  );
}
