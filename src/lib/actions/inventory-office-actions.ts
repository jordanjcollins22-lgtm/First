"use server";

import { revalidatePath } from "next/cache";

import { clearPickProblem, createJobPick, recordStock, setItemShelf } from "@/lib/data/inventory-office";
import { getCurrentProfile } from "@/lib/data/team";
import { log } from "@/lib/log";

type Result = { ok: true } | { ok: false; error: string };

async function orgOfAdmin(): Promise<string | null> {
  const profile = await getCurrentProfile();
  return profile?.roles.includes("admin") ? profile.organization_id : null;
}

async function run(fn: (org: string) => Promise<Result>): Promise<Result> {
  try {
    const org = await orgOfAdmin();
    if (!org) return { ok: false, error: "Only the owner can change the inventory." };
    const res = await fn(org);
    revalidatePath("/admin/inventory");
    return res;
  } catch (error) {
    log.error("inventory.office-action", error);
    return { ok: false, error: "Couldn't save that. Try again." };
  }
}

export async function saveShelf(itemId: string, shelf: string) {
  return run((org) => setItemShelf(org, String(itemId), String(shelf ?? "")));
}

export async function saveStock(input: { itemId: string; mode: string; qty: number; initials: string }) {
  const mode = input.mode === "receive" ? "receive" : "count";
  return run((org) => recordStock(org, { itemId: String(input.itemId), mode, qty: Number(input.qty), initials: String(input.initials ?? "") }));
}

export async function clearProblem(jobId: string, lineKey: string) {
  return run((org) => clearPickProblem(org, String(jobId), String(lineKey)));
}

export async function createPickList(input: {
  jobNumber: number;
  workDate: string;
  lines: { key: string; kind: string; label: string; qty: number; unit: string; toolGroup: string; itemId: string }[];
}): Promise<{ ok: true; jobId: string } | { ok: false; error: string }> {
  try {
    const profile = await getCurrentProfile();
    if (!profile?.roles.includes("admin")) return { ok: false, error: "Only the owner can change the inventory." };
    const res = await createJobPick(profile.organization_id, {
      jobNumber: Math.trunc(Number(input.jobNumber)),
      workDate: String(input.workDate ?? "") || null,
      lines: (input.lines ?? []).slice(0, 80).map((l) => ({
        key: String(l.key ?? "").slice(0, 8),
        kind: l.kind === "tool" ? "tool" : "material",
        label: String(l.label ?? ""),
        qty: Number(l.qty),
        unit: String(l.unit ?? "").slice(0, 20) || null,
        toolGroup: /^G\d$/.test(String(l.toolGroup)) ? String(l.toolGroup) : null,
        itemId: /^[0-9a-f-]{36}$/i.test(String(l.itemId)) ? String(l.itemId) : null,
      })),
    });
    revalidatePath("/admin/inventory");
    return res;
  } catch (error) {
    log.error("inventory.create-pick-threw", error);
    return { ok: false, error: "Couldn't create the pick list. Try again." };
  }
}
