"use server";

import { revalidatePath } from "next/cache";

import { crewPath, jobIdFromCrewToken } from "@/lib/crew-link";
import { crewReportPhotoSlot, saveCrewReport, type CrewReportResult } from "@/lib/data/crew-reports";
import { log } from "@/lib/log";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * The crew page has no login: the job's own link is the key, as it is for
 * reading the page. Every call checks that link is a real job before it
 * writes anything.
 */
export async function startCrewReportPhoto(input: { token: string; type: string; size: number }) {
  try {
    return await crewReportPhotoSlot({ token: clean(input.token, 80), type: clean(input.type, 40), size: Number(input.size) });
  } catch (error) {
    log.error("crew-report.photo-slot-threw", error);
    return { ok: false as const, error: "Couldn't get that photo ready to send. Try again in a moment." };
  }
}

/** A report from the job. Results, never throws: a thrown action loses its message in production. */
export async function sendCrewReport(raw: {
  token: string;
  kind: string;
  area: string;
  note: string;
  reporterName: string;
  photoPaths: string[];
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<CrewReportResult> {
  if (clean(raw.website, 200)) return { ok: true };
  try {
    const token = clean(raw.token, 80);
    const result = await saveCrewReport({
      token,
      kind: raw.kind,
      area: clean(raw.area, 120),
      note: typeof raw.note === "string" ? raw.note.trim().slice(0, 2000) : "",
      reporterName: clean(raw.reporterName, 80),
      photoPaths: Array.isArray(raw.photoPaths) ? raw.photoPaths.slice(0, 10) : [],
      isTest: Boolean(raw.test),
    });
    const jobId = jobIdFromCrewToken(token);
    if (result.ok && jobId) revalidatePath(crewPath(jobId));
    return result;
  } catch (error) {
    log.error("crew-report.threw", error);
    return { ok: false, error: "It didn't save. Try again, or call the office." };
  }
}
