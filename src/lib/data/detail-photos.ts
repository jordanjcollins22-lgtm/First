import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { JobPhoto, PortfolioJob } from "@/lib/detail-quotes";

/**
 * Photos a client sends with an Apex quote request. The browser uploads each
 * one straight to storage through a signed upload link, into a folder named
 * for that one form; on send, the server lists the folder, so a client can
 * never point the request at someone else's files. Server only.
 */

export const DETAIL_PHOTO_BUCKET = "canvas-images";
export const MAX_DETAIL_PHOTOS = 8;
const MAX_BYTES = 15 * 1024 * 1024;
const DRAFT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const isDetailDraftId = (id: unknown): id is string =>
  typeof id === "string" && DRAFT_ID.test(id);
const folder = (draftId: string) => `detail-requests/${draftId}`;

export async function detailPhotoSlot(input: {
  draftId: string;
  type: string;
  size: number;
}): Promise<
  { ok: true; path: string; uploadToken: string } | { ok: false; error: string }
> {
  if (!isDetailDraftId(input.draftId))
    return { ok: false, error: "Reload the page and try again." };
  if (!/^image\/(jpeg|png|webp)$/.test(input.type))
    return {
      ok: false,
      error: "That isn't a photo we can open. Try a JPEG or PNG.",
    };
  if (!(input.size > 0) || input.size > MAX_BYTES)
    return { ok: false, error: "That photo is too big. Try a smaller one." };
  const ext =
    input.type === "image/png"
      ? "png"
      : input.type === "image/webp"
        ? "webp"
        : "jpg";
  const path = `${folder(input.draftId)}/${randomUUID()}.${ext}`;
  const { data, error } = await createAdminClient()
    .storage.from(DETAIL_PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data)
    return {
      ok: false,
      error: "Couldn't get that photo ready. Try again in a moment.",
    };
  return { ok: true, path, uploadToken: data.token };
}

export async function removeDetailPhoto(draftId: string, path: string) {
  if (
    isDetailDraftId(draftId) &&
    typeof path === "string" &&
    path.startsWith(`${folder(draftId)}/`) &&
    !path.includes("..")
  )
    await createAdminClient()
      .storage.from(DETAIL_PHOTO_BUCKET)
      .remove([path])
      .catch(() => undefined);
}

/** The photos actually uploaded for this form. */
export async function detailPhotosInDraft(draftId: string): Promise<string[]> {
  if (!isDetailDraftId(draftId)) return [];
  const { data } = await createAdminClient()
    .storage.from(DETAIL_PHOTO_BUCKET)
    .list(folder(draftId), { limit: 50 });
  return (data ?? [])
    .filter((f) => /\.(jpg|png|webp)$/.test(f.name))
    .map((f) => `${folder(draftId)}/${f.name}`)
    .slice(0, MAX_DETAIL_PHOTOS);
}

/** Links Apex's screens can show for a day (the bucket may be private). */
export async function signedDetailPhotos(paths: unknown): Promise<string[]> {
  const list = (Array.isArray(paths) ? paths : []).filter(
    (p): p is string =>
      typeof p === "string" && p.startsWith("detail-requests/"),
  );
  if (!list.length) return [];
  try {
    const { data } = await createAdminClient()
      .storage.from(DETAIL_PHOTO_BUCKET)
      .createSignedUrls(list, 60 * 60 * 24);
    return (data ?? []).map((d) => d.signedUrl ?? "").filter(Boolean);
  } catch (err) {
    console.error("couldn't sign detail photos:", err);
    return [];
  }
}

// ------------------------------------------------------------ job photos

const JOB_PHOTO_RE =
  /^detail-jobs\/[0-9a-f-]{36}\/(during|after)-[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const isJobPhotoPath = (p: unknown): p is string =>
  typeof p === "string" && JOB_PHOTO_RE.test(p);

/** A place in storage for one of Apex's during/after photos of a job. */
export async function jobPhotoSlot(input: {
  quoteId: string;
  kind: "during" | "after";
  type: string;
  size: number;
}): Promise<
  { ok: true; path: string; uploadToken: string } | { ok: false; error: string }
> {
  if (!/^image\/(jpeg|png|webp)$/.test(input.type))
    return {
      ok: false,
      error: "That isn't a photo we can open. Try a JPEG or PNG.",
    };
  if (!(input.size > 0) || input.size > MAX_BYTES)
    return { ok: false, error: "That photo is too big. Try a smaller one." };
  const ext =
    input.type === "image/png"
      ? "png"
      : input.type === "image/webp"
        ? "webp"
        : "jpg";
  const path = `detail-jobs/${input.quoteId}/${input.kind}-${randomUUID()}.${ext}`;
  const { data, error } = await createAdminClient()
    .storage.from(DETAIL_PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data)
    return {
      ok: false,
      error: "Couldn't get that photo ready. Try again in a moment.",
    };
  return { ok: true, path, uploadToken: data.token };
}

type StoredJobPhoto = { path: string; kind: "during" | "after"; at?: string };

function storedJobPhotos(raw: unknown): StoredJobPhoto[] {
  return (Array.isArray(raw) ? raw : []).filter(
    (p): p is StoredJobPhoto =>
      p &&
      isJobPhotoPath(p.path) &&
      (p.kind === "during" || p.kind === "after"),
  );
}

/** Signed links for a job's during/after photos, in the order taken. */
export async function signedJobPhotos(raw: unknown): Promise<JobPhoto[]> {
  const list = storedJobPhotos(raw);
  if (!list.length) return [];
  try {
    const { data } = await createAdminClient()
      .storage.from(DETAIL_PHOTO_BUCKET)
      .createSignedUrls(
        list.map((p) => p.path),
        60 * 60 * 24,
      );
    return list.map((p, i) => ({
      path: p.path,
      kind: p.kind,
      url: data?.[i]?.signedUrl ?? "",
    }));
  } catch (err) {
    console.error("couldn't sign job photos:", err);
    return [];
  }
}

/** Finished jobs with photos, newest first: vehicles only, never who or where. */
export async function partnerPortfolioRows(
  partnerId: string,
  limit: number,
): Promise<PortfolioJob[]> {
  try {
    const { data } = await createAdminClient()
      .from("detail_quotes")
      .select("id, vehicles, job_photos, updated_at")
      .eq("partner_id", partnerId)
      .neq("job_photos", "[]")
      .order("updated_at", { ascending: false })
      .limit(limit);
    const out: PortfolioJob[] = [];
    for (const row of data ?? []) {
      const photos = await signedJobPhotos(row.job_photos);
      if (!photos.length) continue;
      const vehicles = (Array.isArray(row.vehicles) ? row.vehicles : []) as {
        name?: string;
        type?: string;
      }[];
      out.push({
        id: row.id,
        title:
          vehicles
            .map((v) => v.name || v.type)
            .filter(Boolean)
            .join(" + ") || "Detail",
        during: photos
          .filter((p) => p.kind === "during" && p.url)
          .map((p) => p.url),
        after: photos
          .filter((p) => p.kind === "after" && p.url)
          .map((p) => p.url),
      });
    }
    return out;
  } catch (err) {
    console.error("couldn't read the portfolio:", err);
    return [];
  }
}
