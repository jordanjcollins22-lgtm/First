import type { SupabaseClient } from "@supabase/supabase-js";

import { closerBrief, closerSystemPrompt, readCloserAnswer } from "@/lib/closer/brain";
import { decideLead, decideProposal, type ClientMessage, type CloserDecision, type LeadCase, type PastDecision, type ProposalCase } from "@/lib/closer/plan";
import type { TouchChannel } from "@/lib/closer/cadence";
import { applyTextConsent } from "@/lib/closer/consent";
import type { ConsentState } from "@/lib/client-consent";
import type { ReplyKind } from "@/lib/closer/messages";
import { clientFacts } from "@/lib/data/auto-reply";
import { JS_ORG_ID } from "@/lib/ghl/capture";
import { askGeminiJson, isGeminiConfigured } from "@/lib/gemini-text";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Runs the closer (lib/closer/plan.ts) every 5 minutes and saves what it
 * decides in closer_decisions.
 *
 * Cases:
 * - every sent proposal (one per person: the newest), plus proposals answered
 *   in the last week, so a yes is handed to operations and a no is closed;
 * - every open row in lead_handoffs (from the lead capture systems) whose
 *   person has no sent proposal yet. Until that table exists, only proposals.
 *
 * CLOSER_MODE:
 *   shadow (default): decide and save only. Nothing is sent, nobody is
 *     texted, and the live proposal follow-ups keep running as today.
 *   off: do nothing.
 * Sending is the switch-on step, and only after Jordan says so. At switch-on
 * the old proposal follow-up sequence (client-reminders proposal_follow_up)
 * and the communicator's replies to these same people stop, so a client only
 * ever hears from one system.
 */

type Db = SupabaseClient;

export type CloserMode = "shadow" | "off";
export function closerMode(): CloserMode {
  return (process.env.CLOSER_MODE ?? "").trim().toLowerCase() === "off" ? "off" : "shadow";
}

const APP = "https://app.jslandscapingmd.com";
const DAY = 24 * 3600_000;

export interface CloserRun {
  cases: number;
  decided: number;
  aiFitted: number;
  failed: number;
}

interface ProposalRow {
  id: string;
  token: string;
  status: string;
  sent_at: string | null;
  created_at: string;
  expires_at: string | null;
  responded_at: string | null;
  scope_snapshot: unknown;
  job: { id: string; name: string | null; cancelled_at: string | null; property: { address: string | null; customer_id: string | null } | null } | null;
}

interface CustomerRow {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  do_not_contact: boolean | null;
  tags: string[] | null;
}

interface PastRow {
  case_kind: string;
  case_id: string;
  step_key: string;
  action: string;
  reply_kind: string | null;
  created_at: string;
}

const noOutreach = (c: CustomerRow | undefined) => Boolean(c?.do_not_contact) || (c?.tags ?? []).some((t) => /no-?outreach|dnd/i.test(t));

/** Christmas lights after Christmas: the season is over. */
function outOfSeason(p: ProposalRow, now: Date): boolean {
  const text = `${p.job?.name ?? ""} ${JSON.stringify(p.scope_snapshot ?? "").slice(0, 4000)}`.toLowerCase();
  if (!/christmas|holiday light|\blights?\b|c9/.test(text)) return false;
  const md = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", month: "2-digit", day: "2-digit" }).format(now);
  return md >= "12-26" || md <= "09-30";
}

const shortJob = (name: string | null) => {
  const n = (name ?? "").replace(/\s*[-–·|]\s*\d.*$/, "").trim();
  return n && n.length <= 40 ? n.toLowerCase().replace(/^(the|a)\s+/, "") : "project";
};

async function loadPast(db: Db): Promise<Map<string, PastDecision[]>> {
  const out = new Map<string, PastDecision[]>();
  const { data, error } = await db
    .from("closer_decisions")
    .select("case_kind, case_id, step_key, action, reply_kind, created_at")
    .eq("organization_id", JS_ORG_ID)
    .neq("status", "failed")
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) {
    log.warn("closer.past-read-failed", { error: error.message });
    return out;
  }
  for (const r of (data ?? []) as PastRow[]) {
    const k = `${r.case_kind}:${r.case_id}`;
    const list = out.get(k) ?? [];
    list.push({ stepKey: r.step_key, at: new Date(r.created_at), action: r.action as PastDecision["action"], replyKind: (r.reply_kind as ReplyKind | null) ?? null });
    out.set(k, list);
  }
  return out;
}

