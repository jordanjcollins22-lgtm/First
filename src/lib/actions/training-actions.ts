"use server";

import { revalidatePath } from "next/cache";

import { crewPath, jobIdFromCrewToken } from "@/lib/crew-link";
import { saveMulchTry, type SaveQuizResult } from "@/lib/data/training";
import { log } from "@/lib/log";
import { MULCH_QUIZ } from "@/lib/training/mulch-quiz";

/** One try at the mulch quiz, from the crew page (no login: the job's link is the key). Never throws. */
export async function sendMulchQuiz(raw: { token: string; profileId: string; personName: string; answers: Record<string, string> }): Promise<SaveQuizResult> {
  try {
    const jobId = jobIdFromCrewToken(String(raw.token ?? "").slice(0, 80));
    if (!jobId) return { ok: false, error: "This link isn't a job. Ask the office for the crew link." };
    const answers: Record<string, string> = {};
    for (const q of MULCH_QUIZ) {
      const a = raw.answers?.[q.id];
      if (typeof a === "string" && q.choices.includes(a)) answers[q.id] = a;
    }
    const result = await saveMulchTry({
      jobId,
      profileId: typeof raw.profileId === "string" && raw.profileId ? raw.profileId.slice(0, 40) : null,
      personName: typeof raw.personName === "string" ? raw.personName.replace(/\s+/g, " ").trim().slice(0, 80) : "",
      answers,
    });
    if (result.ok && result.passed) revalidatePath(crewPath(jobId));
    return result;
  } catch (error) {
    log.error("training.quiz-threw", error);
    return { ok: false, error: "It didn't save. Try again, or call the office." };
  }
}
