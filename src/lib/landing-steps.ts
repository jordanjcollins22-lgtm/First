/**
 * The ad landing pages, screen by screen, so the owner can see where people
 * leave them. The salting ad sent 3 clicks to /salt on its first day and
 * none reached the card, and there was no way to tell which screen lost
 * them (Jordan 2026-12-23).
 *
 * Pure: the step lists, the checks on what a browser may write, and the
 * counting for the Funnels page.
 */

export type LandingPage = "salt" | "junk" | "weekly";

export interface LandingStepDef {
  key: string;
  /** What the person has done by this step, in plain words. */
  label: string;
}

export const LANDING_PAGES: Record<LandingPage, { name: string; path: string; steps: LandingStepDef[] }> = {
  salt: {
    name: "Salting page",
    path: "/salt",
    steps: [
      { key: "opened", label: "Opened the page" },
      // Without this, "left on the first screen" can't tell somebody who never
      // touched the address box from somebody whose address search failed.
      { key: "typed", label: "Started typing an address" },
      { key: "pick", label: "Saw their price" },
      { key: "value", label: "Picked what to salt" },
      { key: "details", label: "Read what they get, went on to book" },
      { key: "checkout", label: "Filled in details and went to the card" },
      { key: "paid", label: "Paid" },
    ],
  },
  weekly: {
    name: "Every Week Yard Plan page",
    path: "/weekly",
    steps: [
      { key: "opened", label: "Opened the page" },
      { key: "typed", label: "Started typing an address" },
      { key: "price", label: "Saw their price" },
      { key: "value", label: "Read what they get" },
      { key: "details", label: "Picked how to pay, went on to book" },
      { key: "checkout", label: "Filled in details and went to the card" },
      { key: "paid", label: "Paid" },
    ],
  },
  junk: {
    name: "Junk page",
    path: "/junk",
    steps: [
      { key: "opened", label: "Opened the page" },
      { key: "what", label: "Started saying what to remove" },
      { key: "photo", label: "Added a photo" },
      { key: "address", label: "Picked their address" },
      { key: "contact", label: "Typed name and phone" },
      { key: "sent", label: "Sent it" },
    ],
  },
};

/** Not a funnel step, but worth seeing: what stopped them, when something did. */
export const ERROR_STEP = "error";

export function isLandingPage(value: unknown): value is LandingPage {
  return value === "salt" || value === "junk" || value === "weekly";
}

export function isLandingStep(page: LandingPage, step: unknown): step is string {
  return step === ERROR_STEP || LANDING_PAGES[page].steps.some((s) => s.key === step);
}

/** A browser's visit id: what crypto.randomUUID gives, or close to it. */
export function isVisitId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{8,64}$/.test(value);
}

/** Trim free text from a browser to what a column holds. */
export function clip(value: unknown, max = 60): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().slice(0, max);
  return v || null;
}

export interface LandingStepRow {
  visit_id: string;
  step: string;
  detail: string | null;
  ad: string | null;
  source: string | null;
}

export interface StepCount {
  key: string;
  label: string;
  /** Visits that got this far (did this step, or a later one). */
  reached: number;
  /** Of the visits at the step before, the share that got here. Null on the first step. */
  pctOfPrevious: number | null;
}

export interface LandingSummary {
  page: LandingPage;
  name: string;
  path: string;
  visits: number;
  steps: StepCount[];
  /** The step most people stopped after, if anybody stopped. */
  biggestDrop: { after: string; lost: number } | null;
  /** Visits split by the ad they came from. */
  byAd: { ad: string; visits: number; furthest: string }[];
  /** What went wrong, most common first. */
  errors: { detail: string; count: number }[];
}

/**
 * Count each step by the furthest step each visit reached, so a visit that
 * skipped a write (a slow phone, a closed tab mid-request) still counts at
 * every step before the one it got to.
 */
export function summarizeLanding(page: LandingPage, rows: LandingStepRow[]): LandingSummary {
  const def = LANDING_PAGES[page];
  const order = def.steps.map((s) => s.key);
  const furthest = new Map<string, number>();
  const adOf = new Map<string, string>();
  const errors = new Map<string, number>();

  for (const r of rows) {
    if (r.step === ERROR_STEP) {
      const d = r.detail ?? "Unknown";
      errors.set(d, (errors.get(d) ?? 0) + 1);
      continue;
    }
    const i = order.indexOf(r.step);
    if (i < 0) continue;
    furthest.set(r.visit_id, Math.max(furthest.get(r.visit_id) ?? 0, i));
    const ad = r.ad ?? r.source;
    if (ad && !adOf.has(r.visit_id)) adOf.set(r.visit_id, ad);
  }

  const reachedAt = order.map((_, i) => [...furthest.values()].filter((f) => f >= i).length);
  const steps: StepCount[] = def.steps.map((s, i) => ({
    key: s.key,
    label: s.label,
    reached: reachedAt[i],
    pctOfPrevious: i === 0 || reachedAt[i - 1] === 0 ? null : Math.round((reachedAt[i] / reachedAt[i - 1]) * 100),
  }));

  let biggestDrop: LandingSummary["biggestDrop"] = null;
  for (let i = 0; i < steps.length - 1; i++) {
    const lost = steps[i].reached - steps[i + 1].reached;
    if (lost > 0 && (!biggestDrop || lost > biggestDrop.lost)) biggestDrop = { after: steps[i].label, lost };
  }

  const ads = new Map<string, { visits: number; best: number }>();
  for (const [visit, f] of furthest) {
    const ad = adOf.get(visit) ?? "No ad tag";
    const now = ads.get(ad) ?? { visits: 0, best: 0 };
    ads.set(ad, { visits: now.visits + 1, best: Math.max(now.best, f) });
  }

  return {
    page,
    name: def.name,
    path: def.path,
    visits: furthest.size,
    steps,
    biggestDrop,
    byAd: [...ads.entries()]
      .map(([ad, v]) => ({ ad, visits: v.visits, furthest: def.steps[v.best].label }))
      .sort((a, b) => b.visits - a.visits),
    errors: [...errors.entries()].map(([detail, count]) => ({ detail, count })).sort((a, b) => b.count - a.count),
  };
}
