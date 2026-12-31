import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { listBoardJobs } from "@/lib/data/job-board";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toStatus, type BuyerOffer, type FlipItem, type ListingLink } from "@/lib/flip";
import type { BoardJob } from "@/lib/job-board";

/** flip_items isn't in the generated types; the shapes are checked here. */
export const flipDb = () => createAdminClient() as unknown as SupabaseClient;

export const FLIP_COLUMNS =
  "id, status, title, category, description, photos, source_url, seller_name, location, asking_price, resale_estimate, repair_estimate, " +
  "offer_amount, seller_counter, meetup_at, meetup_place, bought_price, bought_at, repair_spent, other_costs, list_price, listing_title, " +
  "listing_text, listings, offers, sold_price, sold_to, sold_at, notes, updated_at, added:profiles!flip_items_added_by_fkey(full_name, email)";

export type FlipRow = Record<string, unknown> & { added?: { full_name: string | null; email: string | null } | null };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

export function toFlipItem(r: FlipRow): FlipItem {
  return {
    id: str(r.id),
    status: toStatus(r.status) ?? "found",
    title: str(r.title),
    category: str(r.category) || "Other",
    description: str(r.description),
    photos: arr(r.photos).filter((p): p is string => typeof p === "string"),
    sourceUrl: str(r.source_url),
    sellerName: str(r.seller_name),
    location: str(r.location),
    askingPrice: num(r.asking_price),
    resaleEstimate: num(r.resale_estimate),
    repairEstimate: num(r.repair_estimate) ?? 0,
    offerAmount: num(r.offer_amount),
    sellerCounter: num(r.seller_counter),
    meetupAt: str(r.meetup_at) || null,
    meetupPlace: str(r.meetup_place),
    boughtPrice: num(r.bought_price),
    boughtAt: str(r.bought_at) || null,
    repairSpent: num(r.repair_spent) ?? 0,
    otherCosts: num(r.other_costs) ?? 0,
    listPrice: num(r.list_price),
    listingTitle: str(r.listing_title),
    listingText: str(r.listing_text),
    listings: arr(r.listings).filter((l): l is ListingLink => !!l && typeof l === "object" && typeof (l as ListingLink).url === "string"),
    offers: arr(r.offers).filter((o): o is BuyerOffer => !!o && typeof o === "object" && typeof (o as BuyerOffer).amount === "number"),
    soldPrice: num(r.sold_price),
    soldTo: str(r.sold_to),
    soldAt: str(r.sold_at) || null,
    notes: str(r.notes),
    addedByName: r.added?.full_name || r.added?.email || "",
    updatedAt: str(r.updated_at),
  };
}

export interface Rig {
  id: string;
  name: string;
  kind: string;
  condition: string;
  detail: string;
}

export type FlipLoad = { items: FlipItem[]; jobs: BoardJob[]; rigs: Rig[]; ready: boolean };

/**
 * Everything the Flip screens show: the company's items (until the 0412 SQL
 * runs there are none and `ready` is false), its real jobs, and its trucks
 * and trailers.
 */
export async function loadFlip(organizationId: string): Promise<FlipLoad> {
  const db = flipDb();
  const [items, jobs, rigs] = await Promise.all([
    db.from("flip_items").select(FLIP_COLUMNS).eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(1000),
    listBoardJobs().catch(() => [] as BoardJob[]),
    createClient()
      .then((sb) => sb.from("fleet_assets").select("id, name, kind, condition, year, make, model, retired_on").eq("organization_id", organizationId).is("retired_on", null).order("name"))
      .catch(() => ({ data: null })),
  ]);
  const rigRows = ((rigs as { data: unknown }).data ?? []) as { id: string; name: string; kind: string; condition: string; year: number | null; make: string | null; model: string | null }[];
  return {
    items: items.error ? [] : ((items.data ?? []) as unknown as FlipRow[]).map(toFlipItem),
    jobs,
    rigs: rigRows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, condition: r.condition, detail: [r.year, r.make, r.model].filter(Boolean).join(" ") })),
    ready: !items.error,
  };
}
