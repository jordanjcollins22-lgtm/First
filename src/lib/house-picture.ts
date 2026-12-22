import type { LightArea } from "@/lib/ad-leads";

/**
 * The lit-up picture of a lead's own house (Jordan, Dec 7): when there is a
 * photo of the front of the house (Google Street View, or one they text
 * us), the first text carries the house with the lights on and the price.
 * No photo, and the first text asks for one.
 *
 * Pure parts here; the calls to Google are in lib/data/house-picture.ts.
 */

export const STREET_VIEW_BASE = "https://maps.googleapis.com/maps/api/streetview";

/** Street View's free "is there a picture here" check, outdoor pictures only, close to the house. */
export function streetViewMetadataUrl(lat: number, lng: number, key: string, radius = 60): string {
  const q = new URLSearchParams({ location: `${lat},${lng}`, radius: String(radius), source: "outdoor", key });
  return `${STREET_VIEW_BASE}/metadata?${q}`;
}

/**
 * The picture itself: the panorama the metadata found, the camera turned
 * from where that picture was taken toward the house (Google's own default
 * aim misses at the end of a cul-de-sac).
 */
export function streetViewImageUrl(panoId: string, heading: number, key: string): string {
  const q = new URLSearchParams({ size: "640x640", pano: panoId, heading: heading.toFixed(1), fov: "45", pitch: "4", return_error_code: "true", key });
  return `${STREET_VIEW_BASE}?${q}`;
}

/** Compass bearing (0 = north, 90 = east) from one point to another. */
export function bearing(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const rad = Math.PI / 180;
  const y = Math.sin((toLng - fromLng) * rad) * Math.cos(toLat * rad);
  const x = Math.cos(fromLat * rad) * Math.sin(toLat * rad) - Math.sin(fromLat * rad) * Math.cos(toLat * rad) * Math.cos((toLng - fromLng) * rad);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
}

/** The middle of the county's house outline ([lng, lat] points), or null. */
export function houseCenter(footprint: [number, number][] | null | undefined): { lat: number; lng: number } | null {
  if (!footprint?.length) return null;
  const lng = footprint.reduce((t, p) => t + p[0], 0) / footprint.length;
  const lat = footprint.reduce((t, p) => t + p[1], 0) / footprint.length;
  return { lat, lng };
}

export interface StreetViewMeta {
  status?: string;
  copyright?: string;
  date?: string;
  location?: { lat: number; lng: number };
  pano_id?: string;
}

/**
 * Whether the Street View answer is a real Google car picture of the
 * street: "OK", taken by Google (not somebody's uploaded 360 photo).
 */
export function usableStreetView(meta: StreetViewMeta | null): boolean {
  if (!meta || meta.status !== "OK" || !meta.pano_id || !meta.location) return false;
  return /google/i.test(meta.copyright ?? "");
}

const AREA_WORDS: Record<LightArea, string> = {
  roofline: "warm white C9 LED Christmas bulbs along the front roofline and gutters",
  sides: "warm white C9 LED Christmas bulbs along the side rooflines",
  back: "warm white C9 LED Christmas bulbs along the back roofline",
  door: "warm white Christmas lights outlining the front door and front windows",
  bushes: "warm white net lights over the front bushes",
  trees: "warm white lights wrapped on the front yard trees",
  walkway: "warm white stake lights along the front walkway",
};

/** What to ask the image model for: the same house at dusk with only the lights they picked. */
/** What stays dark: every area they didn't ask for, named so the model doesn't add it anyway. */
function unlit(areas: LightArea[]): string[] {
  const has = (a: LightArea) => areas.includes(a) || (a === "roofline" && areas.length === 0);
  const dark: string[] = [];
  if (!has("trees")) dark.push("trees");
  if (!has("bushes")) dark.push("bushes and shrubs");
  if (!has("door")) dark.push("the front door, porch and windows");
  if (!has("walkway")) dark.push("the walkway and driveway");
  if (!has("sides")) dark.push("the side rooflines");
  return dark.length ? [`Leave these exactly as they are, with no lights: ${dark.join(", ")}.`] : [];
}

