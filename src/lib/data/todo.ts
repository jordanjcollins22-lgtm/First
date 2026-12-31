import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { ghlContactUrl } from "@/lib/lead-quote";
import { searchRecentConversations } from "@/lib/ghl/client";
import { parseConversation } from "@/lib/ghl/inbox";
import { staffContacts } from "@/lib/data/auto-reply";
import { leadStage } from "@/lib/auto-reply";
import { recentlyPaidCustomerIds } from "@/lib/data/paid-clients";

/**
 * Everything that needs doing, on one page (Jordan, Dec 7: "we really don't
 * have a view of what jobs we need to do, what estimates we need to do, who
 * we've done but haven't reached out to").
 *
 * Four lists, most urgent first in each:
 * - Replies: people who wrote in and still need a person to answer.
 * - Estimates: leads waiting on a visit or a price.
 * - Jobs: sold work, the ones with no crew day first.
 * - Follow-ups: proposals sent with no answer, and finished jobs nobody
 *   has gone back to.
 */

type Db = SupabaseClient;

export interface TodoItem {
  key: string;
  who: string;
  what: string;
  when: string;
  href: string;
  urgent: boolean;
}

export interface TodoLists {
  replies: TodoItem[];
  estimates: TodoItem[];
  jobs: TodoItem[];
  quoted: TodoItem[];
  finished: TodoItem[];
  notes: string[];
}

const DAY = 86_400_000;

function ago(iso: string | null, now: Date): string {
  if (!iso) return "";
  const ms = now.getTime() - Date.parse(iso);
  if (ms < 3600_000) return `${Math.max(1, Math.round(ms / 60_000))} min ago`;
  if (ms < DAY) return `${Math.round(ms / 3600_000)} h ago`;
  return `${Math.round(ms / DAY)} days ago`;
}

