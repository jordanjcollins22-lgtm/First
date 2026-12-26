/**
 * JS Flip: the company's flipping game (Jordan, Dec 26 2026).
 *
 * A phone-shaped game with five tabs (Market, Deals, Sell, Jobs, Garage).
 * The loop: find a deal, check the margin, make an offer, meet the seller,
 * haul it home, fix it, list it, compare buyer offers, deliver, get paid.
 *
 * The Market is filled with REAL items the company adds (flip_items). It
 * starts empty. Everything a player does with those items (offers, cash,
 * garage, buyers) is a game: no real money moves and nothing is posted.
 *
 * Pure rules only, so they can be tested without a browser or a database.
 */

export const FLIP_CATEGORIES = ["Tools", "Equipment", "Furniture", "Outdoor", "Vehicles", "Electronics", "Other"] as const;
export type FlipCategory = (typeof FLIP_CATEGORIES)[number];

/** One real item the company put on the Market. Prices in whole dollars. */
export interface FlipItem {
  id: string;
  title: string;
  category: string;
  description: string;
  photos: string[];
  askingPrice: number;
  /** What it sells for once it's in good shape. */
  resaleValue: number;
  /** What it costs to get it into good shape (0 = ready to sell). */
  repairCost: number;
  condition: string;
  /** Truck space it takes: 1 small, 2 medium, 3 large. */
  size: number;
  location: string;
}

export type DealStatus = "countered" | "accepted" | "declined" | "walked";

export interface Deal {
  id: string;
  itemId: string;
  title: string;
  photo: string | null;
  asking: number;
  /** The player's last offer. */
  offer: number;
  /** The price both sides agreed (accepted) or the seller's counter. */
  price: number;
  status: DealStatus;
  lowballs: number;
  message: string;
  at: number;
}

export interface BuyerOffer {
  id: string;
  buyer: string;
  amount: number;
  note: string;
  at: number;
}

export interface Listing {
  title: string;
  description: string;
  price: number;
  quality: number;
  publishedAt: number;
  /** How many offer rolls have been made, so catch-up after a break is exact. */
  rolls: number;
  offers: BuyerOffer[];
  status: "live" | "sold";
  soldTo?: BuyerOffer;
}

export interface Owned {
  uid: string;
  itemId: string;
  title: string;
  category: string;
  description: string;
  photos: string[];
  /** What the player paid the seller. */
  paid: number;
  /** Extra spent on gas and repairs. */
  spent: number;
  resaleValue: number;
  repairCost: number;
  repaired: boolean;
  size: number;
  where: "seller" | "garage";
  listing: Listing | null;
}

export interface SoldRecord {
  uid: string;
  title: string;
  cost: number;
  soldFor: number;
  at: number;
}

export interface Vehicle {
  id: string;
  name: string;
  capacity: number;
  price: number;
  /** Gas per trip, per unit of space carried. */
  gasPerSize: number;
  level: number;
}

export const VEHICLES: Vehicle[] = [
  { id: "pickup", name: "Pickup truck", capacity: 3, price: 0, gasPerSize: 6, level: 1 },
  { id: "trailer", name: "Pickup + utility trailer", capacity: 6, price: 600, gasPerSize: 5, level: 2 },
  { id: "box", name: "Box truck", capacity: 12, price: 2500, gasPerSize: 4, level: 4 },
];

export interface Job {
  id: string;
  kind: "lawn" | "haul";
  title: string;
  blurb: string;
  pay: number;
  xp: number;
  level: number;
  /** Truck space the job needs. */
  space: number;
  seconds: number;
}