async function clientMessagesBy(db: Db, customerIds: string[], since: Date): Promise<Map<string, ClientMessage[]>> {
  const out = new Map<string, ClientMessage[]>();
  if (!customerIds.length) return out;
  const { data, error } = await db
    .from("ghl_inbound_messages")
    .select("id, customer_id, channel, body, received_at")
    .in("customer_id", customerIds)
    .gte("received_at", since.toISOString())
    .order("received_at", { ascending: true })
    .limit(3000);
  if (error) log.warn("closer.messages-read-failed", { error: error.message });
  for (const m of (data ?? []) as { id: string; customer_id: string; channel: string | null; body: string | null; received_at: string }[]) {
    const body = (m.body ?? "").trim();
    // Calls with no words (missed, no voicemail) aren't replies to answer.
    if (!body) continue;
    const list = out.get(m.customer_id) ?? [];
    list.push({ id: m.id, at: new Date(m.received_at), body, channel: m.channel ?? "text" });
    out.set(m.customer_id, list);
  }
  return out;
}

async function viewsBy(db: Db, proposalIds: string[]): Promise<Map<string, { first: Date; last: Date }>> {
  const out = new Map<string, { first: Date; last: Date }>();
  if (!proposalIds.length) return out;
  const { data } = await db.from("proposal_views").select("proposal_id, viewed_at").in("proposal_id", proposalIds).limit(5000);
  for (const v of (data ?? []) as { proposal_id: string; viewed_at: string }[]) {
    const at = new Date(v.viewed_at);
    const cur = out.get(v.proposal_id);
    if (!cur) out.set(v.proposal_id, { first: at, last: at });
    else out.set(v.proposal_id, { first: at < cur.first ? at : cur.first, last: at > cur.last ? at : cur.last });
  }
  return out;
}

async function save(
  db: Db,
  row: { caseKind: "proposal" | "lead"; caseId: string; customerId: string | null; jobId?: string | null; name: string | null; decision: CloserDecision; status: "shadow" | "failed"; note?: string | null },
) {
  const d = row.decision;
  const { error } = await db.from("closer_decisions").insert({
    organization_id: JS_ORG_ID,
    case_kind: row.caseKind,
    case_id: row.caseId,
    customer_id: row.customerId,
    job_id: row.jobId ?? null,
    person_name: row.name,
    step_key: d.stepKey,
    action: d.action,
    stage: d.stage,
    channel: d.channel,
    subject: d.subject,
    message: d.message || null,
    reply_kind: d.replyKind,
    for_team: d.forTeam || null,
    reason: d.reason,
    status: row.status,
    note: row.note ?? null,
  });
  if (error && error.code !== "23505") log.warn("closer.save-failed", { error: error.message });
}

/** Fit the drafted words to what they said. Falls back to the draft. */
async function fit(
  db: Db,
  d: CloserDecision,
  ctx: { customerId: string | null; name: string | null; job: string | null; link: string | null; messages: ClientMessage[]; past: PastDecision[] },
): Promise<{ decision: CloserDecision; fitted: boolean }> {
  if (!d.fitWithAi || !isGeminiConfigured()) return { decision: d, fitted: false };
  try {
    const facts = await clientFacts(db, ctx.customerId);
    const raw = await askGeminiJson(
      closerSystemPrompt(),
      closerBrief({
        decision: d,
        name: ctx.name,
        job: ctx.job,
        link: ctx.link,
        facts: facts.lines,
        history: ctx.messages.slice(-12).map((m) => ({ from: "client" as const, at: m.at, body: m.body })),
      }),
      { timeoutMs: 15_000, maxOutputTokens: 2000 },
    );
    const a = readCloserAnswer(raw);
    if (!a) return { decision: d, fitted: false };
    if (a.needsPerson) {
      return {
        decision: { ...d, action: d.action === "send" ? "team_task" : d.action, message: a.reply || d.message, forTeam: a.forTeam || d.forTeam || "A person should answer this one." },
        fitted: true,
      };
    }
    // Questions come back as a draft for Jace; objection answers as the message.
    return { decision: { ...d, message: a.reply, forTeam: d.action === "team_task" ? d.forTeam || a.forTeam : a.forTeam || d.forTeam }, fitted: true };
  } catch (error) {
    log.warn("closer.ai-failed", { error: error instanceof Error ? error.message : String(error) });
    return { decision: d, fitted: false };
  }
}

