/**
 * One month on a calendar (Jordan, Dec 1: every calendar view shows one
 * month, not two). Whole weeks, Monday first; the days before the 1st and
 * after the last day are only there to fill the grid.
 */

const DAY = 86_400_000;
const addDays = (key: string, n: number) => new Date(new Date(`${key}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

export interface MonthGrid {
  /** "2026-12" */
  month: string;
  /** Every cell in the grid, Monday first, whole weeks. */
  days: string[];
  /** The 1st and the last day of the month. */
  from: string;
  to: string;
  /** "December 2026" */
  title: string;
  prev: string;
  next: string;
}

/** "2026-12" from "2026-12-01" or "2026-12"; anything else falls back to the month of `today`. */
export function monthKey(asked: string | undefined | null, today: string): string {
  return asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
}

const shift = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  return d.toISOString().slice(0, 7);
};

export function monthGrid(month: string): MonthGrid {
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
  const f = new Date(`${from}T12:00:00Z`);
  const start = addDays(from, -((f.getUTCDay() + 6) % 7));
  const e = new Date(`${to}T12:00:00Z`);
  const end = addDays(to, (7 - e.getUTCDay()) % 7);
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const title = f.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return { month, days, from, to, title, prev: shift(month, -1), next: shift(month, 1) };
}
