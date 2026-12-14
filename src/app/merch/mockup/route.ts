import { NextResponse, type NextRequest } from "next/server";

import { isPrintfulConfigured, isSupabaseAdminConfigured } from "@/lib/env";
import { merchItem } from "@/lib/merch";
import { generateMockups, placementsFor } from "@/lib/printful";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Printful's own photo-real mockups of an item with our print files on it.
 *
 * Printful renders each one as a task and allows only a few a minute, and its
 * result links are temporary. So the first time an item is asked for, the
 * mockups are rendered once, copied into our public storage, and every later
 * visit is served from there. Bump MOCKUP_VERSION when a design changes.
 */
const MOCKUP_VERSION = "v10";
const BUCKET = "flyer-ads";
const folder = (id: string) => `merch-mockups/${MOCKUP_VERSION}/${id}`;

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("item") ?? "";
  const item = merchItem(id);
  if (!item || !isPrintfulConfigured || !isSupabaseAdminConfigured) return NextResponse.json({ urls: [] });

  if (request.nextUrl.searchParams.get("info")) {
    return NextResponse.json({ placements: await placementsFor(item.id).catch(() => []) });
  }

  const admin = createAdminClient();
  const storage = admin.storage.from(BUCKET);
  const publicUrl = (path: string) => storage.getPublicUrl(path).data.publicUrl;

  const { data: existing } = await storage.list(folder(item.id));
  const saved = (existing ?? []).filter((f) => f.name.endsWith(".jpg")).map((f) => `${folder(item.id)}/${f.name}`);
  if (saved.length) return NextResponse.json({ urls: saved.sort().map(publicUrl) });

  try {
    const urls = (await generateMockups(item.id, request.nextUrl.origin)).filter((u) => u.startsWith("https://"));
    const out: string[] = [];
    for (const [i, url] of urls.slice(0, 4).entries()) {
      const res = await fetch(url);
      if (!res.ok) continue;
      const path = `${folder(item.id)}/${i}.jpg`;
      const { error } = await storage.upload(path, await res.arrayBuffer(), { contentType: "image/jpeg", upsert: true });
      out.push(error ? url : publicUrl(path));
    }
    return NextResponse.json({ urls: out });
  } catch (err) {
    console.error("merch mockup failed:", err);
    return NextResponse.json({ urls: [], error: err instanceof Error ? err.message : "failed" });
  }
}
