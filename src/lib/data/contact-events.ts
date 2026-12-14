import type { SupabaseClient } from "@supabase/supabase-js";

import {
  triggerItem,
  type TriggerSource,
} from "@/lib/contact-triggers/catalog";
import { log } from "@/lib/log";

export interface ContactEventInput {
  organizationId: string;
  item: string | number;
  source: TriggerSource;
  externalId?: string | null;
  personName?: string | null;
  phone?: string | null;
  email?: string | null;
  body?: string | null;
  link?: string | null;
  raw?: unknown;
  createdBy?: string | null;
}

export type RecordOutcome = "saved" | "duplicate" | "unknown_item" | "failed";

/**
 * A trigger fired: save it with its item number. Keyed on the platform's own
 * id when there is one, so the same email or webhook twice counts once.
 */
export async function recordContactEvent(
  db: SupabaseClient<never> | SupabaseClient,
  input: ContactEventInput,
): Promise<RecordOutcome> {
  const item = triggerItem(input.item);
  if (!item) return "unknown_item";
  const clip = (s: string | null | undefined, n: number) =>
    s ? s.trim().slice(0, n) || null : null;
  const { error } = await (db as SupabaseClient).from("contact_events").insert({
    organization_id: input.organizationId,
    item: item.n,
    item_key: item.key,
    platform: item.platform,
    source: input.source,
    external_id: clip(input.externalId, 200),
    person_name: clip(input.personName, 200),
    phone: clip(input.phone, 40),
    email: clip(input.email, 200),
    body: clip(input.body, 4000),
    link: clip(input.link, 1000),
    raw: input.raw ?? null,
    created_by: input.createdBy ?? null,
  });
  if (!error) {
    log.info("contact_event.saved", {
      item: item.n,
      key: item.key,
      source: input.source,
    });
    return "saved";
  }
  if (error.code === "23505") return "duplicate";
  log.warn("contact_event.failed", { item: item.n, error: error.message });
  return "failed";
}

export interface ContactEventRow {
  id: string;
  item: number;
  item_key: string;
  platform: string;
  source: string;
  person_name: string | null;
  phone: string | null;
  email: string | null;
  body: string | null;
  link: string | null;
  created_at: string;
  handled_at: string | null;
}

export async function listContactEvents(
  db: SupabaseClient,
  organizationId: string,
  limit = 100,
): Promise<ContactEventRow[]> {
  const { data, error } = await db
    .from("contact_events")
    .select(
      "id, item, item_key, platform, source, person_name, phone, email, body, link, created_at, handled_at",
    )
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    log.warn("contact_events.list_failed", { error: error.message });
    return [];
  }
  return (data ?? []) as ContactEventRow[];
}
