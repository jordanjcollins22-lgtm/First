import { untyped } from "@/lib/data/client-automations";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  cleanInitials,
  ledgerChange,
  pickOrder,
  pickStatusOf,
  stepsFor,
  type PickKind,
  type PickStatus,
  type PickStep,
} from "@/lib/inventory";

/**
 * The pick page's reads and writes. The page has no login (the job's random
 * id is the key, like /crew), so everything goes through the service role
 * after checking the job has a pick list. Nothing about money and nothing
 * about the client beyond their name and the job.
 */

export interface PickLine {
  id: string;
  lineKey: string;
  kind: PickKind;
  label: string;
  qty: number;
  unit: string | null;
  toolGroup: string | null;
  shelf: string | null;
  sort: number;
  ordered: Stamp | null;
  onShelf: Stamp | null;
  pallet: Stamp | null;
  returned: Stamp | null;
  returnedQty: number | null;
  problem: string | null;
}

export interface Stamp {
  by: string;
  at: string;
}

export interface JobPick {
  jobId: string;
  jobNumber: number | null;
  jobName: string;
  clientName: string;
  status: PickStatus;
  pickFrom: string | null;
  workDate: string | null;
  picked: Stamp | null;
  returned: Stamp | null;
  materials: PickLine[];
  tools: PickLine[];
}

export type InventoryResult = { ok: true } | { ok: false; error: string };

/** The tool groups as the Schedule names them. */
export const TOOL_GROUPS: Record<string, string> = {
  G0: "Wear the whole job (every job)",
  G1: "Hand cutting",
  G2: "Power trimming and blowing",
  G3: "Bed work",
  G4: "Cleanup and hauling",
};

const stamp = (by: unknown, at: unknown): Stamp | null =>
  typeof by === "string" && typeof at === "string" ? { by, at } : null;

/** Null when the job has no pick list (or the tables aren't there yet). */
export async function loadJobPick(jobId: string): Promise<JobPick | null> {
  const sb = untyped(createAdminClient());
  const { data: pick, error } = await sb.from("job_picks").select("*").eq("job_id", jobId).maybeSingle();
  if (error) {
    log.error("inventory.load-pick", error);
    return null;
  }
  if (!pick) return null;

  const [{ data: lines }, { data: job }] = await Promise.all([
    sb
      .from("job_pick_lines")
      .select("*, inventory_items(shelf)")
      .eq("job_id", jobId)
      .order("sort"),
    sb.from("jobs").select("id, name, job_number, properties(customers(name))").eq("id", jobId).maybeSingle(),
  ]);

  const property = (Array.isArray(job?.properties) ? job?.properties[0] : job?.properties) as
    | { customers?: { name?: string } | { name?: string }[] | null }
    | null;
  const customer = Array.isArray(property?.customers) ? property?.customers[0] : property?.customers;

  const all: PickLine[] = (lines ?? []).map((l: Record<string, unknown>) => {
    const item = (Array.isArray(l.inventory_items) ? l.inventory_items[0] : l.inventory_items) as { shelf?: string | null } | null;
    return {
      id: l.id as string,
      lineKey: l.line_key as string,
      kind: l.kind as PickKind,
      label: l.label as string,
      qty: Number(l.qty),
      unit: (l.unit as string) ?? null,
      toolGroup: (l.tool_group as string) ?? null,
      shelf: item?.shelf?.trim() || null,
      sort: Number(l.sort ?? 0),
      ordered: stamp(l.ordered_by, l.ordered_at),
      onShelf: stamp(l.on_shelf_by, l.on_shelf_at),
      pallet: stamp(l.pallet_by, l.pallet_at),
      returned: stamp(l.returned_by, l.returned_at),
      returnedQty: l.returned_qty == null ? null : Number(l.returned_qty),
      problem: (l.problem as string) ?? null,
    };
  });

  return {
    jobId,
    jobNumber: (job?.job_number as number) ?? null,
    jobName: (job?.name as string) || "Job",
    clientName: customer?.name || "Client",
    status: pick.status as PickStatus,
    pickFrom: pick.pick_from ?? null,
    workDate: pick.work_date ?? null,
    picked: stamp(pick.picked_by, pick.picked_at),
    returned: stamp(pick.returned_by, pick.returned_at),
    materials: pickOrder(all.filter((l) => l.kind === "material")),
    tools: all.filter((l) => l.kind === "tool"),
  };
}

