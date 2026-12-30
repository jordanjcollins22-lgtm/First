import type { SupabaseClient } from "@supabase/supabase-js";

import {
  answerBrief,
  answerSystemPrompt,
  readAnswer,
  ruleAnswer,
  standingAnswer,
  transcriptText,
  type AnswerSource,
  type ProposalAnswer,
  type ReadAnswer,
} from "@/lib/closer/proposal-answer";
import { readMessages } from "@/lib/data/auto-reply";
import { env } from "@/lib/env";
import { JS_ORG_ID } from "@/lib/ghl/capture";
import { conversationIdForContact, getCallTranscription, getConversationMessages } from "@/lib/ghl/client";
import { askGeminiJson, isGeminiConfigured } from "@/lib/gemini-text";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Records each sent proposal's yes or no, with the reason and where it came
 * from, so the account manager doesn't have to type it (Jordan, Dec 30).
 *
 * Every 15 minutes, for every proposal still waiting on an answer (and ones
 * answered on the proposal page in the last week):
 * - the proposal page itself: accepted / declined, with their note;
 * - every text and email the client sent us since it went out;
 * - every phone call since (either direction) that has a transcript.
 * Each source is read once (rules first, then the AI) and saved in
 * proposal_answers. Unclear = "no_answer". Recording only: the proposal's
 * status is not changed and nothing is sent. The account manager's Do now
 * shows the answer, ready to save with one tap.
 */

type Db = SupabaseClient;
const DAY = 24 * 3600_000;

export interface AnswerRun {
  proposals: number;
  read: number;
  yes: number;
  no: number;
}

interface ProposalRow {
  id: string;
  status: string;
  sent_at: string | null;
  created_at: string;
  responded_at: string | null;
  client_response_note: string | null;
  office_declined_by: string | null;
  closed_by: string | null;
  job: { name: string | null; cancelled_at: string | null; property: { customer_id: string | null } | null } | null;
}

interface Source {
  kind: AnswerSource;
  id: string;
  at: Date;
  text: string;
}

