import type { SupabaseClient } from "@supabase/supabase-js";

import {
  jobSignal,
  mergeLeads,
  textInSignal,
  type Lead,
  type LeadBooking,
  type LeadSignal,
  type LeadStage,
} from "@/lib/all-leads";
import {
  isGhlConfigured,
  listAppointments,
  listOpportunities,
  pipelineStageNames,
} from "@/lib/ghl/client";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { dateKeyIn } from "@/lib/time-zone";

type Row = Record<string, unknown>;
const str = (x: unknown) => (typeof x === "string" ? x : "");
const DAY = 86_400_000;
/** How far back a job counts as a lead even once it's sold or said no. */
const WINDOW_DAYS = 120;

export interface AllLeads {
  leads: Lead[];
  /** Places that couldn't be read just now, in plain words. */
  missing: string[];
  ghlLocationId: string | null;
}

async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<T>(
        (_, no) => (t = setTimeout(() => no(new Error("took too long")), ms)),
      ),
    ]);
  } finally {
    if (t) clearTimeout(t);
  }
}

/** Every job asked for in the last 120 days, and every one still being estimated or quoted. */
async function appSignals(
  sb: SupabaseClient,
  org: string,
  now: Date,
): Promise<LeadSignal[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * DAY).toISOString();
  const { data, error } = await sb
    .from("jobs")
    .select(
      "id,name,status,created_at,evaluation_date,evaluation_status,project_start_date,declined_at,cancelled_at,property:properties!inner(address,customer:customers!inner(id,name,phone,email,source,ghl_contact_id,do_not_contact,contact_type,organization_id))",
    )
    .eq("property.customer.organization_id", org)
    .is("cancelled_at", null)
    .or(`created_at.gte.${since},status.in.(estimating,quoted)`)
    .order("created_at", { ascending: false })
    .limit(1500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[])
    .map(jobSignal)
    .filter((x): x is LeadSignal => x != null);
}

/** People who texted or called in through HighLevel and got an AI price. */
async function textInSignals(org: string): Promise<LeadSignal[]> {
  const admin = createAdminClient() as unknown as SupabaseClient;
  const { data, error } = await admin
    .from("lead_quotes")
    .select(
      "token,ghl_contact_id,contact_name,phone,address,area,status,created_at",
    )
    .eq("organization_id", org)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(textInSignal);
}

const AD_STAGE: Record<string, LeadStage> = {
  proposal_sent: "proposal",
  accepted: "sold",
  paid: "sold",
  not_interested: "lost",
  declined_area: "lost",
};

/** Facebook and Instagram lead forms. The table arrives with the 0394 paste; until then there's nothing to read. */
async function adSignals(org: string): Promise<LeadSignal[] | "missing"> {
  const admin = createAdminClient() as unknown as SupabaseClient;
  const { data, error } = await admin
    .from("ad_leads")
    .select(
      "name,phone,email,address,status,ghl_contact_id,customer_id,job_id,created_at,submitted_at,form_name,is_test,source",
    )
    .eq("organization_id", org)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error)
    return /does not exist|schema cache/i.test(error.message)
      ? "missing"
      : Promise.reject(new Error(error.message));
  return ((data ?? []) as Row[])
    .filter((a) => !a.is_test && str(a.status) !== "duplicate")
    .map((a) => ({
      source:
        str(a.source) === "junk"
          ? "Junk removal booking"
          : str(a.source) === "partner"
            ? "Partner lights link"
            : "Facebook ad",
      name: str(a.name) || null,
      phone: str(a.phone) || null,
      email: str(a.email) || null,
      address: str(a.address) || null,
      ghlContactId: str(a.ghl_contact_id) || null,
      customerId: str(a.customer_id) || null,
      cameIn: str(a.submitted_at) || str(a.created_at),
      stage: AD_STAGE[str(a.status)] ?? "new",
      note: str(a.form_name) || null,
      href: a.customer_id
        ? `/clients/${str(a.customer_id)}`
        : a.job_id
          ? `/jobs/${str(a.job_id)}`
          : null,
    }));
}

/** HighLevel's open opportunities, with any appointment on its calendar. */
async function ghlSignals(now: Date): Promise<LeadSignal[]> {
  const [opps, stages, appts] = await Promise.all([
    listOpportunities("open", 1500),
    pipelineStageNames().catch(() => new Map<string, string>()),
    listAppointments(
      new Date(now.getTime() - 45 * DAY),
      new Date(now.getTime() + 120 * DAY),
    ).catch(() => []),
  ]);
  const byContact = new Map<string, LeadBooking[]>();
  for (const a of appts) {
    if (
      !a.contactId ||
      /cancel|invalid|noshow|no_show/i.test(a.appointmentStatus)
    )
      continue;
    byContact.set(a.contactId, [
      ...(byContact.get(a.contactId) ?? []),
      { at: a.startTime, kind: "visit", what: a.title || "Appointment" },
    ]);
  }
  const out: LeadSignal[] = opps.map((o) => ({
    source: o.source ? `HighLevel · ${o.source}` : "HighLevel",
    name: o.contactName || o.name.split(" - ")[0] || null,
    phone: o.phone,
    email: o.email,
    address: o.name.includes(" - ")
      ? o.name.split(" - ").slice(1).join(" - ")
      : null,
    ghlContactId: o.contactId,
    cameIn: o.createdAt,
    stage: "new" as LeadStage,
    note: o.stageId ? (stages.get(o.stageId) ?? null) : null,
    bookings: o.contactId ? byContact.get(o.contactId) : undefined,
  }));
  // A booking on the HighLevel calendar for someone with no open opportunity still lands on their lead.
  const withOpp = new Set(opps.map((o) => o.contactId));
  for (const [contactId, bookings] of byContact)
    if (!withOpp.has(contactId))
      out.push({
        source: "HighLevel calendar",
        name: bookings[0].what.split(" - ")[0] || null,
        phone: null,
        email: null,
        ghlContactId: contactId,
        cameIn: "",
        bookings,
        stage: "visit",
      });
  return out;
}

export async function loadAllLeads(
  organizationId: string,
  now: Date = new Date(),
): Promise<AllLeads> {
  const sb = (await createClient()) as unknown as SupabaseClient;
  const missing: string[] = [];
  const note = (what: string) => (err: unknown) => {
    log.warn("all_leads.read_failed", {
      what,
      error: err instanceof Error ? err.message : String(err),
    });
    missing.push(what);
    return [] as LeadSignal[];
  };
  const [app, texts, ads, ghl] = await Promise.all([
    within(15_000, appSignals(sb, organizationId, now)).catch(
      note("App clients and bookings"),
    ),
    within(10_000, textInSignals(organizationId)).catch(
      note("Texted-in leads"),
    ),
    within(10_000, adSignals(organizationId)).catch(note("Facebook ad leads")),
    isGhlConfigured
      ? within(20_000, ghlSignals(now)).catch(note("HighLevel"))
      : Promise.resolve([] as LeadSignal[]),
  ]);
  if (ads === "missing")
    missing.push("Facebook ad leads table (paste 0394 SQL)");
  const signals = [...app, ...texts, ...(ads === "missing" ? [] : ads), ...ghl];
  // A HighLevel-calendar-only entry with nothing to match is noise without a name.
  const leads = mergeLeads(signals, dateKeyIn(now)).filter(
    (l) => l.name !== "No name" || l.next,
  );
  return { leads, missing, ghlLocationId: env.ghlLocationId || null };
}
