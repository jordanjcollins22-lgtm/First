import type { SupabaseClient } from "@supabase/supabase-js";

import {
  communicatorBrief,
  communicatorSystemPrompt,
  readDecision,
  type CommunicatorDecision,
  type CommunicatorInput,
} from "@/lib/communicator/brain";
import { sopFor, sopForChannel } from "@/lib/communicator/sops";
import { triggerItem } from "@/lib/contact-triggers/catalog";
import { clientFacts, readMessages } from "@/lib/data/auto-reply";
import { JS_ORG_ID } from "@/lib/ghl/capture";
import { getConversationMessages } from "@/lib/ghl/client";
import { askGeminiJson, isGeminiConfigured } from "@/lib/gemini-text";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Feeds the one communicator AI (lib/communicator/brain.ts) and saves what
 * it decides in communicator_decisions.
 *
 * Every minute, from the GHL inbox sweep:
 * - every contact trigger (contact_events: platform alert emails, HighLevel
 *   workflows, Google lead forms, quick-adds), and
 * - every message HighLevel captured into ghl_inbound_messages (texts, calls,
 *   Facebook/Instagram/Google messages, chat, email), one decision per person
 *   per burst of messages.
 *
 * COMMUNICATOR_MODE:
 *   shadow (default) - decide and save only. Nothing is sent and the
 *     existing auto-replies keep running. This is how it runs until Jordan
 *     switches the system on.
 *   off - do nothing.
 * Sending (and turning the old automations off) is the switch-on step.
 */

type Db = SupabaseClient;

export type CommunicatorMode = "shadow" | "off";
export function communicatorMode(): CommunicatorMode {
  return (process.env.COMMUNICATOR_MODE ?? "").trim().toLowerCase() === "off"
    ? "off"
    : "shadow";
}

const LOOK_BACK_HOURS = 24;
const QUIET_SECONDS = 40;
/** A trigger for the same person within this long of a captured message is the same conversation. */
const SAME_MOMENT_MS = 5 * 60_000;

interface EventRow {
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
  raw: Record<string, unknown> | null;
  created_at: string;
}

interface InboxRow {
  id: string;
  contact_id: string | null;
  conversation_id: string | null;
  customer_id: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  channel: string;
  body: string;
  received_at: string;
}

export interface CommunicatorRun {
  decided: number;
  duplicates: number;
  failed: number;
}

const digits = (s: string | null | undefined) =>
  (s ?? "").replace(/\D/g, "").slice(-10);

const RETRIED = "[retried]";

async function alreadyDecided(
  db: Db,
  table: string,
  ids: string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data } = await db
    .from("communicator_decisions")
    .select("source_id, status, note")
    .eq("source_table", table)
    .in("source_id", ids);
  // A failed decision (usually an AI timeout) gets one more try on the next run.
  const rows = (data ?? []) as {
    source_id: string;
    status: string;
    note: string | null;
  }[];
  return new Set(
    rows
      .filter(
        (r) => r.status !== "failed" || (r.note ?? "").startsWith(RETRIED),
      )
      .map((r) => r.source_id),
  );
}

async function findCustomer(
  db: Db,
  ref: {
    contactId?: string | null;
    phone?: string | null;
    email?: string | null;
  },
) {
  const q = () =>
    db
      .from("customers")
      .select("id, name, ghl_contact_id")
      .eq("organization_id", JS_ORG_ID)
      .limit(1);
  if (ref.contactId) {
    const { data } = await q().eq("ghl_contact_id", ref.contactId);
    if (data?.length)
      return data[0] as {
        id: string;
        name: string | null;
        ghl_contact_id: string | null;
      };
  }
  const phone = digits(ref.phone);
  if (phone.length === 10) {
    const { data } = await db
      .from("customers")
      .select("id, name, ghl_contact_id, phone")
      .eq("organization_id", JS_ORG_ID)
      .ilike("phone", `%${phone.slice(-4)}%`)
      .limit(25);
    const hit = (
      (data ?? []) as {
        id: string;
        name: string | null;
        ghl_contact_id: string | null;
        phone: string | null;
      }[]
    ).find((c) => digits(c.phone) === phone);
    if (hit) return hit;
  }
  if (ref.email) {
    const { data } = await q().ilike("email", ref.email.trim());
    if (data?.length)
      return data[0] as {
        id: string;
        name: string | null;
        ghl_contact_id: string | null;
      };
  }
  return null;
}

