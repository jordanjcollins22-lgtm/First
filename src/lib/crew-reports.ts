/**
 * Reports a technician sends from the job, through the crew page.
 *
 * Two kinds, in Jordan's words: "the client's asking for additional work",
 * or "they needed to change some positioning of something".
 */
export type CrewReportKind = "extra_work" | "position_change";

export const CREW_REPORT_KINDS: CrewReportKind[] = ["extra_work", "position_change"];
export const MAX_CREW_REPORT_PHOTOS = 4;

export function isCrewReportKind(v: unknown): v is CrewReportKind {
  return v === "extra_work" || v === "position_change";
}

/** Where a job's report photos live in the canvas-images bucket. */
export function crewReportFolder(jobId: string): string {
  return `crew-reports/${jobId}`;
}

/** A photo path counts only inside its own job's folder. */
export function isCrewReportPhoto(jobId: string, path: unknown): path is string {
  return (
    typeof path === "string" &&
    !path.includes("..") &&
    new RegExp(`^${crewReportFolder(jobId)}/[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path)
  );
}

/**
 * The text the office gets. No prices: a technician never quotes extra work,
 * the office does.
 */
export function crewReportAlert(input: {
  kind: CrewReportKind;
  clientName: string;
  area: string;
  note: string;
  reporterName: string;
  photos: number;
  link: string;
}): string {
  const who = input.reporterName ? ` From ${input.reporterName}.` : "";
  const where = input.area ? ` (${input.area})` : "";
  const note = input.note.length > 280 ? `${input.note.slice(0, 277)}...` : input.note;
  const pics = input.photos ? ` ${input.photos} photo${input.photos === 1 ? "" : "s"}.` : "";
  const head =
    input.kind === "extra_work"
      ? `${input.clientName}: client is asking for more work${where}.`
      : `${input.clientName}: something was moved on site${where}. The job sheet needs a reprint.`;
  return `${head} "${note}"${who}${pics} ${input.link}`;
}
