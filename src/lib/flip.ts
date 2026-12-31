/**
 * Flip: the company's buy-and-resell app (Jordan, Dec 26 2026).
 *
 * Laid out like the phone in a flipping game, but everything in it is real:
 * real items we find for sale, real offers to real sellers, real money paid,
 * real listings on Facebook Marketplace and other sites, real buyers. The
 * Jobs tab is the company's real lawn and landscaping work.
 *
 * One row per item (flip_items). Its status walks the loop:
 *   found -> negotiating -> bought -> listed -> sold
 * with "passed" for a deal we let go. Market shows found, Deals shows
 * negotiating, Garage shows bought and listed (what we're holding), Sell
 * shows listed and sold.
 *
 * Pure rules only, so they can be tested without a browser or a database.
 * Money is in whole dollars.
 */

export const FLIP_CATEGORIES = ["Tools", "Equipment", "Furniture", "Outdoor", "Vehicles", "Electronics", "Other"] as const;
export const FLIP_STATUSES = ["found", "negotiating", "bought", "listed", "sold", "passed"] as const;
export type FlipStatus = (typeof FLIP_STATUSES)[number];
export const PLATFORMS = ["Facebook Marketplace", "OfferUp", "Craigslist", "eBay", "Nextdoor", "Other"] as const;

export interface ListingLink {
  platform: string;
  url: string;
}

export interface BuyerOffer {
  id: string;
  buyer: string;
  amount: number;
  note: string;
  at: string;
}

export interface FlipItem {
  id: string;
  status: FlipStatus;
  title: string;
  category: string;
  description: string;
  photos: string[];
  /** Where we found it: the seller's listing link. */
  sourceUrl: string;
  sellerName: string;
  location: string;
  askingPrice: number | null;
  /** What we think it resells for, fixed up. */
  resaleEstimate: number | null;
  /** What we think fixing it costs. */
  repairEstimate: number;
  offerAmount: number | null;
  sellerCounter: number | null;
  meetupAt: string | null;
  meetupPlace: string;
  boughtPrice: number | null;
  boughtAt: string | null;
  /** Real money spent after buying: parts, repairs. */
  repairSpent: number;
  /** Gas, fees, anything else. */
  otherCosts: number;
  listPrice: number | null;
  listingTitle: string;
  listingText: string;
  listings: ListingLink[];
  offers: BuyerOffer[];
  soldPrice: number | null;
  soldTo: string;
  soldAt: string | null;
  notes: string;
  addedByName: string;
  updatedAt: string;
}

/** Anything that isn't a whole, non-negative number of dollars is "not set". */
export function dollars(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(String(v).replace(/[$,\s]/g, "")));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export interface Margin {
  buy: number;
  repairs: number;
  other: number;
  resale: number;
  profit: number;
  percent: number;
  verdict: "great" | "ok" | "thin" | "loss" | "unknown";
}

/**
 * The price check: buy at `price`, fix it, sell at the resale estimate.
 * Uses real spend once there is more of it than the estimate.
 */
export function marginFor(item: Pick<FlipItem, "resaleEstimate" | "repairEstimate" | "repairSpent" | "otherCosts">, price: number | null): Margin {
  const buy = price ?? 0;
  const repairs = Math.max(item.repairEstimate, item.repairSpent);
  const other = item.otherCosts;
  const resale = item.resaleEstimate ?? 0;
  if (!item.resaleEstimate || price === null) return { buy, repairs, other, resale, profit: 0, percent: 0, verdict: "unknown" };
  const cost = buy + repairs + other;
  const profit = resale - cost;
  const percent = cost > 0 ? Math.round((profit / cost) * 100) : 0;
  const verdict = profit < 0 ? "loss" : percent >= 40 ? "great" : percent >= 15 ? "ok" : "thin";
  return { buy, repairs, other, resale, profit, percent, verdict };
}

/** What we've actually put into an item so far. */
export function costIn(item: Pick<FlipItem, "boughtPrice" | "repairSpent" | "otherCosts">): number {
  return (item.boughtPrice ?? 0) + item.repairSpent + item.otherCosts;
}

/** Real profit on a sold item. */
export function profitOf(item: Pick<FlipItem, "soldPrice" | "boughtPrice" | "repairSpent" | "otherCosts">): number | null {
  if (item.soldPrice === null) return null;
  return item.soldPrice - costIn(item);
}

export function offerFeedback(asking: number, offer: number): { discount: number; label: string } {
  const discount = asking > 0 ? Math.round((1 - offer / asking) * 100) : 0;
  const label = discount <= 0 ? "Full price" : discount <= 10 ? "Fair offer" : discount <= 20 ? "Bold, may get a counter" : discount <= 30 ? "Lowball, risky" : "Very low, they may not answer";
  return { discount, label };
}

