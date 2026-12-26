import { JS_ORG_ID } from "@/lib/data/ad-lead-autopilot";
import { untyped } from "@/lib/data/client-automations";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { MULCH_MODULE, gradeMulchQuiz, type QuizResult } from "@/lib/training/mulch-quiz";

export interface CrewMember {
  profileId: string;
  name: string;
  isLead: boolean;
}

/** Who is on a job's crew, by the name the crew knows them by. */
export async function loadJobCrew(jobId: string): Promise<CrewMember[]> {
  const { data, error } = await untyped(createAdminClient())
    .from("job_crew")
    .select("profile_id, is_lead, profiles(full_name, first_name)")
    .eq("job_id", jobId);
  if (error) {
    log.error("training.crew-failed", error);
    return [];
  }
  return ((data ?? []) as { profile_id: string; is_lead: boolean; profiles: unknown }[]).map((r) => {
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { full_name?: string | null; first_name?: string | null } | null;
    return { profileId: r.profile_id, name: p?.full_name || p?.first_name || "Technician", isLead: Boolean(r.is_lead) };
  });
}

/** Which of these crew members have passed the mulch quiz. */
export async function mulchPasses(profileIds: string[]): Promise<Set<string>> {
  if (profileIds.length === 0) return new Set();
  const { data, error } = await untyped(createAdminClient())
    .from("training_passes")
    .select("profile_id")
    .eq("organization_id", JS_ORG_ID)
    .eq("module", MULCH_MODULE)
    .eq("passed", true)
    .in("profile_id", profileIds);
  if (error) {
    log.error("training.passes-failed", error);
    return new Set();
  }
  return new Set(((data ?? []) as { profile_id: string }[]).map((r) => r.profile_id));
}

export type SaveQuizResult = ({ ok: true } & QuizResult) | { ok: false; error: string };

/**
 * Grade and keep one try at the mulch quiz from a job's crew page. A crew
 * member picked from the job's own crew is tied to their profile; anyone else
 * is kept by the name they typed, for the office to match up.
 */
export async function saveMulchTry(input: {
  jobId: string;
  profileId: string | null;
  personName: string;
  answers: Record<string, string>;
}): Promise<SaveQuizResult> {
  const crew = await loadJobCrew(input.jobId);
  const member = input.profileId ? crew.find((c) => c.profileId === input.profileId) : undefined;
  const name = member?.name ?? input.personName;
  if (!name) return { ok: false, error: "Pick your name, or type it." };

  const result = gradeMulchQuiz(input.answers);
  const { error } = await untyped(createAdminClient()).from("training_passes").insert({
    organization_id: JS_ORG_ID,
    module: MULCH_MODULE,
    profile_id: member?.profileId ?? null,
    person_name: name,
    job_id: input.jobId,
    score: result.score,
    total: result.total,
    passed: result.passed,
    answers: input.answers,
  });
  if (error) {
    log.error("training.insert-failed", error);
    return { ok: false, error: "It didn't save. Try again, or call the office." };
  }
  return { ok: true, ...result };
}