function shortDay(iso: string): string {
  return new Date(
    iso.length === 10 ? `${iso}T12:00:00Z` : iso,
  ).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

type JobRow = {
  id: string;
  name: string | null;
  status: string;
  created_at: string;
  evaluation_date: string | null;
  project_start_date: string | null;
  completed_at: string | null;
  five_star_review: boolean | null;
  properties: {
    address: string | null;
    customers: { id: string; name: string | null; phone: string | null } | null;
  } | null;
};

export async function loadTodo(
  organizationId: string,
  now = new Date(),
): Promise<TodoLists> {
  const db = createAdminClient() as unknown as Db;
  const lists: TodoLists = {
    replies: [],
    estimates: [],
    jobs: [],
    quoted: [],
    finished: [],
    notes: [],
  };

  // 1. Replies a person still owes.
  const since = new Date(now.getTime() - 3 * DAY).toISOString();
  const withStatus = await db
    .from("ghl_inbound_messages")
    .select(
      "id, contact_id, contact_name, channel, body, received_at, auto_reply_status, auto_reply_text, auto_reply_note, human_replied_at",
    )
    .eq("organization_id", organizationId)
    .gte("received_at", since)
    .order("received_at", { ascending: false })
    .limit(400);
  type Msg = {
    id: string;
    contact_id: string | null;
    contact_name: string | null;
    channel: string;
    body: string;
    received_at: string;
    auto_reply_status?: string | null;
    auto_reply_text?: string | null;
    auto_reply_note?: string | null;
    human_replied_at?: string | null;
  };
  let messages: Msg[] = [];
  if (withStatus.error) {
    lists.notes.push(
      "Auto-reply isn't switched on yet (the SQL hasn't been pasted), so Replies shows everyone who wrote in the last 3 days.",
    );
    const plain = await db
      .from("ghl_inbound_messages")
      .select("id, contact_id, contact_name, channel, body, received_at")
      .eq("organization_id", organizationId)
      .gte("received_at", since)
      .order("received_at", { ascending: false })
      .limit(400);
    messages = (plain.data ?? []) as Msg[];
  } else {
    messages = (withStatus.data ?? []) as Msg[];
  }
  // HighLevel's own answer to "who is waiting": conversations whose last
  // message is from them. Covers everything, even from before auto-reply.
  const waitingOnUs = new Map<string, string>();
  let ghlRead = false;
  if (env.ghlApiKey && env.ghlLocationId) {
    try {
      for (const raw of await searchRecentConversations(100)) {
        const c = parseConversation(raw);
        if (
          c?.contactId &&
          c.lastDirection === "inbound" &&
          c.lastMessageAt &&
          Date.parse(c.lastMessageAt) > now.getTime() - 3 * DAY
        )
          waitingOnUs.set(c.contactId, c.lastMessageAt);
      }
      ghlRead = true;
    } catch {
      lists.notes.push(
        "Couldn't read HighLevel just now, so Replies may be missing people.",
      );
    }
  }
  const team = new Set(staffContacts());

  const seen = new Set<string>();
  for (const m of messages) {
    const who = m.contact_id ?? m.id;
    if (seen.has(who)) continue;
    seen.add(who);
    // Website leads are on the Estimates list, with where they stopped.
    if (m.channel === "Booking" || m.channel === "Lead") continue;
    // Only the latest message of each person decides.
    const status = m.auto_reply_status ?? null;
    const held =
      (status === "held" || status === "failed") && !m.human_replied_at;
    const unprocessed =
      status === null && now.getTime() - Date.parse(m.received_at) > 5 * 60_000;
    const lastIsTheirs = Boolean(m.contact_id && waitingOnUs.has(m.contact_id));
    const quiet =
      status === "no_reply_needed" ||
      status === "stop" ||
      status === "said_no" ||
      status === "do_not_contact";
    if (!held && !(lastIsTheirs && !quiet) && !(unprocessed && !ghlRead))
      continue;
    if (m.contact_id && team.has(m.contact_id)) continue;
    const note = m.auto_reply_note?.split(" | ")[1] ?? null;
    lists.replies.push({
      key: m.id,
      who: m.contact_name || "Unknown",
      what: `"${m.body.slice(0, 140)}"${note ? ` · To do: ${note}` : ""}${m.auto_reply_text ? " · We sent a holding reply" : ""}${m.channel !== "SMS" ? ` · on ${m.channel.replace("_", " ")}` : ""}`,
      when: ago(m.received_at, now),
      href: m.contact_id ? ghlContactUrl(env.ghlLocationId, m.contact_id) : "#",
      urgent: now.getTime() - Date.parse(m.received_at) > 5 * 60_000,
    });
  }

  // 2-5. Jobs.
  const { data: jobData } = await db
    .from("jobs")
    .select(
      "id, name, status, created_at, evaluation_date, project_start_date, completed_at, five_star_review, properties(address, customers(id, name, phone))",
    )
    .eq("is_test", false)
    .in("status", [
      "estimating",
      "quoted",
      "approved",
      "scheduled",
      "in_progress",
      "completed",
    ])
    .gte("created_at", new Date(now.getTime() - 180 * DAY).toISOString())
    .limit(600);
  const jobs = ((jobData ?? []) as unknown as JobRow[]).filter(
    (j) => j.properties?.customers,
  );
  const name = (j: JobRow) => j.properties?.customers?.name || "Client";
  const href = (j: JobRow) => `/jobs/${j.id}`;

  const { data: propData } = await db
    .from("job_proposals")
    .select("job_id, status, total_cost, sent_at, responded_at, paid_at")
    .in(
      "job_id",
      jobs
        .filter((j) => j.status === "quoted" || j.status === "approved")
        .map((j) => j.id)
        .slice(0, 400),
    );
  type Prop = {
    job_id: string;
    status: string;
    total_cost: number | null;
    sent_at: string | null;
    responded_at: string | null;
    paid_at: string | null;
  };
  const latestProp = new Map<string, Prop>();
  for (const p of (propData ?? []) as Prop[]) {
    const had = latestProp.get(p.job_id);
    if (!had || (p.sent_at ?? "") > (had.sent_at ?? ""))
      latestProp.set(p.job_id, p);
  }

  // Where each instant-estimate lead stopped (Jordan, Dec 7: Nora never
  // marked the map; Seth saw $400 and never paid).
  const estimating = jobs
    .filter((j) => j.status === "estimating")
    .map((j) => j.id)
    .slice(0, 300);
  const [{ data: stepRows }, { data: estRows }] = await Promise.all([
    estimating.length
      ? db.from("funnel_events").select("job_id, step").in("job_id", estimating)
      : Promise.resolve({ data: [] }),
    estimating.length
      ? db
          .from("job_estimates")
          .select("job_id, total_cents, deposit_cents, paid_at")
          .in("job_id", estimating)
      : Promise.resolve({ data: [] }),
  ]);
  const stepsOf = new Map<string, string[]>();
  for (const r of (stepRows ?? []) as { job_id: string; step: string }[])
    stepsOf.set(r.job_id, [...(stepsOf.get(r.job_id) ?? []), r.step]);
  const estOf = new Map(
    (
      (estRows ?? []) as {
        job_id: string;
        total_cents: number | null;
        deposit_cents: number | null;
        paid_at: string | null;
      }[]
    ).map((e) => [e.job_id, e]),
  );

  const paidCustomers = await recentlyPaidCustomerIds(db as unknown as SupabaseClient, organizationId, now).catch(() => new Set<string>());

  for (const j of jobs) {
    if (j.status === "estimating") {
      const booked =
        j.evaluation_date &&
        Date.parse(j.evaluation_date) > now.getTime() - DAY;
      const steps = stepsOf.get(j.id) ?? [];
      const e = estOf.get(j.id);
      const stage = steps.includes("lead")
        ? leadStage({
            steps,
            totalCents: e?.total_cents ?? null,
            depositCents: e?.deposit_cents ?? null,
            paid: Boolean(e?.paid_at),
            visitBooked: Boolean(j.evaluation_date),
          })
        : null;
      const where = booked
        ? `visit ${shortDay(j.evaluation_date!)}`
        : stage && !stage.done
          ? `instant estimate: ${stage.words}`
          : stage?.words === "paid"
            ? "paid, needs a visit booked"
            : j.evaluation_date
              ? "visited, needs a price"
              : "no visit booked, needs a price or a visit";
      lists.estimates.push({
        key: j.id,
        who: name(j),
        what: `${j.name ?? "Estimate"} · ${where}`,
        when: `asked ${ago(j.created_at, now)}`,
        href: href(j),
        urgent: !booked,
      });
    } else if (
      j.status === "approved" ||
      j.status === "scheduled" ||
      j.status === "in_progress"
    ) {
      const p = latestProp.get(j.id);
      lists.jobs.push({
        key: j.id,
        who: name(j),
        what: `${j.name ?? "Job"} · ${j.project_start_date ? `crew day ${shortDay(j.project_start_date)}` : "NO CREW DAY YET"}${j.status === "in_progress" ? " · in progress" : ""}${p?.paid_at ? " · paid" : ""}`,
        when: j.project_start_date ?? "",
        href: href(j),
        urgent: !j.project_start_date,
      });
    } else if (j.status === "quoted") {
      const p = latestProp.get(j.id);
      if (!p?.sent_at || p.responded_at || p.paid_at) continue;
      // Paid or accepted on another proposal: not a lead to chase (Dec 8).
      if (j.properties?.customers?.id && paidCustomers.has(j.properties.customers.id)) continue;
      const days = (now.getTime() - Date.parse(p.sent_at)) / DAY;
      if (days < 2) continue;
      lists.quoted.push({
        key: j.id,
        who: name(j),
        what: `${j.name ?? "Proposal"}${p.total_cost != null ? ` · $${Math.round(Number(p.total_cost)).toLocaleString("en-US")}` : ""} · no answer`,
        when: `sent ${ago(p.sent_at, now)}`,
        href: href(j),
        urgent: days < 14,
      });
    } else if (
      j.status === "completed" &&
      j.completed_at &&
      now.getTime() - Date.parse(j.completed_at) < 60 * DAY &&
      !j.five_star_review
    ) {
      lists.finished.push({
        key: j.id,
        who: name(j),
        what: `${j.name ?? "Job"} · ask for a review and offer the next service`,
        when: `finished ${ago(j.completed_at, now)}`,
        href: href(j),
        urgent: false,
      });
    }
  }

  lists.estimates.sort((a, b) => Number(b.urgent) - Number(a.urgent));
  lists.jobs.sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) || a.when.localeCompare(b.when),
  );
  lists.quoted.sort((a, b) => Number(b.urgent) - Number(a.urgent));
  return lists;
}
