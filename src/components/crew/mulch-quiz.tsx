"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

import { sendMulchQuiz } from "@/lib/actions/training-actions";
import { MULCH_QUIZ, MULCH_VIDEO_PATH, shuffledChoices } from "@/lib/training/mulch-quiz";

type Crew = { profileId: string; name: string; passed: boolean };
type Done = { passed: boolean; score: number; total: number; missed: { id: string; question: string; right: string }[] };

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20";

/**
 * Watch the mulch bed video, then answer every question. Every answer has to
 * be right to pass; a miss shows the right answer and the quiz starts over.
 */
export function MulchQuiz({ token, crew }: { token: string; crew: Crew[] }) {
  const [who, setWho] = useState(crew.length === 1 ? crew[0].profileId : "");
  const [typed, setTyped] = useState("");
  const [watched, setWatched] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const allAnswered = MULCH_QUIZ.every((q) => answers[q.id]);
  const named = who === "other" ? typed.trim().length > 1 : Boolean(who);

  async function submit() {
    setSending(true);
    setError(null);
    const r = await sendMulchQuiz({ token, profileId: who === "other" ? "" : who, personName: typed, answers });
    setSending(false);
    if (!r.ok) return setError(r.error);
    setDone(r);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (done?.passed) {
    return (
      <section className="flex flex-col items-center gap-2 rounded-xl border-2 border-teal-700 bg-teal-50 p-6 text-center text-teal-950">
        <CheckCircle2 className="size-10" />
        <h2 className="text-xl font-bold">You passed</h2>
        <p className="text-base">
          {done.score} of {done.total} right. You&apos;re cleared for mulch jobs.
        </p>
        <a href={`/crew/${token}`} className="mt-2 rounded-md bg-teal-700 px-4 py-2 font-semibold text-white">
          Back to the job
        </a>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {done && (
        <section className="flex flex-col gap-2 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
          <h2 className="text-base font-bold">
            {done.score} of {done.total} right. You need all of them. Read these, then try again.
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {done.missed.map((m) => (
              <li key={m.id}>
                <span className="font-semibold">{m.question}</span> {m.right}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">1. Watch the video</h2>
        <video src={MULCH_VIDEO_PATH} controls playsInline preload="metadata" onEnded={() => setWatched(true)} className="mx-auto w-full max-w-sm rounded-xl bg-black" />
        {!watched && (
          <button type="button" onClick={() => setWatched(true)} className="text-left text-sm text-muted-foreground underline">
            I already watched it
          </button>
        )}
      </section>

      {watched && (
        <>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">2. Who are you?</h2>
            <select value={who} onChange={(e) => setWho(e.target.value)} className={field}>
              <option value="">Pick your name</option>
              {crew.map((c) => (
                <option key={c.profileId} value={c.profileId}>
                  {c.name}
                  {c.passed ? " (passed)" : ""}
                </option>
              ))}
              <option value="other">I&apos;m not on the list</option>
            </select>
            {who === "other" && <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your full name" className={field} />}
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">3. The quiz</h2>
            {MULCH_QUIZ.map((q, i) => (
              <fieldset key={q.id} className="flex flex-col gap-2">
                <legend className="mb-1 text-base font-semibold">
                  {i + 1}. {q.question}
                </legend>
                {shuffledChoices(q).map((c) => (
                  <label key={c} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${answers[q.id] === c ? "border-teal-700 bg-teal-50" : "border-neutral-300"}`}>
                    <input type="radio" name={q.id} checked={answers[q.id] === c} onChange={() => setAnswers((a) => ({ ...a, [q.id]: c }))} className="mt-1" />
                    <span>{c}</span>
                  </label>
                ))}
              </fieldset>
            ))}
            {error && <p className="text-sm font-medium text-red-700">{error}</p>}
            <button
              type="button"
              disabled={!allAnswered || !named || sending}
              onClick={submit}
              className="flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-base font-semibold text-white disabled:opacity-40"
            >
              {sending && <Loader2 className="size-4 animate-spin" />}
              {!named ? "Pick your name first" : allAnswered ? "Check my answers" : "Answer every question"}
            </button>
          </section>
        </>
      )}
    </div>
  );
}
