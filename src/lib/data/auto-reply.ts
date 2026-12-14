import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { inboundIntent } from "@/lib/client-consent";
import {
  conversationIdForContact,
  getContactRaw,
  getConversationMessages,
  sendSmsMessage,
} from "@/lib/ghl/client";
import { channelName } from "@/lib/ghl/inbox";
import { askGeminiJson, isGeminiConfigured } from "@/lib/gemini-text";
import { ghlContactUrl, isNegativeReply } from "@/lib/lead-quote";
import {
  autoReplyBrief,
  autoReplyMode,
  autoReplySystemPrompt,
  firstNameOf,
  holdingReply,
  isAckOnly,
  isNight,
  newLeadText,
  readAutoReply,
  looksLikeAsk,
  replyProblem,
  staffAlertText,
  type AutoReplyFacts,
} from "@/lib/auto-reply";

/**
 * Answers every client text within about two minutes (Jordan, Dec 7), and
 * texts Jace and Jordan whenever a person has to step in, again at five
 * minutes if nobody has.
 *
 * Runs from the every-minute HighLevel sweep (api/cron/ghl-inbox-sweep),
 * after the messages are captured. Works on ghl_inbound_messages rows the
 * capture saved: a person's texts from the last 20 minutes are answered
 * together once they've stopped typing for 40 seconds.
 *
 * Who is left alone: the team, Facebook ad leads (their own autopilot
 * answers them), anyone who said stop or no, contacts marked do-not-contact
 * or no-outreach in HighLevel, and anyone a person (or a HighLevel
 * workflow) already answered.
 */

// ghl_inbound_messages' auto-reply columns are newer than the generated types.
export type Db = SupabaseClient;

const JS_ORG_ID = "00000000-0000-0000-0000-000000000001";

/** Jace Burgess and Jordan Collins, as HighLevel contacts texted from the business line. */
const DEFAULT_STAFF = ["Wfx8jJRDyF1WNk0DKtZa", "Pjtkpdry05FTM7EUr2Qb"];