function channelOf(raw: unknown): TouchChannel {
  const c = String(raw ?? "").toLowerCase();
  return c === "email" ? "email" : c === "phone" ? "call" : "sms";
}

export async function runCloser(now = new Date(), budgetMs = 40_000): Promise<CloserRun> {
  const run: CloserRun = { cases: 0, decided: 0, aiFitted: 0, failed: 0 };
  if (closerMode() === "off") return run;
  const started = Date.now();
  const db = createAdminClient() as unknown as Db;
  const past = await loadPast(db);

  // Proposals: every sent one, and ones answered in the last week.
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const { data: propData, error: propError } = await db
    .from("job_proposals")
    .select("id, token, status, sent_at, created_at, expires_at, responded_at, scope_snapshot, job:jobs!inner(id, name, cancelled_at, property:properties!inner(address, customer_id))")
    .eq("organization_id", JS_ORG_ID)
    .or(`status.eq.sent,and(status.in.(accepted,declined),responded_at.gte.${weekAgo})`)
    .not("sent_at", "is", null)
    .limit(500);
  if (propError) log.warn("closer.proposals-read-failed", { error: propError.message });
  const proposals = ((propData ?? []) as unknown as ProposalRow[]).filter((p) => p.job?.property?.customer_id && !p.job.cancelled_at);

  // One case per person: the newest proposal. Older ones wait.
  const newest = new Map<string, ProposalRow>();
  for (const p of proposals) {
    const cid = p.job!.property!.customer_id!;
    const cur = newest.get(cid);
    if (!cur || new Date(p.sent_at!) > new Date(cur.sent_at!)) newest.set(cid, p);
  }

  const customerIds = [...newest.keys()];
  // Lead handoffs from the capture systems; absent until that table exists.
  const { data: leadData, error: leadError } = await db
    .from("lead_handoffs")
    .select("*")
    .in("status", ["new", "closer_working", "nurture"])
    .order("created_at", { ascending: true })
    .limit(300);
  if (leadError && leadError.code !== "42P01" && !/does not exist|schema cache/i.test(leadError.message))
    log.warn("closer.leads-read-failed", { error: leadError.message });
  const leads = ((leadError ? [] : leadData) ?? []) as Record<string, unknown>[];
  for (const l of leads) if (typeof l.customer_id === "string") customerIds.push(l.customer_id);

  const { data: custData } = customerIds.length
    ? await db.from("customers").select("id, name, phone, email, do_not_contact, tags").in("id", [...new Set(customerIds)])
    : { data: [] };
  const customers = new Map(((custData ?? []) as CustomerRow[]).map((c) => [c.id, c]));
  const smsConsent = new Map<string, ConsentState>();
  if (customerIds.length) {
    const { data: consentData } = await db.from("client_consent").select("customer_id, state").eq("channel", "sms").in("customer_id", [...new Set(customerIds)]);
    for (const r of (consentData ?? []) as { customer_id: string; state: ConsentState }[]) smsConsent.set(r.customer_id, r.state);
  }
  const since = new Date(now.getTime() - 180 * DAY);
  const messages = await clientMessagesBy(db, [...new Set(customerIds)], since);
  const views = await viewsBy(db, [...newest.values()].map((p) => p.id));

  for (const [customerId, p] of newest) {
    if (Date.now() - started > budgetMs) break;
    run.cases++;
    const c = customers.get(customerId);
    const v = views.get(p.id);
    const sentAt = new Date(p.sent_at!);
    const job = shortJob(p.job?.name ?? null);
    const link = `${APP}/proposal/${p.token}`;
    const casePast = past.get(`proposal:${p.id}`) ?? [];
    const clientMsgs = (messages.get(customerId) ?? []).filter((m) => m.at > sentAt);
    const pc: ProposalCase = {
      id: p.id,
      status: p.status,
      name: c?.name ?? null,
      job,
      link,
      sentAt,
      expiresAt: p.expires_at ? new Date(p.expires_at) : null,
      firstOpenAt: v?.first ?? null,
      lastOpenAt: v?.last ?? null,
      outOfSeason: outOfSeason(p, now),
      noOutreach: noOutreach(c),
      clientMessages: clientMsgs,
      past: casePast,
    };
    const d0 = decideProposal(pc, now);
    if (!d0) continue;
    const d = applyTextConsent(d0, { sms: smsConsent.get(customerId) ?? "unknown", hasEmail: Boolean(c?.email?.trim()) });
    const { decision, fitted } = await fit(db, d, { customerId, name: pc.name, job, link, messages: clientMsgs, past: casePast });
    if (fitted) run.aiFitted++;
    await save(db, { caseKind: "proposal", caseId: p.id, customerId, jobId: p.job?.id ?? null, name: pc.name, decision, status: "shadow" });
    run.decided++;
  }

  for (const l of leads) {
    if (Date.now() - started > budgetMs) break;
    const customerId = typeof l.customer_id === "string" ? l.customer_id : null;
    // The person already has a proposal out: that case is the one sender.
    if (customerId && newest.has(customerId)) continue;
    run.cases++;
    const id = String(l.id);
    const c = customerId ? customers.get(customerId) : undefined;
    const photos = Array.isArray(l.photo_urls) ? l.photo_urls : [];
    const service = String(l.service ?? "").toLowerCase();
    const convo = (Array.isArray(l.conversation) ? l.conversation : []) as { at?: string; from?: string; channel?: string; text?: string }[];
    const fromConvo: ClientMessage[] = convo
      .filter((m) => m.from === "them" && m.text && m.at)
      .map((m, i) => ({ id: `${id}:${i}`, at: new Date(m.at!), body: String(m.text), channel: m.channel ?? "text" }));
    const createdAt = new Date(String(l.captured_at ?? l.created_at));
    const msgs = [...fromConvo, ...(customerId ? messages.get(customerId) ?? [] : [])]
      .filter((m) => m.at >= createdAt)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      // The same message can be in the handoff's conversation and in the inbox.
      .filter((m, i, all) => !all.slice(0, i).some((o) => o.body === m.body && Math.abs(o.at.getTime() - m.at.getTime()) < 5 * 60_000));
    const lc: LeadCase = {
      id,
      status: String(l.status ?? "new"),
      name: (c?.name ?? (l.name as string | null)) || null,
      createdAt,
      hasAddress: Boolean(l.address),
      hasWhat: Boolean(l.service || l.request_text),
      hasPhotos: photos.length > 0,
      photosOptional: /snow|salt|plow|light/.test(service),
      inServiceArea: typeof l.in_service_area === "boolean" ? l.in_service_area : null,
      firstTouchSent: Boolean(l.first_touch_sent_at),
      noOutreach: Boolean(l.no_outreach) || noOutreach(c),
      replyChannel: channelOf(l.reply_channel),
      clientMessages: msgs,
      past: past.get(`lead:${id}`) ?? [],
    };
    const d0 = decideLead(lc, now);
    if (!d0) continue;
    const leadConsent = (["granted", "revoked"].includes(String(l.sms_consent)) ? l.sms_consent : null) as ConsentState | null;
    const d = applyTextConsent(d0, {
      sms: (customerId ? smsConsent.get(customerId) : undefined) === "revoked" ? "revoked" : leadConsent ?? (customerId ? smsConsent.get(customerId) : undefined) ?? "unknown",
      hasEmail: Boolean(l.email || c?.email),
    });
    const { decision, fitted } = await fit(db, d, { customerId, name: lc.name, job: null, link: null, messages: msgs, past: lc.past });
    if (fitted) run.aiFitted++;
    await save(db, { caseKind: "lead", caseId: id, customerId, name: lc.name, decision, status: "shadow" });
    run.decided++;
  }
  return run;
}

export interface CloserDecisionRow {
  id: string;
  case_kind: string;
  case_id: string;
  person_name: string | null;
  step_key: string;
  action: string;
  stage: string;
  channel: string | null;
  subject: string | null;
  message: string | null;
  reply_kind: string | null;
  for_team: string | null;
  reason: string | null;
  status: string;
  created_at: string;
}

export async function listCloserDecisions(db: Db, organizationId: string, limit = 80): Promise<CloserDecisionRow[]> {
  const { data, error } = await db
    .from("closer_decisions")
    .select("id, case_kind, case_id, person_name, step_key, action, stage, channel, subject, message, reply_kind, for_team, reason, status, created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    log.warn("closer.list-failed", { error: error.message });
    return [];
  }
  return (data ?? []) as CloserDecisionRow[];
}