export const JOBS: Job[] = [
  { id: "lawn-starter", kind: "lawn", title: "Starter yard", blurb: "Small front yard. Tap every strip to mow it.", pay: 35, xp: 10, level: 1, space: 0, seconds: 0 },
  { id: "lawn-corner", kind: "lawn", title: "Corner lot", blurb: "Bigger yard, better pay.", pay: 60, xp: 16, level: 2, space: 0, seconds: 0 },
  { id: "lawn-estate", kind: "lawn", title: "Estate lawn", blurb: "Big property in Bel Air.", pay: 110, xp: 28, level: 4, space: 0, seconds: 0 },
  { id: "haul-brush", kind: "haul", title: "Brush pile", blurb: "Load a brush pile and take it to the yard waste site.", pay: 70, xp: 14, level: 1, space: 2, seconds: 8 },
  { id: "haul-garage", kind: "haul", title: "Garage cleanout", blurb: "Clear a two-car garage.", pay: 160, xp: 30, level: 3, space: 5, seconds: 12 },
  { id: "haul-estate", kind: "haul", title: "Estate cleanout", blurb: "A whole house of junk. Box truck size.", pay: 420, xp: 60, level: 5, space: 10, seconds: 16 },
];

export interface FlipState {
  version: 1;
  cash: number;
  xp: number;
  deals: Deal[];
  owned: Owned[];
  sold: SoldRecord[];
  vehicles: string[];
  vehicle: string;
  jobsDone: number;
  /** Market item ids the player already bought (each real item once). */
  bought: string[];
  seq: number;
}

export const START_CASH = 250;
/** A live listing gets a chance at a buyer offer this often. */
export const OFFER_EVERY_MS = 25_000;
export const MAX_OFFERS = 6;

export function newState(): FlipState {
  return { version: 1, cash: START_CASH, xp: 0, deals: [], owned: [], sold: [], vehicles: ["pickup"], vehicle: "pickup", jobsDone: 0, bought: [], seq: 1 };
}

/** Anything that doesn't look like a save becomes a fresh game. */
export function parseState(raw: unknown): FlipState {
  if (!raw || typeof raw !== "object") return newState();
  const s = raw as Partial<FlipState>;
  if (s.version !== 1 || typeof s.cash !== "number") return newState();
  const fresh = newState();
  return {
    ...fresh,
    ...s,
    deals: Array.isArray(s.deals) ? s.deals : [],
    owned: Array.isArray(s.owned) ? s.owned : [],
    sold: Array.isArray(s.sold) ? s.sold : [],
    vehicles: Array.isArray(s.vehicles) && s.vehicles.length ? s.vehicles : ["pickup"],
    bought: Array.isArray(s.bought) ? s.bought : [],
  } as FlipState;
}

export function levelOf(xp: number): number {
  return Math.floor(xp / 100) + 1;
}

export function vehicleOf(state: FlipState): Vehicle {
  return VEHICLES.find((v) => v.id === state.vehicle) ?? VEHICLES[0];
}

/** Space taken in the garage: items you hold that haven't been delivered. */
export function garageUsed(state: FlipState): number {
  return state.owned.filter((o) => o.where === "garage").reduce((n, o) => n + o.size, 0);
}

/** Garage space is the biggest vehicle you own, times two (truck + driveway). */
export function garageCapacity(state: FlipState): number {
  const best = Math.max(...state.vehicles.map((id) => VEHICLES.find((v) => v.id === id)?.capacity ?? 3));
  return best * 2;
}

/** What an owned item is worth right now: less until it's fixed. */
export function worthOf(o: Pick<Owned, "resaleValue" | "repairCost" | "repaired">): number {
  if (o.repaired || o.repairCost <= 0) return o.resaleValue;
  return Math.max(0, Math.round(o.resaleValue - o.repairCost * 1.6));
}

export interface Margin {
  buy: number;
  repairs: number;
  gas: number;
  resale: number;
  profit: number;
  percent: number;
  verdict: "great" | "ok" | "thin" | "loss";
}

/** The price check: what you'd make buying at `price` and selling at resale. */
export function marginFor(item: Pick<FlipItem, "resaleValue" | "repairCost" | "size">, price: number, gasPerSize = VEHICLES[0].gasPerSize): Margin {
  const gas = item.size * gasPerSize * 2;
  const profit = item.resaleValue - price - item.repairCost - gas;
  const percent = price > 0 ? Math.round((profit / (price + item.repairCost + gas)) * 100) : 0;
  const verdict = profit < 0 ? "loss" : percent >= 40 ? "great" : percent >= 15 ? "ok" : "thin";
  return { buy: price, repairs: item.repairCost, gas, resale: item.resaleValue, profit, percent, verdict };
}

