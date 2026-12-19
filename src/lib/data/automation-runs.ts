import type { SupabaseClient } from "@supabase/supabase-js";

import {
  AD_LEAD_STEPS,
  ALERT_NAMES,
  BOOKING_STEPS,
  HIRING_STEPS,
  LEAD_QUOTE_STEPS,
  MESSAGE_FLOWS,
  adLeadPasser,
  alertPassers,
  bookingPassers,
  flowStatus,
  hiringPasser,
  humanize,
  inWindow,
  leadQuotePasser,
  messagePassers,
  ordered,
  plainReason,
  type AdLeadRow,
  type ApplicantEventRow,
  type ApplicantRow,
  type Flow,
  type FlowStatus,
  type FunnelEventRow,
  type InviteRow,
  type LeadQuoteRow,
  type MessageLogRow,
  type NotificationRow,
  type Passer,
  type PassStep,
  type VisitRow,
} from "@/lib/automation-runs";

/**
 * Reads every automation's people for the owner's Automations page. Each
 * source is read on its own and allowed to fail on its own: a table that is
 * not in the database yet (its SQL not pasted) makes that one automation
 * say so, never blanks the page. Read with the service key, so the page
 * itself must check the owner first.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;
type Row = Record<string, unknown>;
type Read<T> = { rows: T[]; missing: boolean; error: string | null };

const LIMIT = 1000;

async function read<T>(q: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<Read<T>> {
  try {
    const { data, error } = await q;
    if (error) {
      const missing = error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message);
      return { rows: [], missing, error: error.message };
    }
    return { rows: (data ?? []) as T[], missing: false, error: null };
  } catch (err) {
    return { rows: [], missing: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const iso = (d: Date | null) => (d ?? new Date(0)).toISOString();

/** Client names for the jobs behind visits, leads and proposals. */
async function jobClientNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 150) {
    const { rows } = await read<Row>(db.from("jobs").select("id,name,property:properties(customer:customers(name))").in("id", unique.slice(i, i + 150)));
    for (const j of rows) {
      const c = ((j.property as Row | null)?.customer as Row | null)?.name as string | undefined;
      out.set(String(j.id), c?.trim() || String(j.name ?? "").split(/\s+[—-]\s+/)[0] || "Client");
    }
  }
  return out;
}

async function customerNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 150) {
    const { rows } = await read<Row>(db.from("customers").select("id,name").in("id", unique.slice(i, i + 150)));
    for (const c of rows) out.set(String(c.id), String(c.name ?? "").trim() || "Client");
  }
  return out;
}

function flow(base: Omit<Flow, "status" | "statusNote"> & { status?: FlowStatus; statusNote?: string }): Flow {
  const s = flowStatus(base.status ?? "on", base.people, base.statusNote);
  return { ...base, ...s };
}

/** An automation whose table is not in the database yet. */
function notSetUp(base: Omit<Flow, "status" | "people">, sql: string): Flow {
  return { ...base, status: "setup", statusNote: `Not running: its database table isn't there yet. Paste ${sql} in Supabase to switch it on.`, people: [] };
}

