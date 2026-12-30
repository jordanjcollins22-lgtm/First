"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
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
 *
 * Pinned with position: fixed, not sticky. As a sticky element at the end of
 * the column it was laid out in the page flow, and iPhone Safari drew it at
 * that spot (the middle of the screen) whenever it came back after hiding,
 * then let it scroll with the page. Fixed keeps it glued to the bottom of the
 * screen, a spacer of the same height keeps the end of the page readable, and
 * it slides out instead of unmounting so nothing in the page jumps.
 */
export function StickyAcceptBar({
  watchRef,
  fullCents,
  todayCents,
  sameDayEndsAt,
  needsOption,
  fromCents,
  pending,
  error,
  liftForPreview,
  onAccept,
  onChooseOption,
  wasCents = null,
  discountNote = null,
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
  /** The cheapest package, shown while none is picked. */
  fromCents?: number | null;
  pending: boolean;
  error: string | null;
  /** The office preview's Send bar is pinned at the bottom; sit above it. */
  liftForPreview: boolean;
  onAccept: () => void;
  onChooseOption: () => void;
  /** The price before a discount already on the proposal, shown crossed out. */
  wasCents?: number | null;
  /** What that discount is, e.g. "20% same-day discount, book by midnight tonight". */
  discountNote?: string | null;
}) {
  const [buttonsInView, setButtonsInView] = useState(false);
  const [typing, setTyping] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const [sendBarHeight, setSendBarHeight] = useState(0);
  const barRef = useRef<HTMLDivElement | null>(null);
  const left = useLeft(sameDayEndsAt ? Date.parse(sameDayEndsAt) : 0);
  const offerOn = Boolean(sameDayEndsAt) && todayCents != null && !left?.over;

  useEffect(() => {
    const el = watchRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setButtonsInView(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [watchRef]);

  // Out of the way while they type a message: on a phone the keyboard pushes
  // a fixed bar up over the very box they are typing in.
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "checkbox" && (t as HTMLInputElement).type !== "radio") || t.isContentEditable);
    const onIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  // Its own height, for the spacer that keeps the end of the page clear.
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBarHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // In the office preview, sit exactly on top of the Send to client bar.
  useEffect(() => {
    if (!liftForPreview) return;
    const el = document.querySelector<HTMLElement>("[data-preview-send-bar]");
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setSendBarHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [liftForPreview]);

  const hidden = buttonsInView || typing;

  return (
    <>
    {/* Holds the bar's room at the end of the page so it never covers the last lines. */}
    <div aria-hidden style={{ height: barHeight }} className="-mt-8 shrink-0" />
    <div
      ref={barRef}
      aria-hidden={hidden}
      style={{ bottom: liftForPreview ? sendBarHeight : 0 }}
      className={`fixed inset-x-0 z-30 border-t border-border bg-card/95 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur transition-transform duration-200 [transform:translateZ(0)] ${
        hidden ? "pointer-events-none invisible translate-y-full" : "translate-y-0"
      }`}
    >
      <div className="mx-auto max-w-2xl px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {needsOption || fullCents == null ? (
            <p className="text-lg font-bold leading-tight">{fromCents != null ? `From ${money(fromCents)}` : ""}</p>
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
          ) : wasCents != null && wasCents > fullCents ? (
            <>
              <p className="text-lg font-bold leading-tight">
                {money(fullCents)} <span className="text-sm font-normal text-muted-foreground line-through">{money(wasCents)}</span>
              </p>
              <p className="text-xs font-semibold text-amber-700">{discountNote || "Discount applied"}</p>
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
    </div>
    </>
  );
}
