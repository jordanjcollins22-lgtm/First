import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MulchQuiz } from "@/components/crew/mulch-quiz";
import { jobIdFromCrewToken } from "@/lib/crew-link";
import { loadCrewJob } from "@/lib/data/crew-job";
import { loadJobCrew, mulchPasses } from "@/lib/data/training";
import { isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mulch bed training · JS Landscaping",
  robots: { index: false, follow: false },
};

/** The mulch bed video and quiz a technician passes before their first mulch job. Opened from the job's crew page. */
export default async function MulchTrainingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const jobId = isSupabaseConfigured ? jobIdFromCrewToken(token) : null;
  const job = jobId ? await loadCrewJob(jobId) : null;
  if (!job) notFound();

  const crew = await loadJobCrew(job.jobId);
  const passed = await mulchPasses(crew.map((c) => c.profileId));

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pb-16 pt-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">JS Landscaping · Training</p>
        <h1 className="text-2xl font-bold leading-tight">Mulch beds</h1>
        <p className="text-base">Watch the video, then pass the quiz before your first mulch job. You need every answer right.</p>
      </header>
      <MulchQuiz token={job.jobId} crew={crew.map((c) => ({ ...c, passed: passed.has(c.profileId) }))} />
    </main>
  );
}