async function read(job: string, sentAt: Date, s: Source): Promise<{ r: ReadAnswer; by: "rules" | "ai" } | null> {
  if (s.kind !== "call") {
    const r = ruleAnswer(s.text);
    if (r) return { r, by: "rules" };
  }
  if (!isGeminiConfigured()) return null;
  try {
    const raw = await askGeminiJson(answerSystemPrompt(), answerBrief({ job, sentAt, source: s.kind, at: s.at, text: s.text }), { timeoutMs: 20_000, maxOutputTokens: 800 });
    const r = readAnswer(raw);
    return r ? { r, by: "ai" } : null;
  } catch (error) {
    log.warn("proposal-answers.ai-failed", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function runProposalAnswers(now = new Date(), budgetMs = 45_000): Promise<AnswerRun> {
  const run: AnswerRun = { proposals: 0, read: 0, yes: 0, no: 0 };
  const started = Date.now();
  const db = createAdminClient() as unknown as Db;
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const { data, error } = await db
    .from("job_proposals")
    .select("id, status, sent_at, created_at, responded_at, client_response_note, office_declined_by, closed_by, job:jobs!inner(name, cancelled_at, property:properties!inner(customer_id))")
    .eq("organization_id", JS_ORG_ID)
    .or(`status.eq.sent,and(status.in.(accepted,declined),responded_at.gte.${weekAgo})`)
    .not("sent_at", "is", null)
    .limit(300);
  if (error) {
    log.warn("proposal-answers.read-failed", { error: error.message });
    return run;
  }
  const proposals = ((data ?? []) as unknown as ProposalRow[]).filter((p) => p.job?.property?.customer_id && !p.job.cancelled_at);
  if (!proposals.length) return run;

  const { data: seenData, error: seenError } = await db.from("proposal_answers").select("proposal_id, source_id").in("proposal_id", proposals.map((p) => p.id));
  if (seenError) {
    // The table isn't there until migration 0415 is pasted.
    log.warn("proposal-answers.table-missing", { error: seenError.message });
    return run;
  }
  const seen = new Set(((seenData ?? []) as { proposal_id: string; source_id: string }[]).map((r) => `${r.proposal_id}:${r.source_id}`));

  const customerIds = [...new Set(proposals.map((p) => p.job!.property!.customer_id!))];
  const { data: custData } = await db.from("customers").select("id, ghl_contact_id").in("id", customerIds);
  const ghlOf = new Map(((custData ?? []) as { id: string; ghl_contact_id: string | null }[]).map((c) => [c.id, c.ghl_contact_id]));
  const { data: emailData } = await db
    .from("ghl_inbound_messages")
    .select("id, customer_id, channel, body, received_at")
    .in("customer_id", customerIds)
    .ilike("channel", "email")
    .gte("received_at", new Date(now.getTime() - 120 * DAY).toISOString())
    .limit(2000);
  const emails = (emailData ?? []) as { id: string; customer_id: string; body: string | null; received_at: string }[];

  // Newest proposals first: they're the ones most likely to have an answer.
  proposals.sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
  for (const p of proposals) {
    if (Date.now() - started > budgetMs) break;
    run.proposals++;
    const customerId = p.job!.property!.customer_id!;
    const sentAt = new Date(p.sent_at ?? p.created_at);
    const job = p.job?.name ?? "the proposal";
    const sources: Source[] = [];

    // The client's own tap on the proposal page (not the office's close).
    if ((p.status === "accepted" || p.status === "declined") && !p.office_declined_by && !p.closed_by && p.responded_at) {
      sources.push({ kind: "proposal_page", id: `page:${p.status}`, at: new Date(p.responded_at), text: p.status });
    }
    for (const e of emails) {
      if (e.customer_id === customerId && new Date(e.received_at) > sentAt && e.body?.trim()) sources.push({ kind: "email", id: `inbox:${e.id}`, at: new Date(e.received_at), text: e.body });
    }
    const contactId = ghlOf.get(customerId);
    if (contactId && env.ghlApiKey) {
      try {
        const conv = await conversationIdForContact(contactId);
        const msgs = conv ? readMessages(await getConversationMessages(conv, 60)) : [];
        for (const m of msgs) {
          if (!m.id || new Date(m.at) <= sentAt) continue;
          if (m.isCall) {
            if (seen.has(`${p.id}:call:${m.id}`)) continue;
            if (/^(no-answer|busy|voicemail|missed|failed|canceled)$/i.test(m.status)) continue;
            const text = transcriptText(await getCallTranscription(m.id));
            if (text) sources.push({ kind: "call", id: `call:${m.id}`, at: new Date(m.at), text });
          } else if (m.direction === "inbound" && m.body !== "(photo)") {
            sources.push({ kind: "text", id: `msg:${m.id}`, at: new Date(m.at), text: m.body });
          }
        }
      } catch (err) {
        log.warn("proposal-answers.ghl-failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }

    for (const s of sources.sort((a, b) => a.at.getTime() - b.at.getTime())) {
      if (seen.has(`${p.id}:${s.id}`) || Date.now() - started > budgetMs) continue;
      const got =
        s.kind === "proposal_page"
          ? {
              r: {
                answer: (p.status === "accepted" ? "yes" : "no") as ProposalAnswer,
                reason: p.client_response_note?.trim() || (p.status === "accepted" ? "Accepted on the proposal page." : "Declined on the proposal page, no reason given."),
                quote: p.client_response_note?.trim().slice(0, 240) ?? "",
              },
              by: "rules" as const,
            }
          : await read(job, sentAt, s);
      if (!got) continue; // AI unavailable: try again next run.
      const { error: insError } = await db.from("proposal_answers").insert({
        organization_id: JS_ORG_ID,
        proposal_id: p.id,
        customer_id: customerId,
        answer: got.r.answer,
        reason: got.r.reason || null,
        quote: got.r.quote || null,
        source_kind: s.kind,
        source_id: s.id,
        source_at: s.at.toISOString(),
        read_by: got.by,
      });
      if (insError && insError.code !== "23505") log.warn("proposal-answers.save-failed", { error: insError.message });
      seen.add(`${p.id}:${s.id}`);
      run.read++;
      if (got.r.answer === "yes") run.yes++;
      if (got.r.answer === "no") run.no++;
    }
  }
  return run;
}

export interface HeardAnswer {
  outcome: "won" | "lost";
  reason: string;
  quote: string | null;
  sourceKind: AnswerSource;
  sourceAt: string;
}

/** The standing yes or no for each proposal, for the account manager's Do now. */
export async function heardAnswers(db: Db, proposalIds: string[]): Promise<Map<string, HeardAnswer>> {
  const out = new Map<string, HeardAnswer>();
  if (!proposalIds.length) return out;
  const { data, error } = await db
    .from("proposal_answers")
    .select("proposal_id, answer, reason, quote, source_kind, source_at")
    .in("proposal_id", proposalIds);
  if (error) return out;
  const by = new Map<string, { proposal_id: string; answer: ProposalAnswer; reason: string | null; quote: string | null; source_kind: AnswerSource; source_at: string }[]>();
  for (const r of (data ?? []) as { proposal_id: string; answer: ProposalAnswer; reason: string | null; quote: string | null; source_kind: AnswerSource; source_at: string }[]) {
    by.set(r.proposal_id, [...(by.get(r.proposal_id) ?? []), r]);
  }
  for (const [id, rows] of by) {
    const s = standingAnswer(rows);
    if (s) out.set(id, { outcome: s.answer === "yes" ? "won" : "lost", reason: s.reason ?? "", quote: s.quote, sourceKind: s.source_kind, sourceAt: s.source_at });
  }
  return out;
}
