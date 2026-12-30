"use client";

import { useState } from "react";
import { Check, Landmark } from "lucide-react";

import { confirmDeposit, dismissDeposit } from "@/lib/actions/deposit-actions";

export interface DepositToConfirm {
  id: string;
  postedOn: string;
  amountCents: number;
  bankName: string;
  suggestions: { jobId: string; customerId: string; label: string; owedCents: number; reason: string }[];
}

export interface JobChoice {
  jobId: string;
  customerId: string;
  label: string;
  owedCents: number;
}

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Checks and Zelle the bank got that couldn't be tied to one job for sure.
 * One tap records it on the job, dated the day it reached the bank.
 */
export function DepositsToConfirm({ deposits, jobs }: { deposits: DepositToConfirm[]; jobs: JobChoice[] }) {
  const [done, setDone] = useState<Record<string, string>>({});
  if (deposits.length === 0) return null;
  const left = deposits.filter((d) => !done[d.id]).length;

  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50/80 p-3 text-sm dark:bg-amber-950/30">
      <h2 className="mb-1 flex items-center gap-1.5 font-semibold">
        <Landmark className="h-4 w-4" /> Bank deposits to confirm ({left})
      </h2>
      <p className="mb-3 text-muted-foreground">
        These reached the bank but could be more than one job, or none. Tap the job it paid for.
      </p>
      <ul className="flex flex-col gap-3">
        {deposits.map((d) => (
          <DepositRow key={d.id} deposit={d} jobs={jobs} done={done[d.id]} onDone={(msg) => setDone((s) => ({ ...s, [d.id]: msg }))} />
        ))}
      </ul>
    </section>
  );
}

function DepositRow({
  deposit,
  jobs,
  done,
  onDone,
}: {
  deposit: DepositToConfirm;
  jobs: JobChoice[];
  done?: string;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState("");

  async function record(jobId: string, customerId: string, label: string) {
    setBusy(true);
    setError(null);
    const r = await confirmDeposit({ matchId: deposit.id, jobId, customerId });
    setBusy(false);
    if (r.ok) onDone(`Recorded on ${label}`);
    else setError(r.message);
  }

  async function dismiss() {
    setBusy(true);
    setError(null);
    const r = await dismissDeposit(deposit.id);
    setBusy(false);
    if (r.ok) onDone("Not a client payment");
    else setError(r.message);
  }

  return (
    <li className="rounded-md border border-border bg-card/80 p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{money(deposit.amountCents)}</span>
        <span className="text-muted-foreground">
          {day(deposit.postedOn)} · {deposit.bankName}
        </span>
      </div>
      {done ? (
        <p className="mt-2 flex items-center gap-1 text-emerald-700">
          <Check className="h-4 w-4" /> {done}
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-1.5">
          {deposit.suggestions.map((s) => (
            <button
              key={s.jobId}
              type="button"
              disabled={busy}
              onClick={() => record(s.jobId, s.customerId, s.label)}
              className="rounded-md border border-border bg-background px-2.5 py-2 text-left disabled:opacity-50"
            >
              <span className="font-medium">{s.label}</span>
              <span className="block text-xs text-muted-foreground">
                Owes {money(s.owedCents)} · {s.reason}
              </span>
            </button>
          ))}
          <div className="flex gap-1.5">
            <select
              value={other}
              onChange={(e) => setOther(e.target.value)}
              disabled={busy}
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-2"
            >
              <option value="">{deposit.suggestions.length ? "Another job…" : "Pick the job…"}</option>
              {jobs.map((j) => (
                <option key={j.jobId} value={j.jobId}>
                  {j.label} (owes {money(j.owedCents)})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !other}
              onClick={() => {
                const j = jobs.find((x) => x.jobId === other);
                if (j) record(j.jobId, j.customerId, j.label);
              }}
              className="rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50"
            >
              Record
            </button>
          </div>
          <button type="button" disabled={busy} onClick={dismiss} className="self-start text-xs text-muted-foreground underline">
            Not a client payment
          </button>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </li>
  );
}