/** Small, stable hash so the same item always has the same seller. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A repeatable 0..1 number for a seed. */
export function roll(seed: string): number {
  return (hash(seed) % 10_000) / 10_000;
}

/** The lowest the seller will take: 78% to 92% of asking. */
export function sellerFloor(item: Pick<FlipItem, "id" | "askingPrice">): number {
  const pct = 0.78 + (hash(item.id) % 15) / 100;
  return Math.round(item.askingPrice * pct);
}

export type OfferResult =
  | { kind: "accepted"; price: number; message: string }
  | { kind: "countered"; price: number; message: string }
  | { kind: "declined"; message: string }
  | { kind: "walked"; message: string };

/** What the seller says to an offer. Three lowballs and they stop answering. */
export function sellerReply(item: Pick<FlipItem, "id" | "askingPrice">, offer: number, lowballsSoFar: number): OfferResult {
  const floor = sellerFloor(item);
  if (offer >= item.askingPrice) return { kind: "accepted", price: item.askingPrice, message: "Deal! When can you pick it up?" };
  if (offer >= floor) return { kind: "accepted", price: offer, message: "Okay, that works. It's yours." };
  if (offer >= floor * 0.85) {
    const counter = Math.max(floor, Math.round((item.askingPrice + offer) / 2 / 5) * 5);
    return { kind: "countered", price: counter, message: `Can't do that. I could do $${counter}.` };
  }
  if (lowballsSoFar + 1 >= 3) return { kind: "walked", message: "I'm going to sell it to someone else. Good luck." };
  return { kind: "declined", message: lowballsSoFar === 0 ? "That's way too low." : "Come on, that's not even close." };
}

/** How the offer sheet describes an amount before it's sent. */
export function offerFeedback(asking: number, offer: number): { discount: number; label: string } {
  const discount = asking > 0 ? Math.round((1 - offer / asking) * 100) : 0;
  const label = discount <= 0 ? "Full price: they'll say yes" : discount <= 10 ? "Fair offer" : discount <= 20 ? "Bold, might get a counter" : discount <= 30 ? "Lowball: risky" : "Insulting: they may walk";
  return { discount, label };
}

/** Listing quality, 0-100: a clear title, a real description, photos, fixed up. */
export function listingQuality(input: { title: string; description: string; photos: number; repaired: boolean }): number {
  let q = 0;
  const t = input.title.trim().length;
  q += t >= 12 ? 20 : t >= 5 ? 10 : 0;
  const d = input.description.trim().length;
  q += d >= 120 ? 35 : d >= 60 ? 25 : d >= 20 ? 12 : 0;
  q += Math.min(input.photos, 4) * 7;
  q += input.repaired ? 17 : 0;
  return Math.min(100, q);
}

export function qualityLabel(q: number): string {
  return q >= 80 ? "Excellent" : q >= 60 ? "Good" : q >= 40 ? "Okay" : "Weak";
}

export const PHRASE_CHIPS = ["Works great", "Pickup in Bel Air", "Cash or Venmo", "Price is firm", "Can help load", "Freshly serviced", "First come, first served"];

export function priceShortcuts(worth: number): { quick: number; resale: number; ambitious: number } {
  return { quick: Math.round(worth * 0.85), resale: Math.round(worth), ambitious: Math.round(worth * 1.2) };
}

const BUYERS = ["Mike R.", "Dana P.", "Chris L.", "Tasha W.", "Kevin O.", "Ashley M.", "Rob S.", "Nicole T.", "Jamal B.", "Kate H.", "Luis G.", "Brenda C."];
const NOTES = ["Is this still available?", "Can pick up today.", "Would you take this?", "Cash in hand.", "Can come tonight.", "Interested! Best I can do."];

/**
 * Buyer offers that have come in on a listing up to `now`.
 *
 * Each roll is seeded by the listing and the roll number, so a player who
 * comes back after an hour gets the same offers they'd have seen live. The
 * higher the price over what it's worth, the fewer and lower the offers; a
 * better listing gets more and better ones.
 */