const COLUMN: Record<PickStep, string> = {
  ordered: "ordered",
  on_shelf: "on_shelf",
  pallet: "pallet",
  returned: "returned",
};

/**
 * Initial one box on one line, or clear it (initials null). Writes the
 * matching ledger row, then moves the whole pick list to picked / returned
 * when its last line is done.
 */
export async function stampPickLine(input: {
  jobId: string;
  lineId: string;
  step: PickStep;
  initials: string | null;
  returnedQty?: number | null;
}): Promise<InventoryResult> {
  const sb = untyped(createAdminClient());
  const { data: pick } = await sb.from("job_picks").select("job_id, organization_id").eq("job_id", input.jobId).maybeSingle();
  if (!pick) return { ok: false, error: "This pick list isn't valid." };
  const { data: line } = await sb.from("job_pick_lines").select("*").eq("id", input.lineId).eq("job_id", input.jobId).maybeSingle();
  if (!line) return { ok: false, error: "That item isn't on this pick list." };
  if (!stepsFor(line.kind).includes(input.step)) return { ok: false, error: "That box isn't on this item." };

  const col = COLUMN[input.step];
  const clearing = input.initials == null;
  const initials = clearing ? null : cleanInitials(input.initials);
  if (!clearing && !initials) return { ok: false, error: "Type your initials first." };
  if (!clearing && line[`${col}_at`]) return { ok: true }; // already initialed
  if (clearing && !line[`${col}_at`]) return { ok: true };

  const qty = Number(line.qty);
  let returnedQty: number | null = null;
  if (input.step === "returned" && !clearing) {
    // A tool comes back whole. A material's leftover bags are counted.
    returnedQty = line.kind === "tool" ? qty : Math.max(0, Math.min(qty, Number(input.returnedQty ?? 0) || 0));
  }
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    [`${col}_by`]: initials,
    [`${col}_at`]: clearing ? null : now,
  };
  if (input.step === "returned") patch.returned_qty = clearing ? null : returnedQty;

  const { error } = await sb.from("job_pick_lines").update(patch).eq("id", line.id);
  if (error) {
    log.error("inventory.stamp", error);
    return { ok: false, error: "Couldn't save that. Try again." };
  }

  // The ledger: never edited, a cleared box writes the opposite row.
  const change = ledgerChange(input.step, qty, clearing ? Number(line.returned_qty ?? 0) : returnedQty);
  if (change && line.item_id) {
    await sb.from("inventory_movements").insert({
      organization_id: pick.organization_id,
      item_id: line.item_id,
      job_id: input.jobId,
      kind: clearing ? "adjust" : change.kind,
      qty: clearing ? -change.qty : change.qty,
      initials: initials ?? cleanInitials(line[`${col}_by`]),
      note: clearing ? `Cleared ${input.step} on ${line.line_key}` : `${line.line_key} ${input.step}`,
    });
  }

  await refreshPickStatus(input.jobId, initials);
  return { ok: true };
}

async function refreshPickStatus(jobId: string, initials: string | null) {
  const sb = untyped(createAdminClient());
  const [{ data: lines }, { data: pick }] = await Promise.all([
    sb.from("job_pick_lines").select("kind, pallet_at, returned_at").eq("job_id", jobId),
    sb.from("job_picks").select("status, picked_at, returned_at").eq("job_id", jobId).maybeSingle(),
  ]);
  if (!pick) return;
  const status = pickStatusOf(lines ?? []);
  if (status === pick.status) return;
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === "open") Object.assign(patch, { picked_at: null, picked_by: null, returned_at: null, returned_by: null });
  if (status === "picked") Object.assign(patch, { picked_at: pick.picked_at ?? now, picked_by: initials, returned_at: null, returned_by: null });
  if (status === "returned") Object.assign(patch, { returned_at: now, returned_by: initials });
  await sb.from("job_picks").update(patch).eq("job_id", jobId);
}

/** The problem button: missing, damaged or wrong count. The office clears it. */
export async function reportPickProblem(input: { jobId: string; lineId: string; problem: string }): Promise<InventoryResult> {
  const sb = untyped(createAdminClient());
  const note = input.problem.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!note) return { ok: false, error: "Say what's wrong." };
  const { data, error } = await sb
    .from("job_pick_lines")
    .update({ problem: note, problem_at: new Date().toISOString() })
    .eq("id", input.lineId)
    .eq("job_id", input.jobId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Couldn't save that. Try again." };
  return { ok: true };
}