export function staffContacts(): string[] {
  const set = (process.env.STAFF_ALERT_GHL_CONTACT_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return set.length > 0 ? set : DEFAULT_STAFF;
}

/** Texts Jace and Jordan from the business line. Returns how many it reached. */
export async function textStaff(body: string): Promise<number> {
  let sent = 0;
  for (const id of staffContacts()) {
    try {
      await sendSmsMessage(id, body);
      sent += 1;
    } catch (error) {
      log.error("auto-reply.staff-text-failed", error);
    }
  }
  return sent;
}

const LOOK_BACK_MINUTES = 20;
const QUIET_SECONDS = 40;
/** At most this many full AI answers to one person a day; after that a person takes over. */
const MAX_ANSWERS_PER_DAY = 6;
/** One "we got it" a person per this long. */
const HOLD_AGAIN_MINUTES = 180;
const RETEXT_AFTER_MINUTES = 5;

type Row = {
  id: string;
  contact_id: string | null;
  conversation_id: string | null;
  customer_id: string | null;
  contact_name: string | null;
  channel: string;
  body: string;
  received_at: string;
  ghl_message_id: string | null;
};

export type Msg = {
  id: string | null;
  direction: "inbound" | "outbound";
  body: string;
  at: string;
  status: string;
  isCall: boolean;
};

/**
 * A reply from a person: an outbound text or call that went through. Not a
 * text that failed (a landline), and not HighLevel's own "we missed your
 * call" text-back, which answers nobody's question.
 */
function isRealReply(m: Msg): boolean {
  if (m.direction !== "outbound") return false;
  if (/^(failed|undelivered|no-answer|busy|canceled)$/i.test(m.status))
    return false;
  return !/we missed your call/i.test(m.body);
}

const MISSED = /^(no-answer|busy|voicemail|missed|failed|canceled)$/i;

export function readMessages(payload: unknown): Msg[] {
  const p = (payload ?? {}) as Record<string, unknown>;
  const nested = (p.messages ?? {}) as Record<string, unknown>;
  const list = (
    Array.isArray(p.messages)
      ? p.messages
      : Array.isArray(nested.messages)
        ? nested.messages
        : []
  ) as Record<string, unknown>[];
  const out: Msg[] = [];
  for (const m of list) {
    const kind = String(m.messageType ?? m.type ?? "");
    if (/ACTIVITY|NO_SHOW/i.test(kind)) continue;
    const direction =
      String(m.direction ?? "").toLowerCase() === "inbound"
        ? "inbound"
        : "outbound";
    const body =
      typeof m.body === "string" && m.body.trim()
        ? m.body.trim()
        : Array.isArray(m.attachments) && m.attachments.length
          ? "(photo)"
          : channelName(kind) === "Call"
            ? "(phone call)"
            : "";
    if (!body) continue;
    const at =
      typeof m.dateAdded === "string"
        ? m.dateAdded
        : new Date(Number(m.dateAdded) || 0).toISOString();
    const call = (m.meta as { call?: { status?: string } } | undefined)?.call;
    const status = String(call?.status ?? m.status ?? "");
    out.push({
      id: typeof m.id === "string" ? m.id : null,
      direction,
      body,
      at,
      status,
      isCall: channelName(kind) === "Call" || Boolean(call),
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export async function clientFacts(
  db: Db,
  customerId: string | null,
): Promise<{ lines: string[]; name: string | null }> {
  if (!customerId) return { lines: [], name: null };
  const { data: customer } = await db
    .from("customers")
    .select("name, do_not_contact")
    .eq("id", customerId)
    .maybeSingle();
  const c = customer as {
    name: string | null;
    do_not_contact: boolean | null;
  } | null;
  const { data: props } = await db
    .from("properties")
    .select("id, address")
    .eq("customer_id", customerId);
  const properties = (props ?? []) as { id: string; address: string | null }[];
  const lines: string[] = [];
  if (properties.length)
    lines.push(
      `Address on file: ${properties
        .map((p) => p.address)
        .filter(Boolean)
        .join("; ")}`,
    );
  if (properties.length) {
    const { data: jobs } = await db
      .from("jobs")
      .select(
        "id, name, status, evaluation_date, project_start_date, completed_at, is_test",
      )
      .in(
        "property_id",
        properties.map((p) => p.id),
      )
      .order("created_at", { ascending: false })
      .limit(6);
    const list = (
      (jobs ?? []) as {
        id: string;
        name: string | null;
        status: string;
        evaluation_date: string | null;
        project_start_date: string | null;
        completed_at: string | null;
        is_test: boolean | null;
      }[]
    ).filter((j) => !j.is_test);
    const { data: proposals } = list.length
      ? await db
          .from("job_proposals")
          .select("job_id, token, status, total_cost, paid_at, sent_at")
          .in(
            "job_id",
            list.map((j) => j.id),
          )
      : { data: [] };
    const byJob = new Map(
      (
        (proposals ?? []) as {
          job_id: string;
          token: string;
          status: string;
          total_cost: number | null;
          paid_at: string | null;
          sent_at: string | null;
        }[]
      ).map((p) => [p.job_id, p]),
    );
    const day = (iso: string) =>
      new Date(iso).toLocaleString("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    for (const j of list) {
      const parts = [`Job "${j.name ?? "job"}" status ${j.status}`];
      if (j.evaluation_date)
        parts.push(`evaluation visit ${day(j.evaluation_date)}`);
      if (j.project_start_date)
        parts.push(
          `crew day ${new Date(`${j.project_start_date.slice(0, 10)}T12:00:00Z`).toDateString()}`,
        );
      else if (j.status === "approved") parts.push("crew day not set yet");
      if (j.completed_at) parts.push(`finished ${j.completed_at.slice(0, 10)}`);
      const p = byJob.get(j.id);
      if (p && p.sent_at) {
        parts.push(
          `proposal ${p.status}${p.total_cost != null ? ` $${Math.round(Number(p.total_cost)).toLocaleString("en-US")}` : ""}${p.paid_at ? " (paid)" : ""}`,
        );
        parts.push(
          `proposal link https://app.jslandscapingmd.com/proposal/${p.token}`,
        );
      }
      lines.push(parts.join(", "));
    }
  }
  if (c?.do_not_contact) lines.push("DO NOT CONTACT");
  return { lines, name: c?.name ?? null };
}

async function mark(db: Db, ids: string[], patch: Record<string, unknown>) {
  if (ids.length)
    await db.from("ghl_inbound_messages").update(patch).in("id", ids);
}

export interface AutoReplyRun {
  answered: number;
  held: number;
  skipped: number;
  waiting: number;
}

export async function runAutoReplies(
  now = new Date(),
  budgetMs = 30_000,
): Promise<AutoReplyRun> {
  const result: AutoReplyRun = { answered: 0, held: 0, skipped: 0, waiting: 0 };
  const mode = autoReplyMode();
  if (mode === "off" || !env.ghlApiKey) return result;
  const started = Date.now();
  const db = createAdminClient() as unknown as Db;
  const { data, error } = await db
    .from("ghl_inbound_messages")
    .select(
      "id, contact_id, conversation_id, customer_id, contact_name, channel, body, received_at, ghl_message_id",
    )
    .eq("organization_id", JS_ORG_ID)
    .is("auto_reply_status", null)
    .gte(
      "received_at",
      new Date(now.getTime() - LOOK_BACK_MINUTES * 60_000).toISOString(),
    )
    .order("received_at", { ascending: true })
    .limit(100);
  if (error) {
    // Before the SQL is pasted the columns don't exist: nothing to do yet.
    log.warn("auto-reply.read-failed", { error: error.message });
    return result;
  }
  const groups = new Map<string, Row[]>();
  for (const row of (data ?? []) as Row[]) {
    const key = row.contact_id ?? `row:${row.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  for (const rows of groups.values()) {
    if (Date.now() - started > budgetMs) break;
    const latest = rows[rows.length - 1];
    const ids = rows.map((r) => r.id);
    const sinceLatest =
      (now.getTime() - new Date(latest.received_at).getTime()) / 1000;
    const sinceFirst =
      (now.getTime() - new Date(rows[0].received_at).getTime()) / 1000;
    if (sinceLatest < QUIET_SECONDS && sinceFirst < 180) {
      result.waiting += 1;
      continue;
    }
    try {
      const outcome = await answerOne(db, rows, mode, now);
      if (outcome === "answered") result.answered += 1;
      else if (outcome === "held") result.held += 1;
      else result.skipped += 1;
    } catch (err) {
      log.error("auto-reply.failed", err, { contactId: latest.contact_id });
      // Leave it for the next minute once; after 5 minutes give up so it shows as needing a person.
      if (sinceFirst > 300)
        await mark(db, ids, {
          auto_reply_status: "failed",
          auto_reply_note:
            err instanceof Error ? err.message.slice(0, 300) : String(err),
        });
    }
  }
  if (result.answered + result.held + result.skipped > 0)
    log.info("auto-reply.run", { ...result });
  return result;
}

async function answerOne(
  db: Db,
  rows: Row[],
  mode: ReturnType<typeof autoReplyMode>,
  now: Date,
): Promise<"answered" | "held" | "skipped"> {
  const latest = rows[rows.length - 1];
  const ids = rows.map((r) => r.id);
  const contactId = latest.contact_id;
  const skip = async (status: string, note?: string) => {
    await mark(db, ids, {
      auto_reply_status: status,
      auto_reply_note: note ?? null,
    });
    return "skipped" as const;
  };
  if (!contactId) return skip("no_contact");
  const bodies = rows.map((r) => r.body);
  const who = latest.contact_name || "Someone";
  const link = ghlContactUrl(env.ghlLocationId, contactId);

  // Facebook ad leads are answered by their own autopilot (lib/data/ad-lead-autopilot.ts).
  const { data: adLead } = await db
    .from("ad_leads")
    .select("id")
    .eq("organization_id", JS_ORG_ID)
    .eq("ghl_contact_id", contactId)
    .limit(1);
  if (adLead?.length) return skip("ad_lead");

  if (bodies.some((b) => inboundIntent(b) === "stop")) return skip("stop");
  if (bodies.every((b) => isAckOnly(b) || inboundIntent(b) !== "message"))
    return skip("no_reply_needed");
  if (bodies.some((b) => isNegativeReply(b))) return skip("said_no");

  const channel = latest.channel;
  if (channel === "Email") return skip("email");
  if (channel === "Call") return missedCall(db, rows, now);
  if (channel !== "SMS") {
    // Facebook, Instagram, Google chat: the app can't answer there yet, so a person is texted now.
    await mark(db, ids, {
      auto_reply_status: "held",
      auto_reply_note: `${channel}: needs a person`,
    });
    if (!isNight(now)) {
      const sent = await textStaff(
        staffAlertText({
          who,
          said: bodies.join(" / "),
          weReplied: null,
          forTeam: `Answer on ${channel.replace("_", " ")}`,
          link,
        }),
      );
      if (sent)
        await mark(db, [latest.id], { staff_texted_at: now.toISOString() });
    }
    return "held";
  }

  const contact = await getContactRaw(contactId).catch(() => null);
  const tags = ((contact?.tags as string[] | undefined) ?? []).map((t) =>
    String(t).toLowerCase(),
  );
  if (
    tags.includes("no-outreach") ||
    tags.includes("no-speed-to-lead") ||
    contact?.dnd === true
  )
    return skip("do_not_contact");

  // Already answered by a person or a HighLevel workflow since they wrote: leave it.
  const conversation = latest.conversation_id
    ? readMessages(
        await getConversationMessages(latest.conversation_id, 25).catch(
          () => null,
        ),
      )
    : [];
  if (conversation.some((m) => isRealReply(m) && m.at > rows[0].received_at))
    return skip("human_replied");

  const facts = await clientFacts(db, latest.customer_id);
  if (facts.lines.includes("DO NOT CONTACT")) return skip("do_not_contact");
  const name = facts.name ?? latest.contact_name;
  const dateAdded =
    typeof contact?.dateAdded === "string" ? Date.parse(contact.dateAdded) : 0;
  const newContact =
    !latest.customer_id &&
    (!dateAdded || now.getTime() - dateAdded < 3 * 86_400_000);
  const firstName = firstNameOf(name);

  const { data: earlier } = await db
    .from("ghl_inbound_messages")
    .select("auto_reply_status, auto_replied_at")
    .eq("organization_id", JS_ORG_ID)
    .eq("contact_id", contactId)
    .in("auto_reply_status", ["answered", "held"])
    .gte(
      "auto_replied_at",
      new Date(now.getTime() - 24 * 3600_000).toISOString(),
    );
  const prior = (earlier ?? []) as {
    auto_reply_status: string;
    auto_replied_at: string;
  }[];
  const answersToday = prior.filter(
    (p) => p.auto_reply_status === "answered",
  ).length;
  const heldLately = prior.some(
    (p) =>
      p.auto_reply_status === "held" &&
      now.getTime() - Date.parse(p.auto_replied_at) <
        HOLD_AGAIN_MINUTES * 60_000,
  );

  let reply: string | null = null;
  let held = true;
  // Only a question or request gets "we'll get back to you"; a closing, a no or an FYI gets nothing.
  let wantsHolding = looksLikeAsk(bodies);
  let forTeam: string | null = null;
  let note = "";

  if (
    mode !== "hold" &&
    answersToday < MAX_ANSWERS_PER_DAY &&
    isGeminiConfigured()
  ) {
    const brief: AutoReplyFacts = {
      name,
      newContact,
      clientFacts: facts.lines,
      history: conversation
        .filter((m) => m.at < rows[0].received_at)
        .slice(-12)
        .map((m) => ({
          from: m.direction === "inbound" ? "client" : "us",
          body: m.body.slice(0, 400),
          at: m.at,
        })),
      latest: bodies,
    };
    try {
      const raw = await askGeminiJson(
        autoReplySystemPrompt(mode),
        autoReplyBrief(brief),
        { maxOutputTokens: 4000 },
      );
      const answer = readAutoReply(raw);
      if (!answer) {
        note = "AI answer unreadable";
        log.warn("auto-reply.unreadable", {
          contactId,
          raw: raw.slice(0, 500),
        });
      } else if (answer.action === "none") {
        return skip("no_reply_needed", answer.topic);
      } else {
        forTeam = answer.forTeam || null;
        note = answer.topic;
        wantsHolding = answer.action !== "team";
        if (answer.action === "team")
          note = `${answer.topic}; no reply sent (closing/FYI)`;
        if (answer.action === "answer") {
          const problem = replyProblem(answer.reply, facts.lines.join("\n"));
          if (problem) note = `${answer.topic}; held: ${problem}`;
          else {
            reply = answer.reply;
            held = false;
          }
        }
      }
    } catch (err) {
      note = `AI failed: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`;
    }
  } else if (answersToday >= MAX_ANSWERS_PER_DAY) {
    note = "daily answer limit reached";
  }

  const midConversation = conversation.some(
    (m) => isRealReply(m) && now.getTime() - Date.parse(m.at) < 24 * 3600_000,
  );
  if (held && wantsHolding && !heldLately)
    reply = holdingReply({ firstName, newContact, now, midConversation });
  const sentId = reply ? await sendSmsMessage(contactId, reply) : null;
  await mark(db, ids, {
    auto_reply_status: held ? "held" : "answered",
    auto_reply_note:
      [note, forTeam].filter(Boolean).join(" | ").slice(0, 500) || null,
  });
  await mark(db, [latest.id], {
    auto_reply_text: reply,
    auto_reply_message_id: sentId,
    auto_replied_at: now.toISOString(),
  });

  // Tell the team: always when a person is needed; for a brand-new lead even when it was answered.
  if (!isNight(now) && (held || newContact)) {
    const text = held
      ? staffAlertText({
          who,
          said: bodies.join(" / "),
          weReplied: reply,
          forTeam,
          link,
        })
      : newLeadText({
          who,
          said: bodies.join(" / "),
          weReplied: reply ?? "",
          link,
        });
    const sent = await textStaff(text);
    if (sent && held)
      await mark(db, [latest.id], { staff_texted_at: now.toISOString() });
  }
  return held ? "held" : "answered";
}

/**
 * A call nobody picked up: the team is texted to call back (HighLevel's own
 * "we missed your call" text can't reach a landline, and answers nothing),
 * and again at 5 minutes if nobody has. An answered call needs nothing.
 */
async function missedCall(
  db: Db,
  rows: Row[],
  now: Date,
): Promise<"held" | "skipped"> {
  const latest = rows[rows.length - 1];
  const ids = rows.map((r) => r.id);
  const conversation = latest.conversation_id
    ? readMessages(
        await getConversationMessages(latest.conversation_id, 15).catch(
          () => null,
        ),
      )
    : [];
  const call = conversation.find((m) => m.id === latest.ghl_message_id);
  if (!call || !MISSED.test(call.status)) {
    await mark(db, ids, {
      auto_reply_status: "call",
      auto_reply_note: call?.status || null,
    });
    return "skipped";
  }
  if (conversation.some((m) => isRealReply(m) && m.at > latest.received_at)) {
    await mark(db, ids, {
      auto_reply_status: "call",
      auto_reply_note: "missed, already called or texted back",
    });
    return "skipped";
  }
  await mark(db, ids, {
    auto_reply_status: "held",
    auto_reply_note: "missed call | Call them back",
  });
  await mark(db, [latest.id], { auto_replied_at: now.toISOString() });
  if (!isNight(now) && latest.contact_id) {
    const sent = await textStaff(
      staffAlertText({
        who: latest.contact_name || "Someone",
        said: "(missed phone call)",
        weReplied: null,
        forTeam: "Call them back",
        link: ghlContactUrl(env.ghlLocationId, latest.contact_id),
      }),
    );
    if (sent)
      await mark(db, [latest.id], { staff_texted_at: now.toISOString() });
  }
  return "held";
}

/**
 * The 5-minute rule for the team: a message that needs a person and still
 * has no answer from one is texted to Jace and Jordan again, once. Held
 * overnight, the first text goes at 7 AM.
 */
export async function runStaffRetexts(now = new Date()): Promise<number> {
  if (isNight(now) || !env.ghlApiKey) return 0;
  const db = createAdminClient() as unknown as Db;
  const { data, error } = await db
    .from("ghl_inbound_messages")
    .select(
      "id, contact_id, conversation_id, contact_name, body, received_at, auto_reply_text, auto_reply_message_id, auto_replied_at, auto_reply_note, staff_texted_at, staff_retexted_at",
    )
    .eq("organization_id", JS_ORG_ID)
    .eq("auto_reply_status", "held")
    .is("human_replied_at", null)
    .not("auto_replied_at", "is", null)
    .gte("received_at", new Date(now.getTime() - 18 * 3600_000).toISOString())
    .order("received_at", { ascending: false })
    .limit(30);
  if (error) return 0;
  type Held = {
    id: string;
    contact_id: string | null;
    conversation_id: string | null;
    contact_name: string | null;
    body: string;
    received_at: string;
    auto_reply_text: string | null;
    auto_reply_message_id: string | null;
    auto_replied_at: string;
    auto_reply_note: string | null;
    staff_texted_at: string | null;
    staff_retexted_at: string | null;
  };
  const seen = new Set<string>();
  let sent = 0;
  for (const row of (data ?? []) as Held[]) {
    if (!row.contact_id || seen.has(row.contact_id)) continue;
    seen.add(row.contact_id);
    const firstAlert = !row.staff_texted_at;
    if (
      !firstAlert &&
      now.getTime() - Date.parse(row.staff_texted_at!) <
        RETEXT_AFTER_MINUTES * 60_000
    )
      continue;

    // A website lead's conversation may only exist once somebody texts them.
    const conversationId =
      row.conversation_id ??
      (await conversationIdForContact(row.contact_id).catch(() => null));
    const conversation = conversationId
      ? readMessages(
          await getConversationMessages(conversationId, 15).catch(() => null),
        )
      : [];
    const answered = conversation.some(
      (m) =>
        isRealReply(m) &&
        m.at > row.received_at &&
        m.id !== row.auto_reply_message_id,
    );
    if (answered) {
      await db
        .from("ghl_inbound_messages")
        .update({ human_replied_at: now.toISOString() })
        .eq("contact_id", row.contact_id)
        .eq("auto_reply_status", "held")
        .is("human_replied_at", null);
      continue;
    }
    // Texted twice already: it stays on the To do page until somebody answers.
    if (row.staff_retexted_at) continue;
    const forTeam = row.auto_reply_note?.split(" | ")[1] ?? null;
    const text = staffAlertText({
      who: row.contact_name || "Someone",
      said: row.body,
      weReplied: firstAlert ? row.auto_reply_text : null,
      forTeam,
      link: ghlContactUrl(env.ghlLocationId, row.contact_id),
      again: !firstAlert,
    });
    if ((await textStaff(text)) > 0) {
      sent += 1;
      await db
        .from("ghl_inbound_messages")
        .update(
          firstAlert
            ? { staff_texted_at: now.toISOString() }
            : { staff_retexted_at: now.toISOString() },
        )
        .eq("id", row.id);
    }
  }
  return sent;
}

/**
 * Puts a website lead on the 5-minute watch: a "held" row the re-text loop
 * (runStaffRetexts) reads, so Jace and Jordan are texted again at 5 minutes
 * until somebody calls or texts the person. Keyed on `key`, so the same lead
 * is watched once. Returns false when it was already being watched.
 */
export async function watchLead(input: {
  key: string;
  organizationId: string;
  contactId: string;
  name: string;
  phone: string | null;
  customerId: string | null;
  said: string;
  ourTextId: string | null;
  staffTexted: boolean;
  now?: Date;
}): Promise<boolean> {
  const db = createAdminClient() as unknown as Db;
  const now = (input.now ?? new Date()).toISOString();
  const conversationId = await conversationIdForContact(input.contactId).catch(
    () => null,
  );
  const { data, error } = await db
    .from("ghl_inbound_messages")
    .upsert(
      {
        organization_id: input.organizationId,
        ghl_message_id: input.key,
        conversation_id: conversationId,
        contact_id: input.contactId,
        phone: input.phone,
        contact_name: input.name,
        channel: "Lead",
        body: input.said,
        received_at: now,
        captured_via: "webhook",
        customer_id: input.customerId,
        auto_reply_status: "held",
        auto_reply_note: "website lead | Call or text them",
        auto_reply_message_id: input.ourTextId,
        auto_replied_at: now,
        staff_texted_at: input.staffTexted ? now : null,
      },
      { onConflict: "ghl_message_id", ignoreDuplicates: true },
    )
    .select("id");
  if (error)
    log.warn("auto-reply.watch-failed", {
      key: input.key,
      error: error.message,
    });
  return Boolean(data?.length);
}