export function rollOffers(owned: Owned, now: number): Listing | null {
  const l = owned.listing;
  if (!l || l.status !== "live") return l;
  const due = Math.floor((now - l.publishedAt) / OFFER_EVERY_MS);
  if (due <= l.rolls) return l;
  const worth = worthOf(owned);
  const ratio = worth > 0 ? l.price / worth : 2;
  const offers = [...l.offers];
  for (let r = l.rolls + 1; r <= due && r <= l.rolls + 60; r++) {
    const seed = `${owned.uid}:${l.publishedAt}:${r}`;
    const chance = Math.max(0.05, Math.min(0.9, 0.35 + l.quality / 250 - (ratio - 1) * 1.2));
    if (roll(seed + ":chance") > chance) continue;
    // Buyers offer around what it's worth, nudged up by a good listing.
    const ceiling = Math.min(l.price, worth * (1.05 + l.quality / 500));
    const pct = 0.7 + roll(seed + ":amount") * 0.28;
    const amount = Math.max(1, Math.round((ceiling * pct) / 5) * 5);
    offers.push({
      id: `${owned.uid}-o${r}`,
      buyer: BUYERS[hash(seed + ":buyer") % BUYERS.length],
      amount: Math.min(amount, l.price),
      note: NOTES[hash(seed + ":note") % NOTES.length],
      at: l.publishedAt + r * OFFER_EVERY_MS,
    });
  }
  offers.sort((a, b) => b.amount - a.amount);
  return { ...l, rolls: due, offers: offers.slice(0, MAX_OFFERS) };
}

/** Bring every live listing up to date. Returns the same state if nothing changed. */
export function tick(state: FlipState, now: number): FlipState {
  let changed = false;
  const owned = state.owned.map((o) => {
    const next = rollOffers(o, now);
    if (next === o.listing) return o;
    changed = true;
    return { ...o, listing: next };
  });
  return changed ? { ...state, owned } : state;
}

export type Result = { ok: true; state: FlipState; message: string } | { ok: false; message: string };

function nextId(state: FlipState, prefix: string): [string, FlipState] {
  return [`${prefix}${state.seq}`, { ...state, seq: state.seq + 1 }];
}

/** Send an offer (or accept the asking price) on a Market item. */
export function makeOffer(state: FlipState, item: FlipItem, amount: number, now: number): Result {
  if (state.bought.includes(item.id)) return { ok: false, message: "You already bought this one." };
  const existing = state.deals.find((d) => d.itemId === item.id);
  if (existing?.status === "walked") return { ok: false, message: "This seller stopped answering you." };
  if (existing?.status === "accepted") return { ok: false, message: "You already have a deal on this. Go meet the seller." };
  const offer = Math.round(amount);
  if (!(offer > 0)) return { ok: false, message: "Enter an offer." };
  const reply = sellerReply(item, offer, existing?.lowballs ?? 0);
  let s = state;
  let id = existing?.id;
  if (!id) [id, s] = nextId(s, "d");
  const deal: Deal = {
    id,
    itemId: item.id,
    title: item.title,
    photo: item.photos[0] ?? null,
    asking: item.askingPrice,
    offer,
    price: reply.kind === "accepted" || reply.kind === "countered" ? reply.price : existing?.price ?? item.askingPrice,
    status: reply.kind === "declined" ? "declined" : reply.kind,
    lowballs: (existing?.lowballs ?? 0) + (reply.kind === "declined" || reply.kind === "walked" ? 1 : 0),
    message: reply.message,
    at: now,
  };
  const deals = [deal, ...s.deals.filter((d) => d.id !== id)];
  return { ok: true, state: { ...s, deals }, message: reply.message };
}

/** Take the seller's counter. */
export function acceptCounter(state: FlipState, dealId: string, now: number): Result {
  const deal = state.deals.find((d) => d.id === dealId);
  if (!deal || deal.status !== "countered") return { ok: false, message: "No counter to accept." };
  const next: Deal = { ...deal, status: "accepted", offer: deal.price, message: "Great, see you soon.", at: now };
  return { ok: true, state: { ...state, deals: state.deals.map((d) => (d.id === dealId ? next : d)) }, message: "Counter accepted. Go meet the seller." };
}