export function litUpPrompt(areas: LightArea[]): string {
  const picked = (areas.length ? areas : (["roofline"] as LightArea[])).map((a) => AREA_WORDS[a]);
  return [
    "Edit this photo. The customer's house is the one in the center of the photo. Keep every building, its shape, the camera angle, the yard, the driveway and everything else exactly as it is.",
    "Make it a clear December evening just after sunset, deep blue sky, windows glowing softly.",
    `Add professionally installed Christmas lights to the center house only: ${picked.join("; ")}.`,
    "Bulbs evenly spaced and neatly straight, following the real lines of the house.",
    "Add ONLY those lights and nothing else. Do not add a wreath, garland, bows, candles in the windows, inflatables, figures, lit-up yard decorations, a lit porch or door frame, or any other holiday decoration.",
    ...unlit(areas),
    "No lights on any other house, no people, no text, no snow, no watermark.",
    "Photorealistic, like a real photo taken from the street.",
  ].join(" ");
}

/**
 * A yard redone, from the client's own photo (spring landscape pre-book).
 * Jordan's rendering rules (Nov 22): only the beds and the lawn change;
 * plants spaced for their grown size and right for Maryland zone 7; nothing
 * spills onto pavement; the house, hardscape and everything else stay as is.
 */
export function yardDesignPrompt(note?: string | null): string {
  return [
    "Edit this photo of a home's yard into a professional landscape design of the same yard. Keep the camera angle, the house, the windows, the doors, the steps, the driveway, the sidewalks, every fence and everything that is not lawn or garden bed exactly as it is.",
    "Change ONLY the garden beds and the lawn: crisp, freshly cut bed edges, dark brown hardwood mulch, a healthy even green lawn, and a layered planting of shrubs, perennials and one or two small ornamental trees that suit Maryland (zone 7).",
    "Space every plant for its grown size. Nothing hangs over or sits on concrete, pavers, steps or the driveway. No plants in front of windows or doors.",
    note ? `The homeowner asked for: ${note.slice(0, 300)}.` : "",
    "Daytime, natural light, photorealistic, like a real photo taken from the same spot. No people, no text, no watermark.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Gemini's generateContent body: the photo plus the instruction, asking for a picture back. */
export function geminiRequest(photoBase64: string, mimeType: string, prompt: string): Record<string, unknown> {
  return {
    contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: photoBase64 } }] }],
    generationConfig: { responseModalities: ["IMAGE"] },
  };
}

/** The first picture in a Gemini answer, as base64, or null. */
export function geminiImage(payload: unknown): { data: string; mimeType: string } | null {
  const candidates = (payload as { candidates?: { content?: { parts?: Record<string, unknown>[] } }[] } | null)?.candidates ?? [];
  for (const c of candidates) {
    for (const part of c.content?.parts ?? []) {
      const inline = (part.inlineData ?? part.inline_data) as { data?: string; mimeType?: string; mime_type?: string } | undefined;
      if (inline?.data) return { data: inline.data, mimeType: inline.mimeType ?? inline.mime_type ?? "image/png" };
    }
  }
  return null;
}

/** Picture links in a HighLevel message's attachments (a photo they texted). */
export function photoUrls(attachments: unknown): string[] {
  if (!Array.isArray(attachments)) return [];
  const out: string[] = [];
  for (const a of attachments) {
    const url = typeof a === "string" ? a : typeof (a as Record<string, unknown>)?.url === "string" ? String((a as Record<string, unknown>).url) : null;
    if (!url || !/^https:\/\//.test(url)) continue;
    if (/\.(mp4|3gpp|3gp|mov|pdf|vcf)(\?|$)/i.test(url)) continue;
    out.push(url);
  }
  return out;
}
