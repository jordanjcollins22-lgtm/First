import type { SupabaseClient } from "@supabase/supabase-js";

import { log } from "@/lib/log";
import type { LightArea } from "@/lib/ad-leads";
import {
  bearing,
  geminiImage,
  geminiRequest,
  litUpPrompt,
  yardDesignPrompt,
  streetViewImageUrl,
  streetViewMetadataUrl,
  usableStreetView,
  type StreetViewMeta,
} from "@/lib/house-picture";

/**
 * Google calls for the lit-up picture (see lib/house-picture.ts).
 *
 * GOOGLE_MAPS_API_KEY (Street View Static API on) finds a photo of the front
 * of the house; GEMINI_API_KEY turns a photo into the house with the lights
 * on. GEMINI_IMAGE_MODEL picks the model. Either key missing: no picture,
 * and the autopilot asks the lead for a photo or tells the team.
 */

export function streetViewKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_STREET_VIEW_API_KEY ||
    ""
  );
}

export function geminiKey(): string {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "";
}

const GEMINI_MODEL = () =>
  process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

/** A Google Street View photo of the house, or null when there isn't one (or no key). */
export async function streetViewPhoto(
  lat: number,
  lng: number,
): Promise<{ body: Buffer; date: string | null } | null> {
  const key = streetViewKey();
  if (!key) return null;
  try {
    const metaRes = await fetch(streetViewMetadataUrl(lat, lng, key), {
      cache: "no-store",
    });
    const meta = (await metaRes
      .json()
      .catch(() => null)) as StreetViewMeta | null;
    if (!usableStreetView(meta) || !meta?.pano_id || !meta.location)
      return null;
    const heading = bearing(meta.location.lat, meta.location.lng, lat, lng);
    const res = await fetch(streetViewImageUrl(meta.pano_id, heading, key), {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return {
      body: Buffer.from(await res.arrayBuffer()),
      date: meta?.date ?? null,
    };
  } catch (error) {
    log.warn("house-picture.street-view-failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** A photo from a link (one they texted us). */
export async function downloadPhoto(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !/^image\//i.test(type)) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** The house with the lights on, as a JPEG, or null (no key, or the model gave no picture). */
export async function litUpPicture(
  photo: Buffer,
  areas: LightArea[],
): Promise<Buffer | null> {
  return editPicture(photo, litUpPrompt(areas));
}

/** Their yard redone, as a JPEG, or null (no key, or the model gave no picture). */
export async function yardDesignPicture(
  photo: Buffer,
  note?: string | null,
): Promise<Buffer | null> {
  return editPicture(photo, yardDesignPrompt(note));
}

/** One photo edited by Gemini with this instruction. */
async function editPicture(photo: Buffer, prompt: string): Promise<Buffer | null> {
  const key = geminiKey();
  if (!key) return null;
  const sharp = (await import("sharp")).default;
  // Upright, at most 1600 px: phone photos are big and sometimes sideways.
  const input = await sharp(photo)
    .rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL()}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(
        geminiRequest(
          input.toString("base64"),
          "image/jpeg",
          prompt,
        ),
      ),
    },
  );
  const payload = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(
      `Gemini ${res.status}: ${JSON.stringify(payload).slice(0, 200)}`,
    );
  const image = geminiImage(payload);
  if (!image) return null;
  return sharp(Buffer.from(image.data, "base64"))
    .jpeg({ quality: 88 })
    .toBuffer();
}

/**
 * Saves the picture on the job and puts it at the top of the proposal in
 * place of the satellite map. Returns the picture's public link.
 */
export async function putPictureOnProposal(
  db: SupabaseClient,
  jobId: string,
  token: string,
  picture: Buffer,
  name: string,
): Promise<string> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(picture).metadata();
  const w = meta.width ?? 1280;
  const h = meta.height ?? 800;
  const path = `${jobId}/${name}.jpg`;
  const { error } = await db.storage
    .from("canvas-images")
    .upload(path, picture, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Picture not saved: ${error.message}`);
  const { data: proposal } = await db
    .from("job_proposals")
    .select("scope_snapshot")
    .eq("token", token)
    .maybeSingle();
  // The satellite map's Zone dots don't line up with a street photo.
  const snapshot = (
    ((proposal as { scope_snapshot?: unknown } | null)?.scope_snapshot ??
      []) as Record<string, unknown>[]
  ).map((z) => ({ ...z, points: [] }));
  const { error: updateError } = await db
    .from("job_proposals")
    .update({
      site_image_path: path,
      site_image_transform: {
        x: w / 2,
        y: h / 2,
        scale: 1,
        rotation: 0,
        canvasWidth: w,
        canvasHeight: h,
      },
      scope_snapshot: snapshot,
    })
    .eq("token", token);
  if (updateError)
    throw new Error(`Proposal picture not set: ${updateError.message}`);
  return db.storage.from("canvas-images").getPublicUrl(path).data.publicUrl;
}
