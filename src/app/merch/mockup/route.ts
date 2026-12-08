import { NextResponse, type NextRequest } from "next/server";

import { isPrintfulConfigured } from "@/lib/env";
import { merchItem } from "@/lib/merch";
import { generateMockups } from "@/lib/printful";

/**
 * Printful's own mockups of an item with our print files on it.
 *
 * Kept per server instance for a day, because each one is a task Printful
 * renders and rate-limits. The page falls back to our own mockup when this
 * returns nothing.
 */
const cache = new Map<string, { at: number; urls: string[] }>();
const DAY = 86_400_000;

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("item") ?? "";
  const item = merchItem(id);
  if (!item || !isPrintfulConfigured) return NextResponse.json({ urls: [] });

  const hit = cache.get(item.id);
  if (hit && Date.now() - hit.at < DAY) return NextResponse.json({ urls: hit.urls });

  try {
    const urls = (await generateMockups(item.id, request.nextUrl.origin)).filter((u) => u.startsWith("https://"));
    cache.set(item.id, { at: Date.now(), urls });
    return NextResponse.json({ urls });
  } catch (err) {
    console.error("merch mockup failed:", err);
    return NextResponse.json({ urls: [] });
  }
}
