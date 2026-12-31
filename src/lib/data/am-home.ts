import { heardAnswers, type HeardAnswer } from "@/lib/data/proposal-answers";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";
import {
  invoicesDue,
  isMine,
  later,
  leadsToBook,
  waitingMessages,
  type ClientMessage,
  type DueInvoice,
  type LeadJob,
  type LeadToBook,
} from "@/lib/am-home";
import type { Profile } from "@/types/domain";

/**
 * What the account manager's two home screens read: the leads to ring and
 * book, the prices waiting on them, the client messages to answer, the
 * invoices out, their own clients and the issues on them.
 *
 * Read as whoever is signed in (row security applies), for the person being
 * shown, so Preview as draws exactly their day. Each list fails on its own:
 * a table that can't be read is an empty list and a log line, never a broken
 * screen.
 */

type Row = Record<string, unknown>;
// Joined selects over several tables by name; the generated types would need
// a branch per shape for no gain in a read-only summary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = any;

const str = (x: unknown) => (typeof x === "string" ? x : "");
const num = (x: unknown) => (typeof x === "number" ? x : Number(x ?? 0) || 0);
/** "12 Haystack Court, Forest Hill, MD 21050" → "12 Haystack Court, Forest Hill" */
export const shortAddress = (address: unknown) => {
  const parts = str(address)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length >= 2
    ? `${parts[0]}, ${parts[1]}`
    : parts[0] || "No address";
};

