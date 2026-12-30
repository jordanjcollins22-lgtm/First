"use server";

import { revalidatePath } from "next/cache";

import { clearPickProblem, recordStock, setItemShelf } from "@/lib/data/inventory-office";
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
