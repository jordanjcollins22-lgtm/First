import { untyped } from "@/lib/data/client-automations";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { available, cleanInitials, type PickKind, type PickStatus } from "@/lib/inventory";

/**
 * The office side of the inventory: every item with on hand / reserved /
 * available / out on jobs, every job's pick list, and the open problems and
 * tools not back. Read and written with the service role after the page
 * checks the person is an admin, scoped to their business.
 */

export interface ItemLevel {
  id: string;
  kind: PickKind;
  name: string;
  sizeLabel: string | null;
  unit: string | null;
  toolGroup: string | null;
  shelf: string | null;
  reorderAt: number | null;
  onHand: number;
  counted: boolean;
  reserved: number;
  available: number | null;
  outOnJobs: number;
}

export interface PickSummary {
  jobId: string;
  jobNumber: number | null;
  clientName: string;
  status: PickStatus;
  workDate: string | null;
  lines: number;
  onPallet: number;
  returned: number;
}

export interface OpenIssue {
  jobId: string;
  jobNumber: number | null;
  lineKey: string;
  label: string;
  issue: string;
}

export interface InventoryOverview {
  items: ItemLevel[];
  picks: PickSummary[];
  problems: OpenIssue[];
  notBack: OpenIssue[];
}

function customerName(job: Record<string, unknown> | null): string {
  const p = (Array.isArray(job?.properties) ? (job?.properties as unknown[])[0] : job?.properties) as
    | { customers?: { name?: string } | { name?: string }[] | null }
    | null;
  const c = Array.isArray(p?.customers) ? p?.customers[0] : p?.customers;
  return c?.name || "Client";
}

export async function loadInventoryOverview(organizationId: string): Promise<InventoryOverview | null> {
  const sb = untyped(createAdminClient());
  const [items, levels, picks] = await Promise.all([
    sb.from("inventory_items").select("*").eq("organization_id", organizationId).eq("active", true).order("kind").order("tool_group").order("name"),
    sb.from("inventory_levels").select("*").eq("organization_id", organizationId),
    sb
      .from("job_picks")
      .select("job_id, status, work_date, jobs(job_number, properties(customers(name))), job_pick_lines(line_key, label, kind, pallet_at, returned_at, problem)")
      .eq("organization_id", organizationId)
      .order("work_date", { ascending: false, nullsFirst: true }),
  ]);
  if (items.error || levels.error || picks.error) {
    log.error("inventory.overview", items.error ?? levels.error ?? picks.error);
    return null;
  }
  const byItem = new Map((levels.data ?? []).map((l: Record<string, unknown>) => [l.item_id as string, l]));
  const out: InventoryOverview = { items: [], picks: [], problems: [], notBack: [] };

  for (const i of items.data ?? []) {
    const l = byItem.get(i.id) ?? {};
    const onHand = Number(l.on_hand ?? 0);
    const reserved = Number(l.reserved ?? 0);
    const counted = Boolean(l.counted);
    out.items.push({
      id: i.id,
      kind: i.kind,
      name: i.name,
      sizeLabel: i.size_label,
      unit: i.unit,
      toolGroup: i.tool_group,
      shelf: i.shelf,
      reorderAt: i.reorder_at == null ? null : Number(i.reorder_at),
      onHand,
      counted,
      reserved,
      available: available(onHand, reserved, counted),
      outOnJobs: Number(l.out_on_jobs ?? 0),
    });
  }

  for (const p of picks.data ?? []) {
    const job = (Array.isArray(p.jobs) ? p.jobs[0] : p.jobs) as Record<string, unknown> | null;
    const lines = (p.job_pick_lines ?? []) as Record<string, unknown>[];
    const jobNumber = (job?.job_number as number) ?? null;
    out.picks.push({
      jobId: p.job_id,
      jobNumber,
      clientName: customerName(job),
      status: p.status,
      workDate: p.work_date,
      lines: lines.length,
      onPallet: lines.filter((l) => l.pallet_at).length,
      returned: lines.filter((l) => l.returned_at).length,
    });
    for (const l of lines) {
      if (l.problem) out.problems.push({ jobId: p.job_id, jobNumber, lineKey: l.line_key as string, label: l.label as string, issue: l.problem as string });
      if (l.kind === "tool" && l.pallet_at && !l.returned_at && p.status !== "open")
        out.notBack.push({ jobId: p.job_id, jobNumber, lineKey: l.line_key as string, label: l.label as string, issue: "Out on the job, not back yet" });
    }
  }
  return out;
}

async function itemOf(organizationId: string, itemId: string) {
  const { data } = await untyped(createAdminClient()).from("inventory_items").select("id").eq("id", itemId).eq("organization_id", organizationId).maybeSingle();
  return data;
}

/** A shelf label like "A1-2". Blank clears it back to "not labeled". */
export async function setItemShelf(organizationId: string, itemId: string, shelf: string) {
  if (!(await itemOf(organizationId, itemId))) return { ok: false as const, error: "That item isn't yours." };
  const label = shelf.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12) || null;
  const { error } = await untyped(createAdminClient()).from("inventory_items").update({ shelf: label }).eq("id", itemId);
  return error ? { ok: false as const, error: "Couldn't save the shelf." } : { ok: true as const };
}

/**
 * A count (what is really on the shelf) or a delivery received. A count
 * writes the difference from what the ledger says, so the ledger stays the
 * only record and every correction shows who made it and when.
 */
