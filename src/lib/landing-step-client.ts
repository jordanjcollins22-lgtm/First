"use client";

import { recordLandingStep } from "@/lib/actions/landing-step-actions";
import type { LandingPage } from "@/lib/landing-steps";

/**
 * Note a screen of an ad landing page from the browser. Fire and forget:
 * a count that fails to write must never get in the way of a booking.
 *
 * One visit = one browser tab session, so coming back from Stripe's card
 * page keeps the same visit and its "paid" lands on the same row set. The
 * ad tag is read once, from the link the visit started on.
 */
const sent = new Set<string>();

function visitFor(page: LandingPage): { visit: string; source: string | null; ad: string | null } {
  const key = `landing-visit-${page}`;
  try {
    const saved = sessionStorage.getItem(key);
    if (saved) return JSON.parse(saved);
  } catch {
    // Private mode or storage off: a fresh visit per page load is fine.
  }
  const params = new URLSearchParams(window.location.search);
  const visit = {
    visit: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
    source:
      [params.get("utm_source"), params.get("utm_campaign")].filter(Boolean).join(" / ") ||
      (params.get("fbclid") ? "facebook" : null),
    ad: params.get("utm_content"),
  };
  try {
    sessionStorage.setItem(key, JSON.stringify(visit));
  } catch {
    // As above.
  }
  return visit;
}

export function trackLandingStep(page: LandingPage, step: string, detail?: string | null): void {
  try {
    const v = visitFor(page);
    const once = `${page}:${v.visit}:${step}`;
    if (sent.has(once)) return;
    sent.add(once);
    void recordLandingStep({ page, visit: v.visit, step, detail: detail ?? null, source: v.source, ad: v.ad }).catch(() => {});
  } catch {
    // Never in the way.
  }
}