export async function loadAutomationFlows(db: Db, organizationId: string, since: Date | null): Promise<Flow[]> {
  const org = organizationId;
  const [invites, applicants, quotes, adLeads, messages, alerts, openTime, visits, funnel, inbound, proposals, links, payments, reviews, recipients, ghlJobs, banks, team] =
    await Promise.all([
      read<InviteRow>(db.from("indeed_invites").select("id,name,position,status,detail,created_at,applicant_id,reminded_at").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<ApplicantRow>(db.from("job_applicants").select("id,name,position,stage,source,created_at,video_submitted_at,reviewed_at,interview_at,decided_at").eq("organization_id", org).gte("updated_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<LeadQuoteRow>(db.from("lead_quotes").select("id,contact_name,phone,source,price_cents,status,error,decided_by,decided_at,decline_reason,approver_texted_at,created_at").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<AdLeadRow>(db.from("ad_leads").select("id,source,name,phone,form_name,submitted_at,created_at,updated_at,in_harford,status,price_cents,sms_sent,email_sent,accepted_notified_at,paid_notified_at,error,is_test").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<MessageLogRow>(db.from("client_message_log").select("id,customer_id,channel,kind,reference_id,dedupe_key,status,skip_reason,detail,created_at").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(3000)),
      read<NotificationRow>(db.from("notification_log").select("id,profile_id,kind,reference_id,sent_at").gte("sent_at", iso(since)).order("sent_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("team_reminder_log").select("id,profile_id,kind,sent_at,detail").eq("organization_id", org).gte("sent_at", iso(since)).order("sent_at", { ascending: false }).limit(LIMIT)),
      read<VisitRow>(db.from("booking_visits").select("id,created_at,booked_at,booked_job_id,variant").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<FunnelEventRow>(db.from("funnel_events").select("visit_id,job_id,step,created_at").eq("organization_id", org).gte("created_at", iso(since)).limit(5000)),
      read<Row>(db.from("ghl_inbound_messages").select("id,contact_name,phone,email,channel,body,received_at,captured_at,captured_via,job_message_id,alerted_at,handled_at").eq("organization_id", org).gte("received_at", iso(since)).order("received_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("job_proposals").select("id,job_id,token,status,sent_at,responded_at,paid_at,total_cost").eq("organization_id", org).not("sent_at", "is", null).gte("sent_at", iso(since)).order("sent_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("outreach_links").select("id,profile_id,code,sent_to,audience,platform,created_at,first_click_at,click_count,responded_at,response").eq("organization_id", org).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("payments").select("id,customer_id,payer_name,amount_cents,received_at,receipt_sent_at,method").eq("organization_id", org).not("stripe_payment_intent_id", "is", null).gte("received_at", iso(since)).order("received_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("review_requests").select("id,customer_id,trigger,triggered_at,rating,rated_at,sent_to_google_at").eq("organization_id", org).gte("triggered_at", iso(since)).limit(LIMIT)),
      read<Row>(db.from("email_campaign_recipients").select("id,name,email,status,skip_reason,sent_at,opened_at,clicked_at,booked_at,created_at").eq("organization_id", org).gte("created_at", iso(since)).limit(LIMIT)),
      read<Row>(db.from("jobs").select("id,name,created_at,evaluation_date,property:properties!inner(customer:customers!inner(name,organization_id))").eq("property.customer.organization_id", org).not("ghl_appointment_id", "is", null).gte("created_at", iso(since)).order("created_at", { ascending: false }).limit(LIMIT)),
      read<Row>(db.from("bank_links").select("institution_name,status,last_error,last_synced_at").eq("organization_id", org)),
      read<Row>(db.from("profiles").select("id,full_name,email").eq("organization_id", org)),
    ]);

  const teamNames = new Map(team.rows.map((p) => [String(p.id), String(p.full_name || p.email || "Team member")]));

  // Applicant events for the applicants in view.
  const applicantIds = new Set(applicants.rows.map((a) => a.id));
  for (const i of invites.rows) if (i.applicant_id) applicantIds.add(i.applicant_id);
  const events: ApplicantEventRow[] = [];
  const extraApplicants: ApplicantRow[] = [];
  const ids = [...applicantIds];
  for (let i = 0; i < ids.length; i += 150) {
    const slice = ids.slice(i, i + 150);
    const ev = await read<ApplicantEventRow>(db.from("applicant_events").select("applicant_id,at,kind,detail").in("applicant_id", slice));
    events.push(...ev.rows);
    const missingIds = slice.filter((id) => !applicants.rows.some((a) => a.id === id));
    if (missingIds.length) {
      const more = await read<ApplicantRow>(db.from("job_applicants").select("id,name,position,stage,source,created_at,video_submitted_at,reviewed_at,interview_at,decided_at").in("id", missingIds));
      extraApplicants.push(...more.rows);
    }
  }
  const allApplicants = new Map([...applicants.rows, ...extraApplicants].map((a) => [a.id, a]));
  const hiringPeople: Passer[] = [];
  const claimed = new Set<string>();
  for (const inv of invites.rows) {
    const app = inv.applicant_id ? allApplicants.get(inv.applicant_id) ?? null : null;
    if (app) claimed.add(app.id);
    hiringPeople.push(hiringPasser(inv, app, events.filter((e) => e.applicant_id === app?.id)));
  }
  for (const app of applicants.rows) {
    if (claimed.has(app.id)) continue;
    hiringPeople.push(hiringPasser(null, app, events.filter((e) => e.applicant_id === app.id)));
  }

  // Names behind messages, visits and proposals.
  const custNames = await customerNames(db, [
    ...messages.rows.map((m) => m.customer_id ?? ""),
    ...payments.rows.map((p) => String(p.customer_id ?? "")),
    ...reviews.rows.map((r) => String(r.customer_id ?? "")),
  ]);
  const jobNames = await jobClientNames(db, [
    ...visits.rows.map((v) => v.booked_job_id ?? ""),
    ...funnel.rows.map((e) => e.job_id ?? ""),
    ...proposals.rows.map((p) => String(p.job_id ?? "")),
  ]);

  const flows: Flow[] = [];

  // ---------------- Hiring
  flows.push(
    flow({
      id: "hiring",
      name: "Indeed applicant to hire",
      group: "Hiring",
      what: "Indeed's \"someone applied\" email comes in, they're sent our application link, reminded after a day if they haven't applied, then apply, send a video, and get reviewed, interviewed and decided.",
      steps: HIRING_STEPS,
      people: hiringPeople,
    })
  );

  // ---------------- Leads
  flows.push(
    flow({
      id: "lead-quotes",
      name: "New lead: price and reply",
      group: "Leads",
      what: "HighLevel's Speed to Lead sends each new lead to the app. It's priced by AI, Jace gets the price and a draft by text, and his YES sends the reply.",
      steps: LEAD_QUOTE_STEPS,
      people: quotes.rows.map(leadQuotePasser),
    })
  );

  const adBase = {
    steps: AD_LEAD_STEPS,
    group: "Leads" as const,
  };
  if (adLeads.missing) {
    flows.push(notSetUp({ ...adBase, id: "ad-leads", name: "Facebook ad leads on autopilot", what: "A Facebook or Instagram lead form is checked for Harford, measured from the county map, priced, and sent a proposal by text and email. Jordan and Jace are told." }, "0394-ad-leads-paste.sql"));
    flows.push(notSetUp({ ...adBase, id: "junk-leads", name: "Junk removal booking", what: "The junk removal page: photos in, load size read from them, proposal out by text and email once you OK it." }, "0394-ad-leads-paste.sql"));
  } else {
    flows.push(flow({ ...adBase, id: "ad-leads", name: "Facebook ad leads on autopilot", what: "A Facebook or Instagram lead form is checked for Harford, measured from the county map, priced, and sent a proposal by text and email. Jordan and Jace are told.", people: adLeads.rows.filter((l) => l.source !== "junk").map(adLeadPasser) }));
    flows.push(flow({ ...adBase, id: "junk-leads", name: "Junk removal booking", what: "The junk removal page: photos in, load size read from them, proposal out by text and email once you OK it.", people: adLeads.rows.filter((l) => l.source === "junk").map(adLeadPasser) }));
  }

  flows.push(
    flow({
      id: "booking-page",
      name: "Booking page",
      group: "Leads",
      what: "Everyone who opened the booking page and how far they got: details, the map, the price, becoming a lead, booking and paying.",
      steps: BOOKING_STEPS,
      people: bookingPassers(visits.rows, funnel.rows, jobNames),
    })
  );

  flows.push(
    flow({
      id: "ghl-bookings",
      name: "HighLevel booking to app job",
      group: "Leads",
      what: "A visit booked in HighLevel's calendar becomes a client and a job in the app, read each morning and whenever the calendar is opened.",
      steps: ["Job made in app", "Visit day"],
      people: ghlJobs.rows.map((j) => {
        const name = (((j.property as Row | null)?.customer as Row | null)?.name as string | undefined)?.trim() || String(j.name ?? "Client");
        const steps: PassStep[] = [{ label: "Job made in app", at: String(j.created_at), state: "done" }];
        if (j.evaluation_date) steps.push({ label: "Visit day", at: String(j.evaluation_date), state: "done", note: new Date(String(j.evaluation_date)) > new Date() ? "Coming up" : undefined });
        return { key: String(j.id), name, startedAt: String(j.created_at), steps };
      }),
    })
  );

  flows.push(
    flow({
      id: "sent-links",
      name: "Sent links",
      group: "Leads",
      what: "Every tracked link the team or an affiliate sends someone: when it was sent, clicked, and answered.",
      steps: ["Link sent", "Clicked", "Answered"],
      people: links.rows.map((l) => {
        const steps: PassStep[] = [{ label: "Link sent", at: String(l.created_at), state: "done", note: l.profile_id ? `by ${teamNames.get(String(l.profile_id)) ?? "the team"}` : undefined }];
        if (l.first_click_at) steps.push({ label: "Clicked", at: String(l.first_click_at), state: "done", note: Number(l.click_count) > 1 ? `${l.click_count} clicks` : undefined });
        if (l.responded_at) steps.push({ label: "Answered", at: String(l.responded_at), state: "done", note: l.response ? humanize(String(l.response)) : undefined });
        return { key: String(l.id), name: String(l.sent_to || l.audience || `Link ${l.code}`), startedAt: String(l.created_at), steps };
      }),
    })
  );

  if (recipients.rows.length || !recipients.error) {
    flows.push(
      flow({
        id: "email-campaign",
        name: "Email campaign",
        group: "Leads",
        what: "Email campaigns to past clients and lists: sent, opened, clicked, booked.",
        steps: ["Sent", "Opened", "Clicked", "Booked"],
        people: recipients.rows.map((r) => {
          const steps: PassStep[] = [];
          if (r.sent_at) steps.push({ label: "Sent", at: String(r.sent_at), state: "done" });
          else if (r.status === "failed" || r.status === "skipped" || r.status === "bounced") steps.push({ label: "Sent", at: String(r.created_at), state: r.status === "skipped" ? "skipped" : "failed", note: plainReason(String(r.skip_reason ?? r.status)) });
          if (r.opened_at) steps.push({ label: "Opened", at: String(r.opened_at), state: "done" });
          if (r.clicked_at) steps.push({ label: "Clicked", at: String(r.clicked_at), state: "done" });
          if (r.booked_at) steps.push({ label: "Booked", at: String(r.booked_at), state: "done" });
          return { key: String(r.id), name: String(r.name || r.email || "Recipient"), startedAt: String(r.sent_at ?? r.created_at), steps };
        }),
      })
    );
  }

  // ---------------- Clients: the automated messages
  for (const spec of MESSAGE_FLOWS) {
    const { people, steps } = messagePassers(spec, messages.rows, custNames);
    flows.push(flow({ id: spec.id, name: spec.name, group: spec.group, what: spec.what, steps: steps.length ? steps : ["Sent"], people }));
  }

  // Proposals: sent, its email, opened, answered, paid.
  const proposalIds = proposals.rows.map((p) => String(p.id));
  const views = new Map<string, string>();
  for (let i = 0; i < proposalIds.length; i += 150) {
    const v = await read<Row>(db.from("proposal_views").select("proposal_id,viewed_at").in("proposal_id", proposalIds.slice(i, i + 150)));
    for (const r of v.rows) {
      const k = String(r.proposal_id);
      const at = String(r.viewed_at);
      if (!views.has(k) || at < views.get(k)!) views.set(k, at);
    }
  }
  const readyEmails = new Map<string, MessageLogRow>();
  for (const m of messages.rows) if (m.kind === "proposal_ready" && m.reference_id && (!readyEmails.has(m.reference_id) || m.status === "sent")) readyEmails.set(m.reference_id, m);
  const PROPOSAL_STEPS = ["Sent", "Email to client", "Opened", "Answered", "Paid"];
  flows.push(
    flow({
      id: "proposals",
      name: "Proposals",
      group: "Clients",
      what: "Every proposal sent: the email with its link, when they opened it, accepted or declined, and paid online.",
      steps: PROPOSAL_STEPS,
      people: proposals.rows.map((p) => {
        const steps: PassStep[] = [{ label: "Sent", at: String(p.sent_at), state: "done", note: p.total_cost ? `$${Math.round(Number(p.total_cost)).toLocaleString("en-US")}` : undefined }];
        const email = readyEmails.get(String(p.job_id));
        if (email) steps.push({ label: "Email to client", at: email.created_at, state: email.status === "sent" ? "done" : email.status === "failed" ? "failed" : "skipped", note: email.status === "sent" ? undefined : plainReason(email.skip_reason ?? email.detail) });
        const opened = views.get(String(p.id));
        if (opened) steps.push({ label: "Opened", at: opened, state: "done" });
        if (p.responded_at && (p.status === "accepted" || p.status === "declined" || p.status === "paid")) steps.push({ label: "Answered", at: String(p.responded_at), state: p.status === "declined" ? "skipped" : "done", note: p.status === "declined" ? "Declined" : "Accepted" });
        if (p.paid_at) steps.push({ label: "Paid", at: String(p.paid_at), state: "done" });
        return { key: String(p.id), name: jobNames.get(String(p.job_id)) ?? "Client", startedAt: String(p.sent_at), steps: ordered(steps, PROPOSAL_STEPS), href: p.token ? `/proposal/${p.token}` : undefined };
      }),
    })
  );

  flows.push(
    flow({
      id: "review-requests",
      name: "Review requests",
      group: "Clients",
      what: "After a job is paid or its photos approved, the client gets a 1 to 5 rating link. Fives are sent on to Google.",
      steps: ["Asked", "Rated", "Sent to Google"],
      status: reviews.rows.length ? "on" : "off",
      statusNote: reviews.rows.length ? undefined : "Nobody has been asked yet: the sender for this one has no timer in the new app.",
      people: reviews.rows.map((r) => {
        const steps: PassStep[] = [{ label: "Asked", at: String(r.triggered_at), state: "done" }];
        if (r.rated_at) steps.push({ label: "Rated", at: String(r.rated_at), state: "done", note: r.rating ? `${r.rating} of 5` : undefined });
        if (r.sent_to_google_at) steps.push({ label: "Sent to Google", at: String(r.sent_to_google_at), state: "done" });
        return { key: String(r.id), name: custNames.get(String(r.customer_id)) ?? "Client", startedAt: String(r.triggered_at), steps };
      }),
    })
  );

  // ---------------- Money
  flows.push(
    flow({
      id: "stripe-payments",
      name: "Online payment recorded",
      group: "Money",
      what: "Stripe tells the app the moment a client pays by card or bank. The payment is put on their record and a receipt goes out.",
      steps: ["Paid online", "Receipt sent"],
      people: payments.rows.map((p) => {
        const steps: PassStep[] = [{ label: "Paid online", at: String(p.received_at), state: "done", note: `$${(Number(p.amount_cents) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}` }];
        if (p.receipt_sent_at) steps.push({ label: "Receipt sent", at: String(p.receipt_sent_at), state: "done" });
        return { key: String(p.id), name: custNames.get(String(p.customer_id)) ?? String(p.payer_name || "Client"), startedAt: String(p.received_at), steps };
      }),
    })
  );

  const bank = banks.rows[0];
  flows.push({
    id: "bank-sync",
    name: "Bank sync",
    group: "Money",
    what: "The bank tells the app when new deposits land, so checks and Zelle count as money in.",
    steps: [],
    status: !bank ? "off" : bank.last_error ? "failing" : "on",
    statusNote: !bank ? "No bank is connected." : bank.last_error ? plainReason(String(bank.last_error)) : bank.last_synced_at ? `Last read ${new Date(String(bank.last_synced_at)).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : undefined,
    people: null,
    peopleNote: "This one moves bank deposits, not people. They show on the Money page.",
  });

  // ---------------- Team alerts
  const byKind = new Map<string, NotificationRow[]>();
  for (const n of alerts.rows) byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]);
  for (const kind of new Set([...Object.keys(ALERT_NAMES), ...byKind.keys()])) {
    const meta = ALERT_NAMES[kind] ?? { name: humanize(kind), what: "An alert to the team." };
    if (kind === "finder_stopped" && !byKind.has(kind)) continue;
    flows.push(flow({ id: `alert-${kind}`, name: meta.name, group: "Team alerts", what: meta.what, steps: ["Sent"], people: alertPassers(byKind.get(kind) ?? [], teamNames) }));
  }
  flows.push(
    flow({
      id: "open-time",
      name: "Morning open-time email",
      group: "Team alerts",
      what: "Each morning, everyone who sells gets their open times for the day.",
      steps: ["Sent"],
      people: openTime.rows.filter((r) => r.kind === "open_time").map((r) => ({ key: String(r.id), name: teamNames.get(String(r.profile_id)) ?? "Team member", startedAt: String(r.sent_at), steps: [{ label: "Sent", at: String(r.sent_at), state: "done" as const }] })),
    })
  );

  // ---------------- Behind the scenes
  const INBOX_STEPS = ["Message in", "Saved in the app", "Filed on their job", "Team told", "Handled"];
  flows.push(
    flow({
      id: "ghl-inbox",
      name: "HighLevel messages into the app",
      group: "Behind the scenes",
      what: "Every text or email a client sends in HighLevel is copied into the app within a minute (webhook, with an every-minute sweep behind it), filed on their job, and the team is told.",
      steps: INBOX_STEPS,
      people: inbound.rows.map((m) => {
        const steps: PassStep[] = [{ label: "Message in", at: String(m.received_at), state: "done", note: m.body ? String(m.body).replace(/\s+/g, " ").slice(0, 80) : undefined }];
        steps.push({ label: "Saved in the app", at: String(m.captured_at), state: "done", note: m.captured_via === "sweep" ? "Picked up by the every-minute sweep" : "Came by webhook" });
        if (m.job_message_id) steps.push({ label: "Filed on their job", at: String(m.captured_at), state: "done" });
        if (m.alerted_at) steps.push({ label: "Team told", at: String(m.alerted_at), state: "done" });
        if (m.handled_at) steps.push({ label: "Handled", at: String(m.handled_at), state: "done" });
        return { key: String(m.id), name: String(m.contact_name || m.phone || m.email || "Unknown sender"), startedAt: String(m.received_at), steps };
      }),
    })
  );

  for (const job of BACKGROUND_JOBS) flows.push({ ...job, group: "Behind the scenes", steps: [], status: "on", people: null, peopleNote: "This one keeps the app's numbers and maps fresh. It doesn't touch people." });

  // ---------------- HighLevel and switched off
  for (const w of HIGHLEVEL_WORKFLOWS)
    flows.push({
      id: `hl-${w.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      name: w.name,
      group: "In HighLevel",
      what: w.what,
      steps: [],
      status: "outside",
      statusNote: w.app ? `Sends to the app. Its people show under ${w.app}.` : "Runs inside HighLevel.",
      people: null,
      peopleNote: w.app
        ? `Everyone it sent to the app is under ${w.app} on this page.`
        : "HighLevel doesn't let the app read who went through its workflows (its workflow API isn't open to this account yet). Open it in HighLevel to see them.",
    });
  for (const off of SWITCHED_OFF) flows.push({ ...off, group: "Switched off", steps: [], status: "off", people: null, peopleNote: "Nobody goes through this one while it's off." });

  // Within the window: anybody with a step in it.
  return flows.map((f) => (f.people && since ? { ...f, people: f.people.filter((p) => inWindow(p.startedAt, since) || p.steps.some((s) => inWindow(s.at, since))) } : f));
}

/** pg_cron jobs that run inside the database, with no people in them. */
const BACKGROUND_JOBS = [
  { id: "summaries-refresh", name: "Numbers refresh", what: "Every 30 minutes, and fully each night, the totals on the money and sales pages are worked out again." },
  { id: "zones-rewalk", name: "Map zones refresh", what: "Every 5 minutes, yard zones whose map changed are measured again." },
  { id: "gis-import", name: "County map import", what: "Every 30 seconds, the next slice of Harford County's property map is brought in." },
  { id: "marketing-sync", name: "Marketing numbers sync", what: "Every 5 minutes, ad and marketing numbers are brought in." },
];

/** The live HighLevel workflows (after the Nov 27 cleanup, plus Speed to Lead and Customer Replied). */
const HIGHLEVEL_WORKFLOWS: { name: string; what: string; app?: string }[] = [
  { name: "Speed to Lead - 5 Minute Response", what: "A new lead (Facebook form, website form, missed call) is texted right away and the team is alerted.", app: "New lead: price and reply" },
  { name: "Speed to Lead - 5 and 15 Min Follow-up", what: "If nobody answers a new lead in 5 minutes, Jordan is texted and Jace gets a call task." },
  { name: "Customer Replied - Send to APP Inbox", what: "Every client message is posted to the app.", app: "HighLevel messages into the app" },
  { name: "Send Appointment Booking to APP", what: "A booked evaluation is posted to the app.", app: "HighLevel booking to app job" },
  { name: "1. Evaluation Confirmed", what: "Confirms a booked evaluation with the client." },
  { name: "4. Evaluation Cancelled", what: "Follows up when an evaluation is cancelled." },
  { name: "Copy - 5. Evaluation Form Submitted", what: "Follows up when the evaluation form is sent in." },
  { name: "1. Closing (Delivered)", what: "A proposal was delivered: moves the deal on." },
  { name: "2. Closing (Seen)", what: "The client opened the proposal." },
  { name: "3. Closing (Signed)", what: "The client signed." },
  { name: "4. Closing (Partially Paid)", what: "A deposit came in." },
  { name: "5. Closing (Fully Paid)", what: "Paid in full." },
  { name: "6. Closing (Declined)", what: "The client declined." },
  { name: "1. Operations (Job Booked)", what: "A job is booked onto the schedule." },
  { name: "Snow – Booking to Payment", what: "Snow bookings through to payment." },
  { name: "Fall Reactivation SMS Reply", what: "Replies to people who answered the fall reactivation text." },
];

/** Built in the app but with nothing running them right now. */
const SWITCHED_OFF = [
  { id: "invoice-reminders", name: "Invoice reminders", what: "Reminders before and after an invoice is due, with the pay link, then collections comes to you." },
  { id: "win-back", name: "Win-back after a decline", what: "A few days after a decline, a smaller first phase is offered." },
  { id: "missed-call-text", name: "Missed call text-back", what: "A caller nobody answered is texted within a minute." },
  { id: "no-show-rebook", name: "No-show rebook", what: "A rebook link the day a visit is missed or cancelled." },
  { id: "crew-checkin", name: "Crew check-in alert", what: "If somebody on today's crew hasn't checked in by 8:30, the owner is told." },
  { id: "owner-digest", name: "Owner weekly digest", what: "A Monday summary of the week for the owner." },
];
