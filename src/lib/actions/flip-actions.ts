"use server";

import { randomUUID } from "node:crypto";

import { FLIP_COLUMNS, flipDb, toFlipItem, type FlipRow } from "@/lib/data/flip-data";
import { getRealProfile } from "@/lib/data/team";
import { FLIP_CATEGORIES, dollars, moveProblem, toStatus, type BuyerOffer, type FlipItem, type ListingLink } from "@/lib/flip";

/**
 * Flip's writes. Anyone with a company login works the shared list; every
 * call checks the login and keeps rows inside that person's company.
 */

type Failed = { ok: false; message: string };
type Saved = { ok: true; item: FlipItem } | Failed;

const NOT_READY = "Flip isn't set up yet. Run the 0412 SQL first.";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const url = (v: unknown) => {
  const s = text(v, 1000);
  return /^https:\/\//i.test(s) ? s : "";
};
const when = (v: unknown) => {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * The fields a person may set, cleaned. Only keys present in the input are
 * returned, so a patch touches only what it names.
 */
function cleanPatch(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  if (has("title")) out.title = text(input.title, 120);
  if (has("category")) out.category = (FLIP_CATEGORIES as readonly string[]).includes(String(input.category)) ? String(input.category) : "Other";
  if (has("description")) out.description = text(input.description, 4000);
  if (has("photos")) out.photos = (Array.isArray(input.photos) ? input.photos : []).map(url).filter(Boolean).slice(0, 10);
  if (has("sourceUrl")) out.source_url = url(input.sourceUrl);
  if (has("sellerName")) out.seller_name = text(input.sellerName, 120);
  if (has("location")) out.location = text(input.location, 120);
  if (has("meetupPlace")) out.meetup_place = text(input.meetupPlace, 200);
  if (has("meetupAt")) out.meetup_at = when(input.meetupAt);
  if (has("listingTitle")) out.listing_title = text(input.listingTitle, 120);
  if (has("listingText")) out.listing_text = text(input.listingText, 4000);
  if (has("soldTo")) out.sold_to = text(input.soldTo, 120);
  if (has("notes")) out.notes = text(input.notes, 4000);
  const money: [string, string, boolean][] = [
    ["askingPrice", "asking_price", false],
    ["resaleEstimate", "resale_estimate", false],
    ["repairEstimate", "repair_estimate", true],
    ["offerAmount", "offer_amount", false],
    ["sellerCounter", "seller_counter", false],
    ["boughtPrice", "bought_price", false],
    ["repairSpent", "repair_spent", true],
    ["otherCosts", "other_costs", true],
    ["listPrice", "list_price", false],
    ["soldPrice", "sold_price", false],
  ];
  for (const [k, col, zero] of money) if (has(k)) out[col] = dollars(input[k]) ?? (zero ? 0 : null);
  if (has("listings")) {
    out.listings = (Array.isArray(input.listings) ? input.listings : [])
      .map((l) => ({ platform: text((l as ListingLink)?.platform, 40) || "Other", url: url((l as ListingLink)?.url) }))
      .filter((l) => l.url)
      .slice(0, 10);
  }
  if (has("offers")) {
    out.offers = (Array.isArray(input.offers) ? input.offers : [])
      .map((o) => {
        const x = o as BuyerOffer;
        return { id: text(x?.id, 60) || randomUUID(), buyer: text(x?.buyer, 120), amount: dollars(x?.amount), note: text(x?.note, 300), at: when(x?.at) ?? new Date().toISOString() };
      })
      .filter((o) => o.amount !== null)
      .slice(0, 50);
  }
  return out;
}

/** The camelCase view of a cleaned patch, to check a move against. */
function patchAsItem(row: Record<string, unknown>): Partial<FlipItem> {
  const map: Record<string, keyof FlipItem> = { offer_amount: "offerAmount", bought_price: "boughtPrice", list_price: "listPrice", sold_price: "soldPrice" };
  const out: Partial<FlipItem> = {};
  for (const [col, key] of Object.entries(map)) if (col in row) (out as Record<string, unknown>)[key] = row[col];
  return out;
}

export async function createFlipItem(input: Record<string, unknown>): Promise<Saved> {
  const profile = await getRealProfile();
  if (!profile) return { ok: false, message: "Sign in again." };
  const row = cleanPatch(input);
  if (!row.title || String(row.title).length < 3) return { ok: false, message: "Give it a title." };
  const { data, error } = await flipDb()
    .from("flip_items")
    .insert({ ...row, status: "found", organization_id: profile.organization_id, added_by: profile.id, updated_by: profile.id })
    .select(FLIP_COLUMNS)
    .single();
  if (error || !data) return { ok: false, message: NOT_READY };
  return { ok: true, item: toFlipItem(data as unknown as FlipRow) };
}

/** Change an item's details, and move it along the loop when `status` is given. */
export async function updateFlipItem(id: string, input: Record<string, unknown>, status?: string): Promise<Saved> {
  const profile = await getRealProfile();
  if (!profile) return { ok: false, message: "Sign in again." };
  const db = flipDb();
  const { data: current, error: readError } = await db.from("flip_items").select(FLIP_COLUMNS).eq("id", id).eq("organization_id", profile.organization_id).maybeSingle();
  if (readError) return { ok: false, message: NOT_READY };
  if (!current) return { ok: false, message: "That item is gone." };
  const item = toFlipItem(current as unknown as FlipRow);
  const row = cleanPatch(input);
  if ("title" in row && String(row.title).length < 3) return { ok: false, message: "Give it a title." };
  if (status !== undefined) {
    const to = toStatus(status);
    if (!to) return { ok: false, message: "Unknown step." };
    const problem = moveProblem(item, to, patchAsItem(row));
    if (problem) return { ok: false, message: problem };
    row.status = to;
    if (to === "bought" && !item.boughtAt) row.bought_at = new Date().toISOString();
    if (to === "sold") row.sold_at = new Date().toISOString();
    if (to === "listed" && item.status === "sold") Object.assign(row, { sold_price: null, sold_at: null, sold_to: "" });
  }
  const { data, error } = await db
    .from("flip_items")
    .update({ ...row, updated_by: profile.id, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", profile.organization_id)
    .select(FLIP_COLUMNS)
    .single();
  if (error || !data) return { ok: false, message: "Couldn't save. Try again." };
  return { ok: true, item: toFlipItem(data as unknown as FlipRow) };
}

/** A signed link the browser uploads one photo to. */
export async function flipPhotoUpload(fileName: string): Promise<{ ok: true; path: string; token: string; publicUrl: string } | Failed> {
  const profile = await getRealProfile();
  if (!profile) return { ok: false, message: "Sign in again." };
  const ext = (fileName.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  const path = `${profile.organization_id}/${randomUUID()}.${ext}`;
  const storage = flipDb().storage.from("flip-photos");
  const { data, error } = await storage.createSignedUploadUrl(path);
  if (error || !data) return { ok: false, message: NOT_READY };
  return { ok: true, path, token: data.token, publicUrl: storage.getPublicUrl(path).data.publicUrl };
}
