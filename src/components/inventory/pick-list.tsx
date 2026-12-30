"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";

import { flagPickProblem, initialPickLine } from "@/lib/actions/inventory-actions";
import type { JobPick, PickLine, Stamp } from "@/lib/data/inventory";
import { STEP_LABEL, cleanInitials, etStamp, stepsFor, type PickStep } from "@/lib/inventory";

const INITIALS_KEY = "pick-initials";

const STAMP_OF: Record<PickStep, (l: PickLine) => Stamp | null> = {
  ordered: (l) => l.ordered,
  on_shelf: (l) => l.onShelf,
  pallet: (l) => l.pallet,
  returned: (l) => l.returned,
};

/**
 * The job's order as the printed Schedule lists it, with the same boxes.
 * Type your initials once; tapping a box puts them in it (tap again to take
 * them back out if it was a mistake). The problem button tells the office
 * an item is missing, damaged or short.
 */
export function PickList({ pick, groups }: { pick: JobPick; groups: Record<string, string> }) {
  const router = useRouter();
  const [initials, setInitials] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    // Runs once on mount: the initials typed last time on this phone.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInitials(localStorage.getItem(INITIALS_KEY) ?? "");
  }, []);

  const mine = cleanInitials(initials);

  async function tap(line: PickLine, step: PickStep) {
    setError(null);
    const current = STAMP_OF[step](line);
    if (current) {
      if (!confirm(`Take ${current.by}'s initials out of ${line.lineKey} ${STEP_LABEL[step]}?`)) return;
    } else if (!mine) {
      setError("Type your initials at the top first.");
      return;
    }
    let returnedQty: number | null = null;
    if (!current && step === "returned" && line.kind === "material") {
      const left = prompt(`${line.lineKey}: how many ${line.unit ?? "units"} came back unused? (0 if none)`, "0");
      if (left == null) return;
      returnedQty = Math.max(0, Number(left) || 0);
    }
    setBusy(`${line.id}:${step}`);
    const res = await initialPickLine({ jobId: pick.jobId, lineId: line.id, step, initials: current ? null : mine, returnedQty });
    setBusy(null);
    if (!res.ok) setError(res.error);
    startTransition(() => router.refresh());
  }

  async function problem(line: PickLine) {
    const what = prompt(`What's wrong with ${line.lineKey} ${line.label}? (missing, damaged, short ...)`);
    if (!what) return;
    const res = await flagPickProblem({ jobId: pick.jobId, lineId: line.id, problem: what });
    if (!res.ok) setError(res.error);
    startTransition(() => router.refresh());
  }

  const toolGroups = [...new Set(pick.tools.map((t) => t.toolGroup ?? ""))];

  return (
    <div className="flex flex-col gap-5">
      <label className="flex items-center gap-3 rounded-xl border border-neutral-300 bg-white p-3">
        <span className="text-sm font-semibold">Your initials</span>
        <input
          value={initials}
          onChange={(e) => {
            setInitials(e.target.value);
            localStorage.setItem(INITIALS_KEY, e.target.value);
          }}
          maxLength={4}
          autoCapitalize="characters"
          placeholder="JC"
          className="w-24 rounded-lg border border-neutral-300 px-3 py-2 text-lg font-bold uppercase tracking-widest outline-none focus:border-teal-700"
        />
        <span className="text-xs text-muted-foreground">Tap a box to put them in it.</span>
      </label>

      {error ? <p className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p> : null}

      {pick.materials.length > 0 && (
        <Section title="Materials" steps={stepsFor("material")}>
          {pick.materials.map((l) => (
            <Row key={l.id} line={l} busy={busy} onTap={tap} onProblem={problem} />
          ))}
        </Section>
      )}

      {pick.tools.length > 0 && (
        <Section title="Tools" steps={stepsFor("tool")}>
          {toolGroups.map((g) => (
            <div key={g || "none"} className="flex flex-col">
              {g ? (
                <p className="bg-teal-700 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white">
                  {g} · {groups[g] ?? ""}
                </p>
              ) : null}
              {pick.tools
                .filter((t) => (t.toolGroup ?? "") === g)
                .map((l) => (
                  <Row key={l.id} line={l} busy={busy} onTap={tap} onProblem={problem} />
                ))}
            </div>
          ))}
        </Section>
      )}

      <p className="text-xs text-muted-foreground">
        End of day: every item goes back on its shelf and gets its Returned box initialed. Materials ask how many came back unused.
        Anything missing or damaged: tap the warning button on its line and the office sees it.
      </p>
    </div>
  );
}

function Section({ title, steps, children }: { title: string; steps: PickStep[]; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-neutral-300 bg-white">
      <div className="flex items-center justify-between bg-neutral-100 px-3 py-2">
        <h2 className="text-sm font-bold uppercase tracking-wider">{title}</h2>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{steps.map((s) => STEP_LABEL[s]).join(" · ")}</p>
      </div>
      <div className="flex flex-col divide-y divide-neutral-200">{children}</div>
    </section>
  );
}

function Row({
  line,
  busy,
  onTap,
  onProblem,
}: {
  line: PickLine;
  busy: string | null;
  onTap: (l: PickLine, s: PickStep) => void;
  onProblem: (l: PickLine) => void;
}) {
  const qty = `${line.qty}${line.unit ? ` ${line.unit}` : ""}`;
  return (
    <div className="flex flex-col gap-2 px-3 py-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 rounded bg-teal-700 px-1.5 py-0.5 text-xs font-bold text-white">{line.lineKey}</span>
        <div className="flex-1">
          <p className="text-base font-semibold leading-snug">{line.label}</p>
          <p className="text-sm text-muted-foreground">
            Qty {qty} · {line.shelf ? `Shelf ${line.shelf}` : "Shelf not labeled yet"}
            {line.returnedQty != null && line.kind === "material" ? ` · ${line.returnedQty} came back` : ""}
          </p>
          {line.problem ? (
            <p className="mt-1 flex items-center gap-1 text-sm font-medium text-red-700">
              <AlertTriangle className="size-4" /> {line.problem}
            </p>
          ) : null}
        </div>
        <button type="button" onClick={() => onProblem(line)} aria-label="Report a problem" className="rounded-lg p-2 text-amber-700 hover:bg-amber-50">
          <AlertTriangle className="size-5" />
        </button>
      </div>
      <div className={`grid gap-2 ${line.kind === "material" ? "grid-cols-4" : "grid-cols-2"}`}>
        {stepsFor(line.kind).map((step) => {
          const s = STAMP_OF[step](line);
          const working = busy === `${line.id}:${step}`;
          return (
            <button
              key={step}
              type="button"
              onClick={() => onTap(line, step)}
              disabled={working}
              title={s ? `${s.by}, ${etStamp(s.at)}` : undefined}
              className={`flex min-h-14 flex-col items-center justify-center rounded-lg border-2 px-1 py-1 text-center ${
                s ? "border-teal-700 bg-teal-50 text-teal-900" : "border-dashed border-neutral-300 text-neutral-500"
              }`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider">{STEP_LABEL[step]}</span>
              {working ? <Loader2 className="size-5 animate-spin" /> : <span className={s ? "text-lg font-bold leading-tight" : "text-xs font-medium"}>{s ? s.by : "Tap"}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