/** A ready-to-send first message to the seller. */
export function offerMessage(item: Pick<FlipItem, "title">, offer: number): string {
  return `Hi! Is the ${item.title} still available? I can pick it up quickly with cash. Would you take $${offer}?`;
}

/** Listing quality, 0-100: clear title, real description, photos. */
export function listingQuality(input: { title: string; description: string; photos: number }): number {
  let q = 0;
  const t = input.title.trim().length;
  q += t >= 12 ? 25 : t >= 5 ? 12 : 0;
  const d = input.description.trim().length;
  q += d >= 120 ? 40 : d >= 60 ? 28 : d >= 20 ? 14 : 0;
  q += Math.min(input.photos, 5) * 7;
  return Math.min(100, q);
}

export function qualityLabel(q: number): string {
  return q >= 80 ? "Excellent" : q >= 60 ? "Good" : q >= 40 ? "Okay" : "Weak";
}

export const PHRASE_CHIPS = ["Works great", "Pickup in Bel Air", "Can deliver locally", "Cash, Venmo or Zelle", "Price is firm", "Freshly serviced", "First come, first served"];

export function priceShortcuts(worth: number): { quick: number; resale: number; ambitious: number } {
  return { quick: Math.round((worth * 0.85) / 5) * 5, resale: Math.round(worth), ambitious: Math.round((worth * 1.2) / 5) * 5 };
}

/** The text to paste into Facebook Marketplace (or anywhere else). */
export function listingCopy(item: Pick<FlipItem, "listingTitle" | "title" | "listingText" | "listPrice" | "location">): string {
  const title = item.listingTitle || item.title;
  const lines = [title, item.listPrice !== null ? `$${item.listPrice}` : "", item.listingText, item.location ? `Pickup: ${item.location}` : ""];
  return lines.filter(Boolean).join("\n\n");
}

export interface SellStats {
  holding: number;
  holdingCost: number;
  listed: number;
  sold: number;
  revenue: number;
  profit: number;
}

export function sellStats(items: FlipItem[]): SellStats {
  const held = items.filter((i) => i.status === "bought" || i.status === "listed");
  const sold = items.filter((i) => i.status === "sold");
  return {
    holding: held.length,
    holdingCost: held.reduce((n, i) => n + costIn(i), 0),
    listed: items.filter((i) => i.status === "listed").length,
    sold: sold.length,
    revenue: sold.reduce((n, i) => n + (i.soldPrice ?? 0), 0),
    profit: sold.reduce((n, i) => n + (profitOf(i) ?? 0), 0),
  };
}

/** Which statuses a status may move to. Keeps the loop in order. */
const NEXT: Record<FlipStatus, FlipStatus[]> = {
  found: ["negotiating", "bought", "passed"],
  negotiating: ["found", "bought", "passed"],
  bought: ["listed", "sold"],
  listed: ["bought", "sold"],
  sold: ["listed"],
  passed: ["found"],
};

export function canMove(from: FlipStatus, to: FlipStatus): boolean {
  return from === to || NEXT[from].includes(to);
}

export function toStatus(v: unknown): FlipStatus | null {
  return (FLIP_STATUSES as readonly string[]).includes(String(v)) ? (v as FlipStatus) : null;
}

/** What a move needs before it can happen, or null when it's fine. */
export function moveProblem(item: FlipItem, to: FlipStatus, patch: Partial<FlipItem>): string | null {
  if (!canMove(item.status, to)) return `Can't go from ${item.status} to ${to}.`;
  const next = { ...item, ...patch };
  if (to === "negotiating" && next.offerAmount === null) return "Enter your offer.";
  if (to === "bought" && next.boughtPrice === null) return "Enter what you paid.";
  if (to === "listed" && (next.listPrice === null || next.listPrice <= 0)) return "Set a price.";
  if (to === "sold" && next.soldPrice === null) return "Enter what it sold for.";
  return null;
}

/** The seven-step flip guide. */
export const GUIDE = [
  "Find an item priced below what it resells for. Add it to the Market with the link and photos.",
  "Run the price check: resale minus price, repairs and gas. Skip anything thin.",
  "Message the seller and make an offer. Log it so everyone can see it.",
  "Meet the seller, pay, and haul it to the shop. Log what you paid.",
  "Fix it if it needs it and log what you spent. Then set a price and write the listing.",
  "Post it on Marketplace (copy the text), add the link, and log every buyer offer.",
  "Pick the best offer, deliver, get paid, and mark it sold.",
];
