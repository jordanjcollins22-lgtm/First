/**
 * Inventory rules shared by the pick page and the office page (Jordan, Dec 30
 * 2026). Pure: no database, so they are tested on their own.
 *
 * A job's pick list matches its printed Schedule (S-1): materials have
 * ORDERED / ON SHELF / PALLET / RETURNED, tools have PALLET / RETURNED, and
 * each box is the initials of whoever did it.
 */

export type PickKind = "material" | "tool";
export type PickStep = "ordered" | "on_shelf" | "pallet" | "returned";
export type PickStatus = "open" | "picked" | "returned";

export const MATERIAL_STEPS: PickStep[] = ["ordered", "on_shelf", "pallet", "returned"];
export const TOOL_STEPS: PickStep[] = ["pallet", "returned"];

export const STEP_LABEL: Record<PickStep, string> = {
  ordered: "Ordered",
  on_shelf: "On shelf",
  pallet: "Pallet",
  returned: "Returned",
};

export function stepsFor(kind: PickKind): PickStep[] {
  return kind === "material" ? MATERIAL_STEPS : TOOL_STEPS;
}

export function isPickStep(v: unknown): v is PickStep {
  return v === "ordered" || v === "on_shelf" || v === "pallet" || v === "returned";
}

/** "jc", " J.C. " -> "JC". Letters only, 1 to 4 of them, or null. */
export function cleanInitials(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  return s.length ? s : null;
}

export interface PickLineState {
  kind: PickKind;
  pallet_at: string | null;
  returned_at: string | null;
}

/**
 * Where a pick list stands from its lines: open until every line is on the
 * pallet, picked until every line is back, then returned. Materials count as
 * back once their leftovers are logged (zero leftovers is a return too).
 */
export function pickStatusOf(lines: PickLineState[]): PickStatus {
  if (!lines.length) return "open";
  if (lines.some((l) => !l.pallet_at)) return "open";
  if (lines.some((l) => !l.returned_at)) return "picked";
  return "returned";
}

/**
 * The ledger rows a step writes, as a signed change to on hand.
 * On shelf = the job's order arrived (+qty). Pallet = it left the shelf (-qty).
 * Returned = what came back (+returned qty: all of a tool, a material's leftovers).
 * Ordered moves nothing. Clearing a step writes the opposite row.
 */
export function ledgerChange(step: PickStep, qty: number, returnedQty: number | null): { kind: "receive" | "pick" | "return"; qty: number } | null {
  if (step === "on_shelf") return { kind: "receive", qty };
  if (step === "pallet") return { kind: "pick", qty: -qty };
  if (step === "returned") return returnedQty ? { kind: "return", qty: returnedQty } : null;
  return null;
}

/** Available = on hand - reserved. Null while the item was never counted. */
export function available(onHand: number, reserved: number, counted: boolean): number | null {
  return counted ? onHand - reserved : null;
}

/** "2026-12-31T12:04:00Z" -> "Thu, Dec 31, 7:04 AM" in Eastern time. */
export function etStamp(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Pick path: by shelf label (unlabeled last), then the Schedule order. */
export function pickOrder<T extends { shelf: string | null; sort: number }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => {
    if (a.shelf && b.shelf && a.shelf !== b.shelf) return a.shelf.localeCompare(b.shelf, "en", { numeric: true });
    if (a.shelf && !b.shelf) return -1;
    if (!a.shelf && b.shelf) return 1;
    return a.sort - b.sort;
  });
}

export function inventoryPickPath(jobId: string): string {
  return `/inventory/pick/${jobId}`;
}
