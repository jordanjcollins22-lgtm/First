import { randomUUID } from "node:crypto";

import {
  MAX_CREW_REPORT_PHOTOS,
  crewReportAlert,
  crewReportFolder,
  isCrewReportKind,
  isCrewReportPhoto,
  type CrewReportKind,
} from "@/lib/crew-reports";
import { crewPath, jobIdFromCrewToken } from "@/lib/crew-link";
import { JS_ORG_ID, alertTeam, appBase } from "@/lib/data/ad-lead-autopilot";
import { untyped } from "@/lib/data/client-automations";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "canvas-images";
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** One job can't be flooded from a forwarded link. */
const MAX_REPORTS_PER_JOB_PER_DAY = 20;

export type CrewReportResult = { ok: true } | { ok: false; error: string };

export interface CrewReport {
  id: string;
  kind: CrewReportKind;
  area: string | null;
  note: string;
  photoPaths: string[];
  reporterName: string | null;
  createdAt: string;
}

async function clientOf(jobId: string): Promise<{ clientName: string } | null> {
  const { data } = await untyped(createAdminClient())
    .from("jobs")
    .select("id, name, properties(customers(name))")
    .eq("id", jobId)
    .maybeSingle();
  if (!data) return null;
  const property = (Array.isArray(data.properties) ? data.properties[0] : data.properties) as
    | { customers?: { name?: string } | { name?: string }[] | null }
    | null;
  const customer = Array.isArray(property?.customers) ? property?.customers[0] : property?.customers;
  return { clientName: customer?.name || (data.name as string) || "A job" };
}

/** A place in storage for one report photo; the phone uploads to it straight. */
export async function crewReportPhotoSlot(input: {
  token: string;
  type: string;
  size: number;
}): Promise<{ ok: true; path: string; uploadToken: string } | { ok: false; error: string }> {
  const jobId = jobIdFromCrewToken(input.token);
  if (!jobId || !(await clientOf(jobId))) return { ok: false, error: "This crew link isn't valid." };
  if (!/^image\/(jpeg|png|webp)$/.test(input.type)) return { ok: false, error: "That isn't a photo we can open. Try again with the camera." };
  if (!(input.size > 0) || input.size > MAX_PHOTO_BYTES) return { ok: false, error: "That photo is too big. Try a smaller one." };
  const ext = input.type === "image/png" ? "png" : input.type === "image/webp" ? "webp" : "jpg";
  const path = `${crewReportFolder(jobId)}/${randomUUID()}.${ext}`;
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    log.error("crew-report.photo-slot-failed", error);
    return { ok: false, error: "Couldn't get that photo ready to send. Try again in a moment." };
  }
  return { ok: true, path, uploadToken: data.token };
}

export async function saveCrewReport(input: {
  token: string;
  kind: unknown;
  area: string;
  note: string;
  reporterName: string;
  photoPaths: unknown[];
  isTest: boolean;
}): Promise<CrewReportResult> {
  const jobId = jobIdFromCrewToken(input.token);
  const job = jobId ? await clientOf(jobId) : null;
  if (!jobId || !job) return { ok: false, error: "This crew link isn't valid. Ask the office for a new one." };
  if (!isCrewReportKind(input.kind)) return { ok: false, error: "Pick what you're reporting." };
  if (input.note.length < 5) {
    return {
      ok: false,
      error: input.kind === "extra_work" ? "Say what the client is asking for." : "Say what moved and where it is now.",
    };
  }
  const photos = input.photoPaths.filter((p): p is string => isCrewReportPhoto(jobId, p)).slice(0, MAX_CREW_REPORT_PHOTOS);
  if (input.kind === "position_change" && photos.length === 0) {
    return { ok: false, error: "Add a photo of where it is now, so the next crew puts it in the same spot." };
  }

  const db = untyped(createAdminClient());
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("crew_reports").select("id", { count: "exact", head: true }).eq("job_id", jobId).gte("created_at", since);
  if ((count ?? 0) >= MAX_REPORTS_PER_JOB_PER_DAY) return { ok: false, error: "That's a lot of reports for one job today. Call the office." };

  const { error } = await db.from("crew_reports").insert({
    organization_id: JS_ORG_ID,
    job_id: jobId,
    kind: input.kind,
    area: input.area || null,
    note: input.note,
    photo_paths: photos,
    reporter_name: input.reporterName || null,
    is_test: input.isTest,
  });
  if (error) {
    log.error("crew-report.insert-failed", error);
    return { ok: false, error: "It didn't save. Try again, or call the office." };
  }
  if (!input.isTest) {
    await alertTeam(
      crewReportAlert({
        kind: input.kind,
        clientName: job.clientName,
        area: input.area,
        note: input.note,
        reporterName: input.reporterName,
        photos: photos.length,
        link: `${appBase()}${crewPath(jobId)}#reports`,
      }),
    );
  }
  return { ok: true };
}

/**
 * What crews have reported on this job and the office hasn't ticked off yet,
 * newest first. Shown on the crew page so a moved item is installed the same
 * way next time. Before the migration is applied the table is missing: no
 * reports, and the page still loads.
 */
export async function loadCrewReports(jobId: string): Promise<CrewReport[]> {
  try {
    const { data, error } = await untyped(createAdminClient())
      .from("crew_reports")
      .select("id, kind, area, note, photo_paths, reporter_name, created_at")
      .eq("job_id", jobId)
      .eq("is_test", false)
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error || !data) return [];
    return data.map((r) => ({
      id: r.id as string,
      kind: r.kind as CrewReportKind,
      area: (r.area as string | null) ?? null,
      note: r.note as string,
      photoPaths: ((r.photo_paths as string[] | null) ?? []).filter((p) => isCrewReportPhoto(jobId, p)),
      reporterName: (r.reporter_name as string | null) ?? null,
      createdAt: r.created_at as string,
    }));
  } catch {
    return [];
  }
}