async function historyFor(
  db: Db,
  contactId: string | null,
  conversationId: string | null,
): Promise<CommunicatorInput["history"]> {
  const out: CommunicatorInput["history"] = [];
  if (conversationId) {
    const msgs = readMessages(
      await getConversationMessages(conversationId, 20).catch(() => null),
    );
    for (const m of msgs)
      out.push({
        from: m.direction === "inbound" ? "client" : "us",
        channel: m.isCall ? "call" : "text",
        body: m.body.slice(0, 400),
        at: m.at,
      });
  }
  if (contactId) {
    // Other channels HighLevel captured for the same person (email, Facebook, Instagram...).
    const { data } = await db
      .from("ghl_inbound_messages")
      .select("channel, body, received_at, conversation_id")
      .eq("organization_id", JS_ORG_ID)
      .eq("contact_id", contactId)
      .order("received_at", { ascending: false })
      .limit(15);
    for (const r of (data ?? []) as {
      channel: string;
      body: string;
      received_at: string;
      conversation_id: string | null;
    }[]) {
      if (conversationId && r.conversation_id === conversationId) continue;
      out.push({
        from: "client",
        channel: r.channel,
        body: r.body.slice(0, 400),
        at: r.received_at,
      });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-25);
}

async function decide(
  input: CommunicatorInput,
): Promise<{ decision: CommunicatorDecision | null; error: string | null }> {
  try {
    const raw = await askGeminiJson(
      communicatorSystemPrompt(),
      communicatorBrief(input),
      { maxOutputTokens: 4000, timeoutMs: 18_000 },
    );
    const decision = readDecision(raw);
    return decision
      ? { decision, error: null }
      : { decision: null, error: "The AI's answer could not be read." };
  } catch (error) {
    return {
      decision: null,
      error:
        error instanceof Error ? error.message.slice(0, 300) : String(error),
    };
  }
}

async function save(
  db: Db,
  row: {
    source_table: "contact_events" | "ghl_inbound_messages";
    source_id: string;
    item: number | null;
    sop_key: string;
    platform: string;
    person_name: string | null;
    contact_id: string | null;
    customer_id: string | null;
    said: string;
    status: "shadow" | "duplicate" | "failed";
    decision?: CommunicatorDecision | null;
    note?: string | null;
  },
) {
  const d = row.decision;
  let note = row.note ?? null;
  const { data: prev } = await db
    .from("communicator_decisions")
    .select("id, status")
    .eq("source_table", row.source_table)
    .eq("source_id", row.source_id)
    .eq("status", "failed")
    .limit(1);
  if (prev?.length) {
    await db
      .from("communicator_decisions")
      .delete()
      .eq("id", (prev[0] as { id: string }).id);
    if (row.status === "failed") note = `${RETRIED} ${note ?? ""}`.trim();
  }
  const { error } = await db.from("communicator_decisions").insert({
    organization_id: JS_ORG_ID,
    source_table: row.source_table,
    source_id: row.source_id,
    item: row.item,
    sop_key: row.sop_key,
    platform: row.platform,
    person_name: row.person_name,
    contact_id: row.contact_id,
    customer_id: row.customer_id,
    said: row.said.slice(0, 4000),
    understood: d?.understood ?? null,
    category: d?.category ?? null,
    action: d?.action ?? null,
    reply_channel: d?.replyChannel ?? null,
    reply: d?.reply || null,
    public_reply: d?.publicReply || null,
    for_team: d?.forTeam || null,
    escalate_to: d?.escalateTo ?? null,
    sop_step: d?.sopStep || null,
    status: row.status,
    note,
  });
  if (error && error.code !== "23505")
    log.warn("communicator.save-failed", { error: error.message });
}

export async function runCommunicator(
  now = new Date(),
  budgetMs = 20_000,
): Promise<CommunicatorRun> {
  const result: CommunicatorRun = { decided: 0, duplicates: 0, failed: 0 };
  if (communicatorMode() === "off" || !isGeminiConfigured()) return result;
  const started = Date.now();
  const db = createAdminClient() as unknown as Db;
  const since = new Date(
    now.getTime() - LOOK_BACK_HOURS * 3600_000,
  ).toISOString();

  // Messages HighLevel captured, grouped per person (one decision per burst).
  const { data: inboxData, error: inboxError } = await db
    .from("ghl_inbound_messages")
    .select(
      "id, contact_id, conversation_id, customer_id, contact_name, phone, email, channel, body, received_at",
    )
    .eq("organization_id", JS_ORG_ID)
    .gte("received_at", since)
    .order("received_at", { ascending: true })
    .limit(300);
  if (inboxError)
    log.warn("communicator.inbox-read-failed", { error: inboxError.message });
  const inbox = (inboxData ?? []) as InboxRow[];

  // Contact triggers.
  const { data: eventData, error: eventError } = await db
    .from("contact_events")
    .select(
      "id, item, item_key, platform, source, person_name, phone, email, body, link, raw, created_at",
    )
    .eq("organization_id", JS_ORG_ID)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(200);
  if (eventError)
    log.warn("communicator.events-read-failed", { error: eventError.message });
  const events = (eventData ?? []) as EventRow[];

  const groups = new Map<string, InboxRow[]>();
  for (const r of inbox)
    groups.set(r.contact_id ?? `row:${r.id}`, [
      ...(groups.get(r.contact_id ?? `row:${r.id}`) ?? []),
      r,
    ]);

  // --- HighLevel messages ---
  const latestIds = Array.from(groups.values()).map(
    (rows) => rows[rows.length - 1].id,
  );
  const doneInbox = await alreadyDecided(db, "ghl_inbound_messages", latestIds);
  for (const rows of groups.values()) {
    if (Date.now() - started > budgetMs) break;
    const latest = rows[rows.length - 1];
    if (doneInbox.has(latest.id)) continue;
    if (
      (now.getTime() - new Date(latest.received_at).getTime()) / 1000 <
      QUIET_SECONDS
    )
      continue;
    // Only the messages after the last one decided for this person.
    const decidedBefore = await alreadyDecided(
      db,
      "ghl_inbound_messages",
      rows.map((r) => r.id),
    );
    const lastDecided = rows
      .map((r, i) => (decidedBefore.has(r.id) ? i : -1))
      .reduce((a, b) => Math.max(a, b), -1);
    const fresh = rows.slice(lastDecided + 1);
    if (!fresh.length) continue;
    const customer = latest.customer_id
      ? { id: latest.customer_id, name: null }
      : await findCustomer(db, {
          contactId: latest.contact_id,
          phone: latest.phone,
          email: latest.email,
        });
    const facts = await clientFacts(db, customer?.id ?? null);
    const sop = sopForChannel(latest.channel);
    const said = fresh.map((r) => `[${r.channel}] ${r.body}`).join("\n");
    const { decision, error } = await decide({
      where: `${latest.channel} through HighLevel`,
      sop,
      person: {
        name: facts.name ?? latest.contact_name,
        phone: latest.phone,
        email: latest.email,
        newContact: !customer,
      },
      clientFacts: facts.lines,
      history: await historyFor(db, latest.contact_id, latest.conversation_id),
      said,
      link: null,
    });
    await save(db, {
      source_table: "ghl_inbound_messages",
      source_id: latest.id,
      item: null,
      sop_key: sop.key,
      platform: latest.channel,
      person_name: facts.name ?? latest.contact_name,
      contact_id: latest.contact_id,
      customer_id: customer?.id ?? null,
      said,
      status: decision ? "shadow" : "failed",
      decision,
      note: error,
    });
    if (decision) result.decided += 1;
    else result.failed += 1;
  }

  // --- Contact triggers ---
  const doneEvents = await alreadyDecided(
    db,
    "contact_events",
    events.map((e) => e.id),
  );
  for (const e of events) {
    if (Date.now() - started > budgetMs) break;
    if (doneEvents.has(e.id)) continue;
    const raw = e.raw ?? {};
    const contactId =
      typeof raw.contact_id === "string"
        ? raw.contact_id
        : typeof raw.contactId === "string"
          ? raw.contactId
          : null;
    const it = triggerItem(e.item);
    const sop = sopFor(e.item);
    // The same message already reached the brain through the HighLevel inbox: one conversation, one decision.
    const twin = inbox.find(
      (r) =>
        ((contactId && r.contact_id === contactId) ||
          (digits(e.phone).length === 10 &&
            digits(r.phone) === digits(e.phone))) &&
        Math.abs(
          new Date(r.received_at).getTime() - new Date(e.created_at).getTime(),
        ) < SAME_MOMENT_MS,
    );
    if (twin) {
      await save(db, {
        source_table: "contact_events",
        source_id: e.id,
        item: e.item,
        sop_key: sop.key,
        platform: e.platform,
        person_name: e.person_name,
        contact_id: contactId ?? twin.contact_id,
        customer_id: twin.customer_id,
        said: e.body ?? "",
        status: "duplicate",
        note: `Same conversation as HighLevel message ${twin.id}`,
      });
      result.duplicates += 1;
      continue;
    }
    const customer = await findCustomer(db, {
      contactId,
      phone: e.phone,
      email: e.email,
    });
    const facts = await clientFacts(db, customer?.id ?? null);
    const { decision, error } = await decide({
      where: `${e.platform} ${it?.label ?? e.item_key} (#${e.item}), via ${e.source.replace("_", " ")}`,
      sop,
      person: {
        name: facts.name ?? e.person_name,
        phone: e.phone,
        email: e.email,
        newContact: !customer,
      },
      clientFacts: facts.lines,
      history: await historyFor(
        db,
        contactId ?? customer?.ghl_contact_id ?? null,
        null,
      ),
      said: e.body ?? "",
      link: e.link,
    });
    await save(db, {
      source_table: "contact_events",
      source_id: e.id,
      item: e.item,
      sop_key: sop.key,
      platform: e.platform,
      person_name: facts.name ?? e.person_name,
      contact_id: contactId ?? customer?.ghl_contact_id ?? null,
      customer_id: customer?.id ?? null,
      said: e.body ?? "",
      status: decision ? "shadow" : "failed",
      decision,
      note: error,
    });
    if (decision) result.decided += 1;
    else result.failed += 1;
  }

  if (result.decided + result.duplicates + result.failed > 0)
    log.info("communicator.run", { ...result });
  return result;
}

export interface DecisionRow {
  id: string;
  source_table: string;
  item: number | null;
  platform: string;
  person_name: string | null;
  said: string;
  understood: string | null;
  category: string | null;
  action: string | null;
  reply_channel: string | null;
  reply: string | null;
  public_reply: string | null;
  for_team: string | null;
  escalate_to: string | null;
  sop_key: string;
  sop_step: string | null;
  status: string;
  note: string | null;
  created_at: string;
}

export async function listDecisions(
  db: Db,
  organizationId: string,
  limit = 60,
): Promise<DecisionRow[]> {
  const { data, error } = await db
    .from("communicator_decisions")
    .select(
      "id, source_table, item, platform, person_name, said, understood, category, action, reply_channel, reply, public_reply, for_team, escalate_to, sop_key, sop_step, status, note, created_at",
    )
    .eq("organization_id", organizationId)
    .neq("status", "duplicate")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    log.warn("communicator.list-failed", { error: error.message });
    return [];
  }
  return (data ?? []) as DecisionRow[];
}
