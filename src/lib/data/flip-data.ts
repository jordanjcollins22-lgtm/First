import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseState, type FlipItem, type FlipState } from "@/lib/flip";

/** The flip tables aren't in the generated types; the shapes are checked here. */
export const flipDb = () => createAdminClient() as unknown as SupabaseClient;

export type FlipItemRow = {
  id: string;
  title: string;
  category: string;
  description: string;
  photos: unknown;
  asking_price: number;
  resale_value: number;
  repair_cost: number;
  condition: string;
  size: number;
  location: string;
};

export function toFlipItem(r: FlipItemRow): FlipItem {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    description: r.description ?? "",
    photos: Array.isArray(r.photos) ? r.photos.filter((p): p is string => typeof p === "string") : [],
    askingPrice: r.asking_price,
    resaleValue: r.resale_value,
    repairCost: r.repair_cost ?? 0,
    condition: r.condition ?? "Good",
    size: r.size ?? 1,
    location: r.location ?? "",
  };
}

export type FlipLoad = { items: FlipItem[]; state: FlipState; ready: boolean };

/**
 * The Market's real items and this player's save. `ready` is false until the
 * 0411 SQL has been run; the game still plays (saved in the browser) with an
 * empty Market.
 */
export async function loadFlip(organizationId: string, profileId: string): Promise<FlipLoad> {
  const db = flipDb();
  const [items, save] = await Promise.all([
    db
      .from("flip_items")
      .select("id, title, category, description, photos, asking_price, resale_value, repair_cost, condition, size, location")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(500),
    db.from("flip_saves").select("state").eq("profile_id", profileId).maybeSingle(),
  ]);
  if (items.error || save.error) return { items: [], state: parseState(null), ready: false };
  return {
    items: ((items.data ?? []) as FlipItemRow[]).map(toFlipItem),
    state: parseState((save.data as { state?: unknown } | null)?.state),
    ready: true,
  };
}
