/**
 * The townhome Christmas lights special: a flat price, booked and paid on
 * one page with no picture or proposal in between.
 *
 * Prices live here and only here. The page shows them and the server charges
 * them, so the browser never names a price.
 */

export type TownhomePackage = "roofline" | "roofline_plus";

export const TOWNHOME_PACKAGES: Record<
  TownhomePackage,
  { label: string; detail: string; cents: number }
> = {
  roofline: {
    label: "Front roofline",
    detail: "Warm white lights along the front roofline, clips, timer and setup.",
    cents: 24_900,
  },
  roofline_plus: {
    label: "Roofline + front bush or railing",
    detail: "Everything in the roofline package, plus lights on the front bush or railing.",
    cents: 34_900,
  },
};

/** Taking them down after the holidays, added on with one tick. */
export const TAKEDOWN_CENTS = 9_900;

/** The days a client can ask for. "any" means the first open day. */
export const INSTALL_DAYS = [
  { key: "any", label: "First open day" },
  { key: "2026-12-20", label: "Sat Dec 20" },
  { key: "2026-12-21", label: "Sun Dec 21" },
  { key: "2026-12-22", label: "Mon Dec 22" },
  { key: "2026-12-23", label: "Tue Dec 23" },
] as const;

export type InstallDay = (typeof INSTALL_DAYS)[number]["key"];

export function isTownhomePackage(v: unknown): v is TownhomePackage {
  return v === "roofline" || v === "roofline_plus";
}

export function isInstallDay(v: unknown): v is InstallDay {
  return INSTALL_DAYS.some((d) => d.key === v);
}

export function installDayLabel(key: string): string {
  return INSTALL_DAYS.find((d) => d.key === key)?.label ?? "First open day";
}

/** What the order costs, in cents, from the package and the takedown tick. */
export function townhomeTotalCents(pkg: TownhomePackage, takedown: boolean): number {
  return TOWNHOME_PACKAGES[pkg].cents + (takedown ? TAKEDOWN_CENTS : 0);
}

/** One line the team and the job read: "Roofline + front bush or railing, with takedown". */
export function townhomeOrderLabel(pkg: TownhomePackage, takedown: boolean): string {
  return `${TOWNHOME_PACKAGES[pkg].label}${takedown ? ", with takedown" : ""}`;
}

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}
