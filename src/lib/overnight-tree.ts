/**
 * The overnight Christmas tree (Jordan, Dec 6 2026): the kids plant a tiny
 * real tree by the front door at bedtime, and overnight it is swapped at the
 * door for a full-size fresh-cut tree in its stand. Next day we set it up
 * inside, and after Christmas we take it away. One price, everything in it.
 *
 * Prices keep about 52% gross margin (price minus the technician's 38% of
 * labor minus materials). Jordan does every swap himself, so a night holds
 * only a few.
 */

export type TreeKind = "douglas" | "fraser";

export interface TreeOption {
  id: string;
  height: number;
  kind: TreeKind;
  label: string;
  cents: number;
}

const KIND_LABEL: Record<TreeKind, string> = { douglas: "Douglas fir", fraser: "Fraser fir" };

/** Up to 8 ft only: a bigger tree needs two people and can't be carried quietly at night. */
const PRICE_DOLLARS: [number, number, number][] = [
  [6, 579, 599],
  [7, 599, 629],
  [8, 619, 659],
];

export const TREE_OPTIONS: TreeOption[] = PRICE_DOLLARS.flatMap(([height, douglas, fraser]) =>
  (["douglas", "fraser"] as TreeKind[]).map((kind) => ({
    id: `${height}-${kind}`,
    height,
    kind,
    label: `${height} ft ${KIND_LABEL[kind]}`,
    cents: (kind === "douglas" ? douglas : fraser) * 100,
  }))
);

export const DEFAULT_TREE = "7-fraser";

export function treeOption(id: string): TreeOption | null {
  return TREE_OPTIONS.find((t) => t.id === id) ?? null;
}

/** About 3 swaps a night, 9 PM to midnight. */
export const SWAPS_PER_NIGHT = 3;

/** Swap nights, Dec 11 to Dec 23 (approved by Jordan). */
export const SWAP_NIGHTS: string[] = Array.from({ length: 13 }, (_, i) => `2026-12-${String(11 + i).padStart(2, "0")}`);

/** An unpaid booking holds its spot this long while they're on the card form. */
export const HOLD_MINUTES = 30;

/** Today's date in Maryland, as YYYY-MM-DD. */
export function easternDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Nights that can still be booked. The tiny tree and door board are dropped
 * off the day before, so tonight is already too late.
 */
export function bookableNights(now = new Date()): string[] {
  const today = easternDate(now);
  return SWAP_NIGHTS.filter((night) => night > today);
}

export function nightLabel(night: string): string {
  const [y, m, d] = night.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function dollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}