async function db(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

async function read(
  what: string,
  q: Promise<{ data: unknown; error: { message: string } | null }>,
): Promise<Row[]> {
  try {
    const { data, error } = await q;
    if (error) {
      log.warn("am_home.read_failed", { what, error: error.message });
      return [];
    }
    return (data ?? []) as Row[];
  } catch (err) {
    log.warn("am_home.read_failed", {
      what,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

const customerOf = (j: Row): Row =>
  (((j.property as Row | null)?.customer as Row | null) ?? {}) as Row;

/* ------------------------------------------------------------------ */
/* Sales                                                                */
/* ------------------------------------------------------------------ */

export interface ToApprove {
  proposalId: string;
  jobId: string;
  customerName: string;
  address: string;
  total: number;
  writtenAt: string;
}

/** A proposal the client has had and not answered. Each one needs a Yes or a No, and why. */
export interface OpenProposal {
  proposalId: string;
  jobId: string;
  customerName: string;
  jobName: string;
  total: number;
  sentAt: string | null;
  expiresAt: string | null;
  /** The yes or no we heard from the client (call, text, email), if any. */
  heard: HeardAnswer | null;
}

export interface AmSales {
  leads: LeadToBook[];
  toApprove: ToApprove[];
  open: OpenProposal[];
}

export async function loadAmSales(
  viewer: Profile,
  now: Date = new Date(),
): Promise<AmSales> {
  const sb = await db();
  const org = viewer.organization_id;
  const jobCols =
    "id,name,status,created_at,property_id,evaluation_date,evaluation_status,cancelled_at,declined_at,property:properties!inner(address,customer:customers!inner(id,name,phone,email,account_manager_id,do_not_contact,organization_id))";
  const [leadRows, proposalRows, openRows] = await Promise.all([
    read(
      "leads",
      (sb.from("jobs").select(jobCols) as Q)
        .eq("property.customer.organization_id", org)
        .eq("status", "estimating")
        .is("cancelled_at", null)
        .is("declined_at", null)
        .order("created_at", { ascending: false })
        .limit(300),
    ),
    read(
      "proposals",
      (
        sb
          .from("job_proposals")
          .select(
            "id,job_id,total_cost,discount_amount,created_at,job:jobs!inner(id,status,property:properties!inner(address,customer:customers!inner(name,account_manager_id)))",
          ) as Q
      )
        .eq("organization_id", org)
        .eq("status", "needs_approval")
        .order("created_at", { ascending: true })
        .limit(100),
    ),
    read(
      "open proposals",
      (
        sb
          .from("job_proposals")
          .select(
            "id,job_id,total_cost,discount_amount,created_at,approved_at,sent_at,expires_at,job:jobs!inner(id,name,status,cancelled_at,property:properties!inner(address,customer:customers!inner(name,account_manager_id)))",
          ) as Q
      )
        .eq("organization_id", org)
        .eq("status", "sent")
        .order("created_at", { ascending: true })
        .limit(200),
    ),
  ]);

  // A later job at the same address that has gone past estimating means the
  // visit happened and the work moved on: that lead is done, not to book.
  const propertyIds = [
    ...new Set(leadRows.map((j) => str(j.property_id)).filter(Boolean)),
  ];
  const laterRows = propertyIds.length
    ? await read(
        "moved-on jobs",
        (sb.from("jobs").select("property_id,created_at") as Q)
          .in("property_id", propertyIds)
          .in("status", ["quoted", "approved", "in_progress", "completed"])
          .limit(500),
      )
    : [];
  const movedOnSince = new Map<string, string>();
  for (const r of laterRows) {
    const pid = str(r.property_id);
    const at = str(r.created_at);
    if (!movedOnSince.has(pid) || at < movedOnSince.get(pid)!)
      movedOnSince.set(pid, at);
  }

  const leads: LeadJob[] = leadRows.map((j) => {
    const c = customerOf(j);
    const since = movedOnSince.get(str(j.property_id));
    return {
      customerId: str(c.id) || null,
      email: str(c.email) || null,
      jobName: str(j.name) || null,
      movedOn: since != null && since >= str(j.created_at),
      jobId: str(j.id),
      customerName: str(c.name) || "Unnamed client",
      phone: str(c.phone) || null,
      address: shortAddress((j.property as Row | null)?.address),
      managerId: str(c.account_manager_id) || null,
      doNotContact: Boolean(c.do_not_contact),
      createdAt: str(j.created_at),
      evaluationDate: str(j.evaluation_date) || null,
      evaluationStatus: str(j.evaluation_status) || null,
    };
  });

  const toApprove: ToApprove[] = proposalRows
    .filter((p) => {
      const job = (p.job as Row | null) ?? {};
      return (
        job.status !== "cancelled" &&
        isMine(str(customerOf(job).account_manager_id) || null, viewer.id)
      );
    })
    .map((p) => {
      const job = (p.job as Row | null) ?? {};
      return {
        proposalId: str(p.id),
        jobId: str(p.job_id),
        customerName: str(customerOf(job).name) || "Unnamed client",
        address: shortAddress((job.property as Row | null)?.address),
        total: num(p.total_cost) - num(p.discount_amount),
        writtenAt: str(p.created_at),
      };
    });

  const open: OpenProposal[] = openRows
    .filter((p) => {
      const job = (p.job as Row | null) ?? {};
      return (
        job.status !== "cancelled" &&
        !job.cancelled_at &&
        isMine(str(customerOf(job).account_manager_id) || null, viewer.id)
      );
    })
    .map((p) => {
      const job = (p.job as Row | null) ?? {};
      return {
        proposalId: str(p.id),
        jobId: str(p.job_id),
        customerName: str(customerOf(job).name) || "Unnamed client",
        jobName:
          str(job.name) || shortAddress((job.property as Row | null)?.address),
        total: num(p.total_cost) - num(p.discount_amount),
        sentAt:
          str(p.sent_at) || str(p.approved_at) || str(p.created_at) || null,
        expiresAt: str(p.expires_at) || null,
        heard: null,
      };
    });

  const heard = await heardAnswers(sb, open.map((o) => o.proposalId)).catch(() => new Map<string, HeardAnswer>());
  for (const o of open) o.heard = heard.get(o.proposalId) ?? null;

  return { leads: leadsToBook(leads, viewer.id, now), toApprove, open };
}

/* ------------------------------------------------------------------ */
/* Accounts                                                             */
/* ------------------------------------------------------------------ */

export interface WaitingMessage extends ClientMessage {
  customerName: string;
  address: string;
}

export interface MyClient {
  id: string;
  name: string;
  phone: string | null;
  openIssues: number;
}

export interface OpenIssue {
  id: string;
  title: string;
  severity: string;
  customerId: string;
  customerName: string;
  createdAt: string;
}

export interface AmAccounts {
  messages: WaitingMessage[];
  invoices: DueInvoice[];
  clients: MyClient[];
  issues: OpenIssue[];
}

/** How far back a client message still counts as waiting. Older than this is history. */
const MESSAGE_DAYS = 45;

export async function loadAmAccounts(
  viewer: Profile,
  now: Date = new Date(),
): Promise<AmAccounts> {
  const sb = await db();
  const org = viewer.organization_id;
  const since = new Date(
    now.getTime() - MESSAGE_DAYS * 86_400_000,
  ).toISOString();

  const [clientMsgs, teamMsgs, invoiceRows, clientRows] = await Promise.all([
    read(
      "client messages",
      (
        sb
          .from("job_messages")
          .select("job_id,body,author_name,created_at") as Q
      )
        .eq("organization_id", org)
        .eq("channel", "external")
        .eq("author_type", "client")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(300),
    ),
    read(
      "team replies",
      (sb.from("job_messages").select("job_id,created_at") as Q)
        .eq("organization_id", org)
        .eq("channel", "external")
        .eq("author_type", "team")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(600),
    ),
    read(
      "invoices",
      (
        sb
          .from("invoices")
          .select(
            "id,job_id,amount,sent_at,created_at,pay_by,job:jobs!inner(property:properties!inner(customer:customers!inner(name,account_manager_id)))",
          ) as Q
      )
        .eq("organization_id", org)
        .eq("status", "open")
        .order("created_at", { ascending: true })
        .limit(200),
    ),
    read(
      "clients",
      (sb.from("customers").select("id,name,phone") as Q)
        .eq("organization_id", org)
        .eq("account_manager_id", viewer.id)
        .order("name")
        .limit(200),
    ),
  ]);

  // Who each messaged job belongs to, and how far each conversation is answered.
  const jobIds = [
    ...new Set(clientMsgs.map((m) => str(m.job_id)).filter(Boolean)),
  ];
  const [jobRows, readRows] = jobIds.length
    ? await Promise.all([
        read(
          "message jobs",
          (
            sb
              .from("jobs")
              .select(
                "id,property:properties!inner(address,customer:customers!inner(name,account_manager_id,organization_id))",
              ) as Q
          )
            .in("id", jobIds)
            .eq("property.customer.organization_id", org),
        ),
        read(
          "conversation reads",
          (sb.from("conversation_reads").select("job_id,read_through") as Q)
            .eq("channel", "external")
            .in("job_id", jobIds),
        ),
      ])
    : [[], []];
  const jobById = new Map(jobRows.map((j) => [str(j.id), j]));
  const answered = new Map<string, string>();
  for (const m of teamMsgs)
    answered.set(
      str(m.job_id),
      later(answered.get(str(m.job_id)), str(m.created_at)) ?? "",
    );
  for (const r of readRows)
    answered.set(
      str(r.job_id),
      later(answered.get(str(r.job_id)), str(r.read_through)) ?? "",
    );

  const mineMsgs = clientMsgs.filter((m) => {
    const j = jobById.get(str(m.job_id));
    return (
      j && isMine(str(customerOf(j).account_manager_id) || null, viewer.id)
    );
  });
  const messages: WaitingMessage[] = waitingMessages(
    mineMsgs.map((m) => ({
      jobId: str(m.job_id),
      body: str(m.body),
      authorName: str(m.author_name) || null,
      createdAt: str(m.created_at),
    })),
    answered,
  ).map((m) => {
    const j = jobById.get(m.jobId) ?? {};
    return {
      ...m,
      customerName: str(customerOf(j).name) || m.authorName || "Client",
      address: shortAddress((j.property as Row | null)?.address),
    };
  });

  const invoices = invoicesDue(
    invoiceRows.map((i) => {
      const c = customerOf((i.job as Row | null) ?? {});
      return {
        invoiceId: str(i.id),
        jobId: str(i.job_id),
        customerName: str(c.name) || "Client",
        managerId: str(c.account_manager_id) || null,
        amount: num(i.amount),
        sentAt: str(i.sent_at) || null,
        createdAt: str(i.created_at),
        payBy: str(i.pay_by) || null,
      };
    }),
    viewer.id,
  );

  // Open issues on their own clients' jobs.
  const clientIds = clientRows.map((c) => str(c.id));
  const issueRows = clientIds.length
    ? await read(
        "issues",
        (
          sb
            .from("job_issues")
            .select(
              "id,title,severity,created_at,job:jobs!inner(property:properties!inner(customer_id))",
            ) as Q
        )
          .eq("organization_id", org)
          .eq("status", "open")
          .in("job.property.customer_id", clientIds)
          .order("created_at", { ascending: false })
          .limit(50),
      )
    : [];
  const nameOf = new Map(
    clientRows.map((c) => [str(c.id), str(c.name) || "Client"]),
  );
  const issues: OpenIssue[] = issueRows.map((i) => {
    const customerId = str(
      ((i.job as Row | null)?.property as Row | null)?.customer_id,
    );
    return {
      id: str(i.id),
      title: str(i.title) || "Issue",
      severity: str(i.severity),
      customerId,
      customerName: nameOf.get(customerId) ?? "Client",
      createdAt: str(i.created_at),
    };
  });
  const issuesBy = new Map<string, number>();
  for (const i of issues)
    issuesBy.set(i.customerId, (issuesBy.get(i.customerId) ?? 0) + 1);

  const clients: MyClient[] = clientRows
    .map((c) => ({
      id: str(c.id),
      name: str(c.name) || "Unnamed client",
      phone: str(c.phone) || null,
      openIssues: issuesBy.get(str(c.id)) ?? 0,
    }))
    // Clients with something open on them first.
    .sort(
      (a, b) => b.openIssues - a.openIssues || a.name.localeCompare(b.name),
    );

  return { messages, invoices, clients, issues };
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                           */
/* ------------------------------------------------------------------ */

/** Someone to get back to: a call, a text, a payment to chase. Kept in owner_tasks under section "follow_up". */
export interface FollowUp {
  id: string;
  title: string;
  note: string;
}

export const FOLLOW_UP_SECTION = "follow_up";

/** Open follow-ups for this account manager, plus any nobody was given, oldest first. */
export async function loadAmFollowUps(viewer: Profile): Promise<FollowUp[]> {
  const sb = await db();
  const rows = await read(
    "follow ups",
    (
      sb
        .from("owner_tasks")
        .select("id,title,note,assigned_to,position,created_at") as Q
    )
      .eq("organization_id", viewer.organization_id)
      .eq("section", FOLLOW_UP_SECTION)
      .in("status", ["todo", "in_progress"])
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(100),
  );
  return rows
    .filter((r) => isMine(str(r.assigned_to) || null, viewer.id))
    .map((r) => ({ id: str(r.id), title: str(r.title), note: str(r.note) }));
}
