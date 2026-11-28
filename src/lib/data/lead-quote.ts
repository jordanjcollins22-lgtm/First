import { randomBytes, randomInt } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";

import { env, isAnthropicConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { normalizeBaseUrl } from "@/lib/app-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProductionPricing } from "@/lib/data/production-pricing";
import { saltPriceList, saltSettingsFrom } from "@/lib/salt";
import {
  conversationIdForContact,
  customFieldNameMap,
  getContactRaw,
  getConversationMessages,
  sendSmsMessage,
} from "@/lib/ghl/client";
import {
  ACTIVE_PROJECT_TAG,
  approverText,
  finalDraft,
  ghlContactUrl,
  leadQuoteSystemPrompt,
  priceLead,
  readApproverReply,
  readLeadAnswer,
} from "@/lib/lead-quote";

/**
 * New lead in, price and draft out, Yes or No from the account manager,
 * then the reply to the lead. See lib/lead-quote.ts for the rules; this
 * file is the reading, the saving and the texting.
 */

// lead_quotes is newer than the generated types.
type Db = SupabaseClient;

export const JS_ORG_ID = "00000000-0000-0000-0000-000000000001";

/**
 * Who says Yes or No: HighLevel contact ids, texted from the business line.
 * Jace Burgess (account manager) unless LEAD_APPROVER_GHL_CONTACT_IDS says
 * otherwise (comma separated).
 */
const DEFAULT_APPROVERS = ["Wfx8jJRDyF1WNk0DKtZa"];

function approvers(): string[] {
  const set = (process.env.LEAD_APPROVER_GHL_CONTACT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return set.length > 0 ? set : DEFAULT_APPROVERS;
}

function appBase(): string {
  return normalizeBaseUrl(env.appUrl) || "https://app.jslandscapingmd.com";
}

/** A contact this new is still a lead when they text in. */
const NEW_CONTACT_DAYS = 3;

/** After a lead's quote, their texts start no new one for this long. */
const ANSWERED_QUIET_DAYS = 30;

/** An update re-texts the approver at most this often. */
const RETEXT_MINUTES = 3;

const IMAGE = /\.(jpe?g|png|webp|gif)(\?|#|$)/i;

interface LeadFacts {
  name: string | null;
  firstName: string | null;
  phone: string | null;
  address: string | null;
  source: string | null;
  formAnswers: string[];
  messages: string[];
  photos: string[];
  tags: string[];
  addedAt: string | null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Everything HighLevel knows that helps price it: the form, their texts, their photos. */
async function readLead(contactId: string): Promise<LeadFacts> {
  const contact = (await getContactRaw(contactId)) ?? {};
  const fieldNames = await customFieldNameMap().catch(() => new Map<string, string>());
  const formAnswers: string[] = [];
  const photos: string[] = [];
  for (const f of Array.isArray(contact.customFields) ? (contact.customFields as Record<string, unknown>[]) : []) {
    const id = str(f.id);
    const value = f.value ?? f.fieldValue;
    if (value == null || value === "") continue;
    const label = (id && fieldNames.get(id)) || id || "Field";
    const shown = typeof value === "string" ? value : JSON.stringify(value);
    for (const url of shown.match(/https?:\/\/[^\s"',\]]+/g) ?? []) if (IMAGE.test(url)) photos.push(url);
    formAnswers.push(`${label}: ${shown.slice(0, 400)}`);
  }

  const messages: string[] = [];
  const conversationId = await conversationIdForContact(contactId).catch(() => null);
  if (conversationId) {
    const payload = (await getConversationMessages(conversationId, 20).catch(() => null)) as Record<string, unknown> | null;
    const nested = payload?.messages as Record<string, unknown> | unknown[] | undefined;
    const list = (Array.isArray(nested) ? nested : Array.isArray((nested as Record<string, unknown>)?.messages) ? (nested as { messages: unknown[] }).messages : []) as Record<string, unknown>[];
    for (const m of [...list].reverse()) {
      if (str(m.direction)?.toLowerCase() !== "inbound") continue;
      if (/ACTIVITY|CAMPAIGN/i.test(str(m.messageType) ?? "")) continue;
      const body = str(m.body);
      if (body) messages.push(body.slice(0, 600));
      for (const a of Array.isArray(m.attachments) ? m.attachments : []) {
        const url = typeof a === "string" ? a : str((a as Record<string, unknown>)?.url);
        if (url && (IMAGE.test(url) || /storage|msgsndr|leadconnector|twilio/i.test(url))) photos.push(url);
      }
    }
  }

  const address = [contact.address1, contact.city, contact.state, contact.postalCode].map(str).filter(Boolean).join(", ") || null;
  const name = str(contact.contactName) ?? ([str(contact.firstName), str(contact.lastName)].filter(Boolean).join(" ") || null);
  return {
    name,
    firstName: str(contact.firstName),
    phone: str(contact.phone),
    address,
    source: str(contact.source) ?? str((contact.attributionSource as Record<string, unknown>)?.medium),
    formAnswers,
    messages,
    photos: Array.from(new Set(photos)).slice(0, 4),
    tags: (Array.isArray(contact.tags) ? contact.tags : []).map((t) => String(t).toLowerCase()),
    addedAt: str(contact.dateAdded),
  };
}

function leadBrief(f: LeadFacts, kind: string | null): string {
  return [
    `How they reached us: ${kind ?? f.source ?? "unknown"}`,
    `Name: ${f.name ?? "unknown"}`,
    `Project going on now: ${f.tags.includes(ACTIVE_PROJECT_TAG) ? "yes, we have a job scheduled or in progress for them" : "no"}`,
    `Already a client: ${f.addedAt && Date.now() - new Date(f.addedAt).getTime() > NEW_CONTACT_DAYS * 86_400_000 ? `probably (in our contacts since ${f.addedAt.slice(0, 10)})` : "no, brand-new lead"}`,
    `Address: ${f.address ?? "not given"}`,
    f.formAnswers.length ? `Form answers:\n${f.formAnswers.map((a) => `- ${a}`).join("\n")}` : "Form answers: none",
    f.messages.length ? `Their messages, oldest first:\n${f.messages.map((m) => `- ${m}`).join("\n")}` : "Their messages: none yet",
    `Photos attached below: ${f.photos.length}`,
  ].join("\n");
}

async function askModel(system: string, brief: string, photos: string[]): Promise<string> {
  const client = new Anthropic({ apiKey: env.anthropicApiKey });
  const run = async (withPhotos: boolean) => {
    const content: Anthropic.ContentBlockParam[] = [{ type: "text", text: brief }];
    if (withPhotos) for (const url of photos) content.push({ type: "image", source: { type: "url", url } });
    const response = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      system,
      messages: [{ role: "user", content }],
    });
    return response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");
  };
  if (photos.length === 0) return run(false);
  try {
    return await run(true);
  } catch (error) {
    // A photo link the model can't open fails the whole call; price from the words.
    log.warn("lead-quote.photos-unreadable", { error: error instanceof Error ? error.message : String(error) });
    return run(false);
  }
}

async function textApprovers(body: string): Promise<number> {
  let sent = 0;
  for (const id of approvers()) {
    try {
      await sendSmsMessage(id, body);
      sent += 1;
    } catch (error) {
      log.error("lead-quote.approver-text-failed", error);
    }
  }
  return sent;
}

export interface QuoteResult {
  ok: boolean;
  quoteId?: string;
  updated?: boolean;
  skipped?: string;
  error?: string;
}

/**
 * Prices one lead and texts the approver. Called by the Speed to Lead
 * workflow's webhook, and by message capture when a new number writes in or
 * a lead with an open quote writes again (then the quote is updated).
 */
export async function quoteLead(input: {
  contactId: string;
  kind?: string | null;
  organizationId?: string;
  /**
   * From message capture: a contact who isn't brand new (or has a project
   * going on) is priced only when the message asks for new work.
   */
  onlyIfNew?: boolean;
}): Promise<QuoteResult> {
  if (!isAnthropicConfigured) return { ok: false, error: "ANTHROPIC_API_KEY is not set." };
  if (!env.ghlApiKey || !env.ghlLocationId) return { ok: false, error: "GHL_API_KEY / GHL_LOCATION_ID are not set." };
  const admin = createAdminClient();
  const db = admin as unknown as Db;
  const organizationId = input.organizationId ?? JS_ORG_ID;
  if (approvers().includes(input.contactId)) return { ok: true, skipped: "approver's own contact" };

  const { data: openRows } = await db
    .from("lead_quotes")
    .select("id, token, code, approver_texted_at, price_cents, address, photo_urls")
    .eq("organization_id", organizationId)
    .eq("ghl_contact_id", input.contactId)
    .eq("status", "pending")
    .limit(1);
  type Open = { id: string; token: string; code: string; approver_texted_at: string | null; price_cents: number | null; address: string | null; photo_urls: string[] | null };
  const open = (openRows?.[0] as Open | undefined) ?? null;

  // One alert per person (Jordan, Nov 28). Once Jace has answered a lead,
  // their replies are a conversation in the HighLevel inbox, not a new
  // lead: no new quote from a text for 30 days, and none from another form
  // or missed call for a day.
  if (!open) {
    const days = input.onlyIfNew ? ANSWERED_QUIET_DAYS : 1;
    const { data: recent } = await db
      .from("lead_quotes")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("ghl_contact_id", input.contactId)
      .gte("created_at", new Date(Date.now() - days * 86_400_000).toISOString())
      .limit(1);
    if (recent?.length) return { ok: true, skipped: "already quoted recently" };
  }

  const facts = await readLead(input.contactId);
  if (facts.tags.includes("no-speed-to-lead")) return { ok: true, skipped: "team member" };
  const activeProject = facts.tags.includes(ACTIVE_PROJECT_TAG);
  // A missed call from somebody whose project is going on is about that
  // project (Jordan, Nov 28): the job team hears about it, no price.
  if (activeProject && !open && /missed/i.test(input.kind ?? "")) return { ok: true, skipped: "active project" };
  // From message capture, a contact HighLevel has had for a while is an
  // existing client: priced only if the model reads it as new work.
  const added = facts.addedAt ? new Date(facts.addedAt).getTime() : 0;
  const existingClient = !(added > Date.now() - NEW_CONTACT_DAYS * 86_400_000);
  const needsNewWork = Boolean(input.onlyIfNew) && !open && (existingClient || activeProject);

  const [setup, { data: org }] = await Promise.all([
    getProductionPricing(admin, organizationId),
    admin.from("organizations").select("*").eq("id", organizationId).maybeSingle(),
  ]);
  const salt = saltPriceList(saltSettingsFrom((org ?? null) as Record<string, unknown> | null));

  const raw = await askModel(leadQuoteSystemPrompt(setup, salt), leadBrief(facts, input.kind ?? null), facts.photos);
  const reading = readLeadAnswer(raw, setup.services);
  if (!reading) {
    log.error("lead-quote.unreadable-answer", new Error("model answer had no JSON"), { contactId: input.contactId });
    return { ok: false, error: "Could not read the model's answer." };
  }
  if (needsNewWork && !reading.newWork) return { ok: true, skipped: "about existing work" };
  const price = priceLead(reading, setup, salt);
  const draft = finalDraft(reading.draft, price);

  const row = {
    organization_id: organizationId,
    ghl_contact_id: input.contactId,
    contact_name: facts.name,
    phone: facts.phone,
    address: facts.address,
    area: reading.area,
    source: input.kind ?? facts.source,
    lead_message: [...facts.formAnswers, ...facts.messages].join("\n").slice(0, 4000) || null,
    photo_urls: facts.photos,
    work_summary: reading.summary,
    lines: reading.lines,
    price_cents: price.cents,
    price_basis: price.basis,
    confidence: reading.confidence,
    draft,
    updated_at: new Date().toISOString(),
  };

  let id: string;
  let token: string;
  let code: string;
  if (open) {
    await db.from("lead_quotes").update(row).eq("id", open.id);
    ({ id, token, code } = open);
  } else {
    token = randomBytes(18).toString("base64url");
    code = String(randomInt(1000, 10000));
    const { data: inserted, error } = await db.from("lead_quotes").insert({ ...row, token, code }).select("id").single();
    if (error || !inserted) {
      // Two runs for the same lead at once: the other one has it.
      if (error?.code === "23505") return { ok: true, skipped: "already being quoted" };
      return { ok: false, error: error?.message ?? "Could not save the quote." };
    }
    id = (inserted as { id: string }).id;
  }

  // A lead writing again updates their quote quietly. Jace hears again only
  // when something real changed: a new photo or address that moves the
  // price, or a price where there was none.
  const morePhotos = facts.photos.length > (open?.photo_urls?.length ?? 0);
  const newAddress = !open?.address && Boolean(facts.address);
  const worthRetext =
    !open ||
    (open.price_cents == null && price.cents != null) ||
    (open.price_cents !== price.cents && (morePhotos || newAddress));
  const recentlyTexted =
    open?.approver_texted_at && Date.now() - new Date(open.approver_texted_at).getTime() < RETEXT_MINUTES * 60_000;
  if (worthRetext && !recentlyTexted) {
    const sent = await textApprovers(
      approverText({
        name: facts.name,
        source: input.kind ?? facts.source,
        area: reading.area,
        address: facts.address,
        summary: reading.summary,
        photoCount: facts.photos.length,
        ghlUrl: ghlContactUrl(env.ghlLocationId, input.contactId),
        price,
        confidence: reading.confidence,
        missing: reading.missing,
        draft,
        link: `${appBase()}/lead/${token}`,
        code,
        updated: Boolean(open),
      })
    );
    if (sent > 0) await db.from("lead_quotes").update({ approver_texted_at: new Date().toISOString() }).eq("id", id);
  }
  log.info("lead-quote.ready", { id, updated: Boolean(open), priced: price.cents != null });
  return { ok: true, quoteId: id, updated: Boolean(open) };
}

export interface LeadQuoteRow {
  id: string;
  token: string;
  code: string;
  ghl_contact_id: string;
  contact_name: string | null;
  phone: string | null;
  address: string | null;
  area: string | null;
  source: string | null;
  lead_message: string | null;
  photo_urls: string[];
  work_summary: string | null;
  price_cents: number | null;
  price_basis: string | null;
  confidence: string | null;
  draft: string;
  status: "pending" | "sent" | "declined" | "failed";
  decided_by: string | null;
  decided_at: string | null;
  decline_reason: string | null;
  sent_text: string | null;
  error: string | null;
  created_at: string;
}

export async function loadLeadQuote(token: string): Promise<LeadQuoteRow | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const db = createAdminClient() as unknown as Db;
  const { data } = await db.from("lead_quotes").select("*").eq("token", token).maybeSingle();
  return (data as LeadQuoteRow | null) ?? null;
}

/** Open quotes, newest first, for the account manager's Do now. */
export async function listOpenLeadQuotes(organizationId: string): Promise<LeadQuoteRow[]> {
  const db = createAdminClient() as unknown as Db;
  const { data } = await db
    .from("lead_quotes")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(20);
  return (data ?? []) as LeadQuoteRow[];
}

export type Decision = { ok: true; status: "sent" | "declined" } | { ok: false; error: string };

/** Yes sends the reply to the lead from the business line; No closes it. */
export async function decideLeadQuote(input: {
  quote: Pick<LeadQuoteRow, "id" | "ghl_contact_id" | "draft" | "status">;
  decision: "yes" | "no";
  by: string;
  message?: string | null;
  reason?: string | null;
}): Promise<Decision> {
  const db = createAdminClient() as unknown as Db;
  if (input.quote.status !== "pending") return { ok: false, error: "This lead was already answered." };
  const now = new Date().toISOString();
  if (input.decision === "no") {
    const { data } = await db
      .from("lead_quotes")
      .update({ status: "declined", decided_by: input.by, decided_at: now, decline_reason: input.reason?.trim() || null, updated_at: now })
      .eq("id", input.quote.id)
      .eq("status", "pending")
      .select("id");
    return data?.length ? { ok: true, status: "declined" } : { ok: false, error: "This lead was already answered." };
  }
  const text = finalDraft((input.message ?? input.quote.draft).trim(), { cents: null, text: null, basis: "" });
  if (!text) return { ok: false, error: "The message is empty." };
  // Claimed first, so a double tap or a YES text racing the page sends once.
  const { data: claimed } = await db
    .from("lead_quotes")
    .update({ status: "sent", decided_by: input.by, decided_at: now, sent_text: text, updated_at: now })
    .eq("id", input.quote.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return { ok: false, error: "This lead was already answered." };
  try {
    const messageId = await sendSmsMessage(input.quote.ghl_contact_id, text);
    await db.from("lead_quotes").update({ sent_message_id: messageId }).eq("id", input.quote.id);
    return { ok: true, status: "sent" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("lead_quotes").update({ status: "failed", error: message }).eq("id", input.quote.id);
    return { ok: false, error: `HighLevel would not send it: ${message}` };
  }
}

/**
 * A team member texting the business line "YES 4821" or "NO 4821 why".
 * Without a code it answers the newest open quote. Returns true when the
 * text was an answer (so it is not treated as anything else).
 */
export async function handleApproverText(body: string, from: string, organizationId = JS_ORG_ID): Promise<boolean> {
  const reply = readApproverReply(body);
  if (!reply) return false;
  const db = createAdminClient() as unknown as Db;
  let query = db.from("lead_quotes").select("id, ghl_contact_id, draft, status, contact_name").eq("organization_id", organizationId).eq("status", "pending");
  if (reply.code) query = query.eq("code", reply.code);
  const { data } = await query.order("approver_texted_at", { ascending: false, nullsFirst: false }).limit(1);
  const quote = data?.[0] as (Pick<LeadQuoteRow, "id" | "ghl_contact_id" | "draft" | "status" | "contact_name">) | undefined;
  if (!quote) return false;
  const result = await decideLeadQuote({ quote, decision: reply.decision, by: `text from ${from}`, reason: reply.reason });
  const who = quote.contact_name ?? "the lead";
  await textApprovers(
    result.ok
      ? result.status === "sent"
        ? `Sent to ${who}.`
        : `Skipped ${who}. Nothing was sent.`
      : `Couldn't do that for ${who}: ${result.error}`
  );
  return true;
}
