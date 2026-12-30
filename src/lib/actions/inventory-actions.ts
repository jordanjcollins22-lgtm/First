"use server";

import { revalidatePath } from "next/cache";

import { jobIdFromCrewToken } from "@/lib/crew-link";
import { reportPickProblem, stampPickLine, type InventoryResult } from "@/lib/data/inventory";
import { inventoryPickPath, isPickStep } from "@/lib/inventory";
import { log } from "@/lib/log";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * The pick page has no login: the job's own id is the key, as it is for
 * reading the page. Every call checks the job has a pick list before it
 * writes. Results, never throws.
 */
export async function initialPickLine(raw: {
  jobId: string;
  lineId: string;
  step: string;
  initials: string | null;
  returnedQty?: number | null;
}): Promise<InventoryResult> {
  const jobId = jobIdFromCrewToken(String(raw.jobId ?? ""));
  if (!jobId || !UUID.test(String(raw.lineId)) || !isPickStep(raw.step)) return { ok: false, error: "This pick list isn't valid." };
  try {
    const res = await stampPickLine({
      jobId,
      lineId: String(raw.lineId),
      step: raw.step,
      initials: raw.initials == null ? null : String(raw.initials),
      returnedQty: raw.returnedQty == null ? null : Number(raw.returnedQty),
    });
    revalidatePath(inventoryPickPath(jobId));
    return res;
  } catch (error) {
    log.error("inventory.initial-threw", error);
    return { ok: false, error: "Couldn't save that. Try again in a moment." };
  }
}

export async function flagPickProblem(raw: { jobId: string; lineId: string; problem: string }): Promise<InventoryResult> {
  const jobId = jobIdFromCrewToken(String(raw.jobId ?? ""));
  if (!jobId || !UUID.test(String(raw.lineId))) return { ok: false, error: "This pick list isn't valid." };
  try {
    const res = await reportPickProblem({ jobId, lineId: String(raw.lineId), problem: String(raw.problem ?? "") });
    revalidatePath(inventoryPickPath(jobId));
    return res;
  } catch (error) {
    log.error("inventory.problem-threw", error);
    return { ok: false, error: "Couldn't save that. Try again in a moment." };
  }
}
