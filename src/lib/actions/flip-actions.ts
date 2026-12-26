"use server";

import { randomUUID } from "node:crypto";

import { flipDb, toFlipItem, type FlipItemRow } from "@/lib/data/flip-data";
import { getRealProfile } from "@/lib/data/team";
import { FLIP_CATEGORIES, parseState, type FlipItem } from "@/lib/flip";
import { isOwnerLevel } from "@/lib/roles";

/**
 * JS Flip's writes. Players save their own game; only the owner puts real
 * items on (or takes them off) the Market. Every call checks the login.
 */

type Failed = { ok: false; message: string };

async function player() {
  const profile = await getRealProfile();
  if (!profile) return null;
  return profile;
}

async function owner() {
  const profile = await player();
  return profile && isOwnerLevel(profile.roles) ? profile : null;
}

export async function saveFlipState(state: unknown): Promise<{ ok: true } | Failed> {
  const profile = await player();
  if (!profile) return { ok: false, message: "Sign in again." };
  const clean = parseState(state);
  if (JSON.stringify(clean).length > 400_000) return { ok: false, message: "Save is too big." };
  const { error } = await flipDb()
    .from("flip_saves")
    .upsert({ profile_id: profile.id, state: clean, updated_at: new Date().toISOString() }, { onConflict: "profile_id" });
  return error ? { ok: false, message: "Couldn't save to the server." } : { ok: true };
}

export async function resetFlipState(): Promise<{ ok: true } | Failed> {
  const profile = await player();
  if (!profile) return { ok: false, message: "Sign in again." };
  const { error } = await flipDb().from("flip_saves").delete().eq("profile_id", profile.id);
  return error ? { ok: false, message: error.message } : { ok: true };
}

/** A signed link the owner's browser uploads one item photo to. */
export async function flipPhotoUpload(fileName: string): Promise<{ ok: true; path: string; token: string; publicUrl: string } | Failed> {
  const profile = await owner();
  if (!profile) return { ok: false, message: "Only the owner can add items." };
  const ext = (fileName.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  const path = `${profile.organization_id}/${randomUUID()}.${ext}`;
  const storage = flipDb().storage.from("flip-photos");
  const { data, error } = await storage.createSignedUploadUrl(path);
  if (error || !data) return { ok: false, message: "Photo upload isn't set up yet. Run the 0412 SQL first." };
  return { ok: true, path, token: data.token, publicUrl: storage.getPublicUrl(path).data.publicUrl };
}

const int = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : NaN;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function addFlipItem(input: {
  title: unknown;
  category: unknown;
  description: unknown;
  photos: unknown;
  askingPrice: unknown;
  resaleValue: unknown;
  repairCost: unknown;
  condition: unknown;
  size: unknown;
  location: unknown;
}): Promise<{ ok: true; item: FlipItem } | Failed> {
  const profile = await owner();
  if (!profile) return { ok: false, message: "Only the owner can add items." };
  const title = text(input.title, 120);
  if (title.length < 3) return { ok: false, message: "Give it a title." };
  const asking = int(input.askingPrice, 1, 1_000_000);
  const resale = int(input.resaleValue, 1, 1_000_000);
  if (!Number.isFinite(asking) || !Number.isFinite(resale)) return { ok: false, message: "Enter the asking price and resale value." };
  const category = (FLIP_CATEGORIES as readonly string[]).includes(String(input.category)) ? String(input.category) : "Other";
  const photos = Array.isArray(input.photos)
    ? input.photos.filter((p): p is string => typeof p === "string" && p.startsWith("https://")).slice(0, 8)
    : [];
  const row = {
    organization_id: profile.organization_id,
    title,
    category,
    description: text(input.description, 2000),
    photos,
    asking_price: asking,
    resale_value: resale,
    repair_cost: int(input.repairCost, 0, 1_000_000) || 0,
    condition: text(input.condition, 40) || "Good",
    size: int(input.size, 1, 3) || 1,
    location: text(input.location, 80),
    created_by: profile.id,
  };
  const { data, error } = await flipDb()
    .from("flip_items")
    .insert(row)
    .select("id, title, category, description, photos, asking_price, resale_value, repair_cost, condition, size, location")
    .single();
  if (error || !data) return { ok: false, message: "Couldn't save. Run the 0412 SQL first." };
  return { ok: true, item: toFlipItem(data as FlipItemRow) };
}

/** Off the Market for everyone. Players who already bought it keep theirs. */
export async function removeFlipItem(id: string): Promise<{ ok: true } | Failed> {
  const profile = await owner();
  if (!profile) return { ok: false, message: "Only the owner can remove items." };
  const { error } = await flipDb()
    .from("flip_items")
    .update({ active: false })
    .eq("id", id)
    .eq("organization_id", profile.organization_id);
  return error ? { ok: false, message: error.message } : { ok: true };
}
