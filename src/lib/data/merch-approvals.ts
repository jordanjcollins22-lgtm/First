import { isSupabaseAdminConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The owner's Yes / No on each merch design idea.
 *
 * A handful of rows that only the merch page reads, so they live as one small
 * JSON file in storage instead of a table (no migration to paste).
 */
export interface DesignDecision {
  decision: "yes" | "no";
  why?: string;
  at: string;
}
export type DesignDecisions = Record<string, DesignDecision>;

const BUCKET = "flyer-ads";
const PATH = "merch-approvals/decisions.json";

export async function readDesignDecisions(): Promise<DesignDecisions> {
  if (!isSupabaseAdminConfigured) return {};
  const { data } = await createAdminClient()
    .storage.from(BUCKET)
    .download(PATH);
  if (!data) return {};
  try {
    return JSON.parse(await data.text()) as DesignDecisions;
  } catch {
    return {};
  }
}

export async function writeDesignDecisions(
  all: DesignDecisions,
): Promise<boolean> {
  if (!isSupabaseAdminConfigured) return false;
  const body = new Blob([JSON.stringify(all, null, 2)], {
    type: "application/json",
  });
  const { error } = await createAdminClient()
    .storage.from(BUCKET)
    .upload(PATH, body, { upsert: true, contentType: "application/json" });
  return !error;
}
