"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";

import { createPickList } from "@/lib/actions/inventory-office-actions";

type Line = { id: number; key: string; kind: "material" | "tool"; label: string; qty: string; unit: string; toolGroup: string };

const cell = "w-full rounded border px-2 py-1 text-sm";

/**
 * "Create pick list" on the Inventory page: type a job's order once, in the
 * printed Schedule's keys (MU, T1 ...), so the paper and the QR page match.
 * Item names suggest from the catalog; a new name is added to it.
 */
export function CreatePickList({ catalog, groups }: { catalog: { name: string; kind: "material" | "tool" }[]; groups: Record<string, string> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [jobNumber, setJobNumber] = useState("");
  const [workDate, setWorkDate] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function add(kind: Line["kind"]) {
    setLines((ls) => {
      const n = ls.filter((l) => l.kind === kind).length + 1;
      return [...ls, { id: Date.now(), key: kind === "tool" ? `T${n}` : `M${n}`, kind, label: "", qty: "1", unit: kind === "material" ? "bag" : "", toolGroup: kind === "tool" ? "G1" : "" }];
    });
  }
  const set = (id: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  function save() {
    setError(null);
    start(async () => {
      const res = await createPickList({
        jobNumber: Number(jobNumber),
        workDate,
        lines: lines.map((l) => ({ key: l.key, kind: l.kind, label: l.label, qty: Number(l.qty), unit: l.unit, toolGroup: l.toolGroup, itemId: "" })),
      });
      if (!res.ok) return setError(res.error);
      setDone(`/inventory/pick/${res.jobId}`);
      setLines([]);
      setJobNumber("");
      router.refresh();
    });
  }

  if (!open)
    return (
      <div className="flex flex-col gap-1">
        <button type="button" onClick={() => setOpen(true)} className="w-fit rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white">
          Create pick list
        </button>
        {done ? (
          <p className="text-sm">
            Saved. Its QR link:{" "}
            <a href={done} className="font-medium text-teal-700 underline">
              app.jslandscapingmd.com{done}
            </a>
          </p>
        ) : null}
      </div>
    );

  return (
    <section className="flex flex-col gap-3 rounded-xl border-2 border-teal-700 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Create pick list</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 hover:bg-muted">
          <X className="size-5" />
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Use the same keys as the job&apos;s printed Schedule so the paper and the QR page match.</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col text-xs font-semibold">
          Job #
          <input value={jobNumber} onChange={(e) => setJobNumber(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${cell} w-24`} />
        </label>
        <label className="flex flex-col text-xs font-semibold">
          Work day
          <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} className={cell} />
        </label>
      </div>

      <datalist id="inventory-catalog">
        {catalog.map((c) => (
          <option key={`${c.kind}-${c.name}`} value={c.name} />
        ))}
      </datalist>

      {lines.length > 0 && (
        <div className="flex flex-col gap-2">
          {lines.map((l) => (
            <div key={l.id} className="grid grid-cols-[4rem_1fr_4rem_5rem_7rem_2rem] items-center gap-2">
              <input value={l.key} onChange={(e) => set(l.id, { key: e.target.value.toUpperCase() })} className={cell} aria-label="Key" />
              <input
                value={l.label}
                onChange={(e) => set(l.id, { label: e.target.value })}
                list="inventory-catalog"
                placeholder={l.kind === "tool" ? "Tool" : "Material, size (e.g. Red mulch, 2 cu ft / bag)"}
                className={cell}
                aria-label="Item"
              />
              <input value={l.qty} onChange={(e) => set(l.id, { qty: e.target.value })} inputMode="decimal" className={cell} aria-label="Qty" />
              {l.kind === "material" ? (
                <input value={l.unit} onChange={(e) => set(l.id, { unit: e.target.value })} className={cell} aria-label="Unit" placeholder="Unit" />
              ) : (
                <span className="text-xs text-muted-foreground">Tool</span>
              )}
              {l.kind === "tool" ? (
                <select value={l.toolGroup} onChange={(e) => set(l.id, { toolGroup: e.target.value })} className={cell} aria-label="Group">
                  {Object.entries(groups).map(([k, v]) => (
                    <option key={k} value={k}>
                      {k} {v}
                    </option>
                  ))}
                </select>
              ) : (
                <span />
              )}
              <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} aria-label="Remove" className="rounded p-1 hover:bg-muted">
                <X className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => add("material")} className="flex items-center gap-1 rounded border px-3 py-1.5 text-sm font-medium">
          <Plus className="size-4" /> Material
        </button>
        <button type="button" onClick={() => add("tool")} className="flex items-center gap-1 rounded border px-3 py-1.5 text-sm font-medium">
          <Plus className="size-4" /> Tool
        </button>
      </div>

      {error ? <p className="text-sm font-medium text-red-700">{error}</p> : null}
      <button
        type="button"
        disabled={pending || !jobNumber || lines.length === 0}
        onClick={save}
        className="w-fit rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {pending ? "Saving..." : "Save pick list"}
      </button>
    </section>
  );
}