/** Meet the seller and pay. The item is yours, still at their place. */
export function meetAndPay(state: FlipState, dealId: string, item: FlipItem | undefined): Result {
  const deal = state.deals.find((d) => d.id === dealId);
  if (!deal || deal.status !== "accepted") return { ok: false, message: "Agree on a price first." };
  if (!item) return { ok: false, message: "This item was taken off the market." };
  if (state.cash < deal.price) return { ok: false, message: `You need $${deal.price}. Do a job to earn more.` };
  const [uid, s] = nextId(state, "i");
  const owned: Owned = {
    uid,
    itemId: item.id,
    title: item.title,
    category: item.category,
    description: item.description,
    photos: item.photos,
    paid: deal.price,
    spent: 0,
    resaleValue: item.resaleValue,
    repairCost: item.repairCost,
    repaired: item.repairCost <= 0,
    size: item.size,
    where: "seller",
    listing: null,
  };
  return {
    ok: true,
    state: { ...s, cash: s.cash - deal.price, owned: [owned, ...s.owned], bought: [...s.bought, item.id], deals: s.deals.filter((d) => d.id !== dealId) },
    message: `Paid $${deal.price}. Now haul it home.`,
  };
}

/** Load it in the truck and bring it to the garage. */
export function haulHome(state: FlipState, uid: string): Result {
  const o = state.owned.find((x) => x.uid === uid);
  if (!o || o.where !== "seller") return { ok: false, message: "Nothing to pick up." };
  const v = vehicleOf(state);
  if (o.size > v.capacity) return { ok: false, message: `Too big for your ${v.name}. Upgrade in the Garage.` };
  if (garageUsed(state) + o.size > garageCapacity(state)) return { ok: false, message: "Your garage is full. Sell something first." };
  const gas = o.size * v.gasPerSize;
  if (state.cash < gas) return { ok: false, message: `You need $${gas} for gas.` };
  const owned = state.owned.map((x) => (x.uid === uid ? { ...x, where: "garage" as const, spent: x.spent + gas } : x));
  return { ok: true, state: { ...state, cash: state.cash - gas, owned }, message: `Home safe. Gas: $${gas}.` };
}

export function repair(state: FlipState, uid: string): Result {
  const o = state.owned.find((x) => x.uid === uid);
  if (!o || o.repaired) return { ok: false, message: "Nothing to fix." };
  if (o.listing?.status === "live") return { ok: false, message: "Take the listing down before fixing it." };
  if (state.cash < o.repairCost) return { ok: false, message: `Repairs cost $${o.repairCost}.` };
  const owned = state.owned.map((x) => (x.uid === uid ? { ...x, repaired: true, spent: x.spent + x.repairCost } : x));
  return { ok: true, state: { ...state, cash: state.cash - o.repairCost, owned, xp: state.xp + 5 }, message: `Fixed for $${o.repairCost}. It's worth more now.` };
}

export function publish(state: FlipState, uid: string, input: { title: string; description: string; price: number }, now: number): Result {
  const o = state.owned.find((x) => x.uid === uid);
  if (!o || o.where !== "garage") return { ok: false, message: "Bring it to your garage first." };
  if (o.listing?.status === "live") return { ok: false, message: "It's already listed." };
  const title = input.title.trim();
  if (title.length < 3) return { ok: false, message: "Give it a title." };
  const price = Math.round(input.price);
  if (!(price > 0)) return { ok: false, message: "Set a price." };
  const quality = listingQuality({ title, description: input.description, photos: o.photos.length, repaired: o.repaired || o.repairCost <= 0 });
  const listing: Listing = { title, description: input.description.trim(), price, quality, publishedAt: now, rolls: 0, offers: [], status: "live" };
  return { ok: true, state: { ...state, owned: state.owned.map((x) => (x.uid === uid ? { ...x, listing } : x)) }, message: "Published. Offers will start coming in." };
}

export function unlist(state: FlipState, uid: string): Result {
  const o = state.owned.find((x) => x.uid === uid);
  if (!o?.listing || o.listing.status !== "live") return { ok: false, message: "Not listed." };
  return { ok: true, state: { ...state, owned: state.owned.map((x) => (x.uid === uid ? { ...x, listing: null } : x)) }, message: "Listing taken down." };
}