export async function recordStock(
  organizationId: string,
  input: { itemId: string; mode: "count" | "receive"; qty: number; initials: string; note?: string },
) {
  if (!(await itemOf(organizationId, input.itemId))) return { ok: false as const, error: "That item isn't yours." };
  const initials = cleanInitials(input.initials);
  if (!initials) return { ok: false as const, error: "Add your initials." };
  if (!Number.isFinite(input.qty) || input.qty < 0) return { ok: false as const, error: "Enter a number." };
  const sb = untyped(createAdminClient());
  let qty = input.qty;
  if (input.mode === "count") {
    const { data } = await sb.from("inventory_levels").select("on_hand").eq("item_id", input.itemId).maybeSingle();
    qty = input.qty - Number(data?.on_hand ?? 0);
  } else if (qty === 0) return { ok: false as const, error: "Enter how many came in." };
  const { error } = await sb.from("inventory_movements").insert({
    organization_id: organizationId,
    item_id: input.itemId,
    kind: input.mode,
    qty,
    initials,
    note: input.mode === "count" ? `Counted ${input.qty}` : input.note?.slice(0, 200) || "Received",
  });
  return error ? { ok: false as const, error: "Couldn't save that." } : { ok: true as const };
}

/** Clear a problem flagged on the pick page, once the office has handled it. */
export async function clearPickProblem(organizationId: string, jobId: string, lineKey: string) {
  const sb = untyped(createAdminClient());
  const { data: pick } = await sb.from("job_picks").select("job_id").eq("job_id", jobId).eq("organization_id", organizationId).maybeSingle();
  if (!pick) return { ok: false as const, error: "That pick list isn't yours." };
  const { error } = await sb.from("job_pick_lines").update({ problem: null, problem_at: null }).eq("job_id", jobId).eq("line_key", lineKey);
  return error ? { ok: false as const, error: "Couldn't clear it." } : { ok: true as const };
}

export interface NewPickLine {
  key: string;
  kind: PickKind;
  label: string;
  qty: number;
  unit: string | null;
  toolGroup: string | null;
  itemId: string | null;
}

/** The job behind a job number, only if it belongs to this business. */
async function jobByNumber(organizationId: string, jobNumber: number): Promise<{ id: string } | null> {
  const { data } = await untyped(createAdminClient())
    .from("jobs")
    .select("id, properties!inner(customers!inner(organization_id))")
    .eq("job_number", jobNumber)
    .eq("properties.customers.organization_id", organizationId)
    .maybeSingle();
  return data ? { id: data.id as string } : null;
}

/**
 * "Create pick list": the job's order typed in once, in the Schedule's own
 * keys, so the printed Schedule and the QR page match. An item that isn't in
 * the catalog yet is added to it (shelf blank, not counted). A job that
 * already has a pick list is never overwritten.
 */
export async function createJobPick(
  organizationId: string,
  input: { jobNumber: number; workDate: string | null; lines: NewPickLine[] },
): Promise<{ ok: true; jobId: string } | { ok: false; error: string }> {
  const job = await jobByNumber(organizationId, input.jobNumber);
  if (!job) return { ok: false, error: `There's no job #${input.jobNumber}.` };
  const lines = input.lines.filter((l) => l.label.trim() && l.qty > 0);
  if (!lines.length) return { ok: false, error: "Add at least one item." };
  const keys = lines.map((l) => l.key.trim().toUpperCase());
  if (keys.some((k) => !k) || new Set(keys).size !== keys.length) return { ok: false, error: "Every line needs its own key (MU, T1 ...)." };

  const sb = untyped(createAdminClient());
  const { data: existing } = await sb.from("job_picks").select("job_id").eq("job_id", job.id).maybeSingle();
  if (existing) return { ok: false, error: `Job #${input.jobNumber} already has a pick list.` };

  // Catalog: reuse an item by id or by name, otherwise add it.
  const itemIds: (string | null)[] = [];
  for (const l of lines) {
    if (l.itemId) {
      itemIds.push(l.itemId);
      continue;
    }
    const name = l.label.trim().slice(0, 120);
    const { data: found } = await sb
      .from("inventory_items")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("kind", l.kind)
      .ilike("name", name)
      .limit(1)
      .maybeSingle();
    if (found) {
      itemIds.push(found.id);
      continue;
    }
    const { data: made } = await sb
      .from("inventory_items")
      .insert({ organization_id: organizationId, kind: l.kind, name, unit: l.unit, tool_group: l.toolGroup })
      .select("id")
      .single();
    itemIds.push(made?.id ?? null);
  }

  const { error: pickError } = await sb.from("job_picks").insert({
    job_id: job.id,
    organization_id: organizationId,
    pick_from: "Shop storage shelves",
    work_date: input.workDate && /^\d{4}-\d{2}-\d{2}$/.test(input.workDate) ? input.workDate : null,
  });
  if (pickError) {
    log.error("inventory.create-pick", pickError);
    return { ok: false, error: "Couldn't create the pick list." };
  }
  const { error } = await sb.from("job_pick_lines").insert(
    lines.map((l, i) => ({
      job_id: job.id,
      item_id: itemIds[i],
      line_key: keys[i],
      kind: l.kind,
      label: l.label.trim().slice(0, 160),
      qty: l.qty,
      unit: l.unit?.trim() || null,
      tool_group: l.kind === "tool" ? l.toolGroup || null : null,
      sort: l.kind === "tool" ? 100 + i : i,
    })),
  );
  if (error) {
    log.error("inventory.create-pick-lines", error);
    await sb.from("job_picks").delete().eq("job_id", job.id);
    return { ok: false, error: "Couldn't save the lines." };
  }
  return { ok: true, jobId: job.id };
}