/** Take a buyer's offer, drive it over, get paid. */
export function acceptAndDeliver(state: FlipState, uid: string, offerId: string, now: number): Result {
  const o = state.owned.find((x) => x.uid === uid);
  const offer = o?.listing?.offers.find((x) => x.id === offerId);
  if (!o || !offer || o.listing?.status !== "live") return { ok: false, message: "That offer is gone." };
  const v = vehicleOf(state);
  if (o.size > v.capacity) return { ok: false, message: `Too big for your ${v.name} to deliver.` };
  const gas = o.size * v.gasPerSize;
  const cost = o.paid + o.spent + gas;
  const profit = offer.amount - cost;
  const record: SoldRecord = { uid, title: o.title, cost, soldFor: offer.amount, at: now };
  return {
    ok: true,
    state: {
      ...state,
      cash: state.cash - gas + offer.amount,
      xp: state.xp + 15 + Math.max(0, Math.round(profit / 5)),
      owned: state.owned.filter((x) => x.uid !== uid),
      sold: [record, ...state.sold],
    },
    message: `Delivered to ${offer.buyer.replace(/\.$/, "")}. Paid $${offer.amount} (${profit >= 0 ? "profit" : "loss"} $${Math.abs(profit)}).`,
  };
}

export function finishJob(state: FlipState, jobId: string): Result {
  const job = JOBS.find((j) => j.id === jobId);
  if (!job) return { ok: false, message: "No such job." };
  if (levelOf(state.xp) < job.level) return { ok: false, message: `Unlocks at level ${job.level}.` };
  if (job.space > vehicleOf(state).capacity) return { ok: false, message: `Needs ${job.space} spaces of truck room.` };
  return { ok: true, state: { ...state, cash: state.cash + job.pay, xp: state.xp + job.xp, jobsDone: state.jobsDone + 1 }, message: `Job done: +$${job.pay}, +${job.xp} XP.` };
}

export function buyVehicle(state: FlipState, id: string): Result {
  const v = VEHICLES.find((x) => x.id === id);
  if (!v) return { ok: false, message: "No such vehicle." };
  if (state.vehicles.includes(id)) return { ok: true, state: { ...state, vehicle: id }, message: `Driving the ${v.name}.` };
  if (levelOf(state.xp) < v.level) return { ok: false, message: `Unlocks at level ${v.level}.` };
  if (state.cash < v.price) return { ok: false, message: `You need $${v.price}.` };
  return { ok: true, state: { ...state, cash: state.cash - v.price, vehicles: [...state.vehicles, id], vehicle: id }, message: `Bought the ${v.name}.` };
}

export interface SellStats {
  active: number;
  sold: number;
  profit: number;
}

export function sellStats(state: FlipState): SellStats {
  return {
    active: state.owned.filter((o) => o.listing?.status === "live").length,
    sold: state.sold.length,
    profit: state.sold.reduce((n, r) => n + r.soldFor - r.cost, 0),
  };
}

/** The seven-step flip guide, ticked off from what the player has done. */
export function guideSteps(state: FlipState): { text: string; done: boolean }[] {
  const everOwned = state.owned.length > 0 || state.sold.length > 0;
  const everHome = state.owned.some((o) => o.where === "garage") || state.sold.length > 0;
  const everListed = state.owned.some((o) => o.listing) || state.sold.length > 0;
  const everOffered = state.owned.some((o) => (o.listing?.offers.length ?? 0) > 0) || state.sold.length > 0;
  return [
    { text: "Find an item priced below what it resells for.", done: state.deals.length > 0 || everOwned },
    { text: "Check the margin: resale minus price, repairs and gas.", done: state.deals.length > 0 || everOwned },
    { text: "Make an offer and agree on a price.", done: state.deals.some((d) => d.status === "accepted") || everOwned },
    { text: "Meet the seller, pay, and haul it home.", done: everHome },
    { text: "Fix it up if it needs work, then set a price and publish.", done: everListed },
    { text: "Compare the buyer offers as they come in.", done: everOffered },
    { text: "Deliver it and get paid. Out of cash? Do a Lawn Care job.", done: state.sold.length > 0 },
  ];
}
