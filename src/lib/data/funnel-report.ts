import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  BOOKING_PAGES,
  ESTIMATE_LINK_PAGES,
  bookingBySource,
  bookingPeople,
  chainStats,
  estimateLinkPeople,
  linkFunnel,
  proposalFunnel,
  type BookingStep,
  type Chain,
  type LinkFunnel,
  type OutreachLink,
  type ProposalFunnel,
  type ProposalRow,
  type ProposalSectionEvent,
  type StepEvent,
} from "@/lib/funnel-report";

export interface FunnelReport {
  since: string | null;
  booking: Chain;
  bookingSources: ReturnType<typeof bookingBySource>;
  estimateLinks: Chain;
  proposals: ProposalFunnel;
  links: LinkFunnel;
}

type Row = Record<string, unknown>;

/** Every row, a thousand at a time: Supabase stops at a thousand otherwise. */
async function all(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data as Row[] | null) ?? [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" ? v : null);

/**
 * Everything the Funnels page counts, for one business, from `days` ago (or
 * all time). Each funnel is read on its own and costs only itself if its
 * table is missing.
 */
export async function getFunnelReport(organizationId: string, days: number | null): Promise<FunnelReport> {
  const db = createAdminClient() as unknown as SupabaseClient;
  const since = days ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
  const after = <T extends { gte: (c: string, v: string) => T }>(q: T, column: string) => (since ? q.gte(column, since) : q);

  const testJobs = new Set(
    (await all((a, b) => db.from("jobs").select("id").eq("organization_id", organizationId).eq("is_test", true).range(a, b)).catch(() => [])).map(
      (r) => String(r.id)
    )
  );

  // ---- booking page and estimate links
  const [visitRows, eventRows] = await Promise.all([
    all((a, b) =>
      after(db.from("booking_visits").select("id, created_at, referral_code, link_ref, agent, booked_job_id").eq("organization_id", organizationId), "created_at")
        .order("created_at")
        .range(a, b)
    ).catch(() => []),
    all((a, b) =>
      after(db.from("funnel_events").select("step, visit_id, job_id, created_at").eq("organization_id", organizationId), "created_at")
        .order("created_at")
        .range(a, b)
    ).catch(() => []),
  ]);
  const events: StepEvent[] = eventRows
    .filter((r) => !(r.job_id && testJobs.has(String(r.job_id))))
    .map((r) => ({ step: String(r.step) as BookingStep, visitId: str(r.visit_id), jobId: str(r.job_id), at: String(r.created_at) }));
  const testVisits = new Set(eventRows.filter((r) => r.step === "lead" && r.job_id && testJobs.has(String(r.job_id))).map((r) => String(r.visit_id)));
  const visits = visitRows
    .filter((r) => r.agent !== "crawler" && !testVisits.has(String(r.id)) && !(r.booked_job_id && testJobs.has(String(r.booked_job_id))))
    .map((r) => ({ id: String(r.id), at: String(r.created_at), linkCode: str(r.referral_code), affiliateSlug: str(r.link_ref) }));
  const people = bookingPeople(visits, events);
  const bookedJobs = new Set(visitRows.map((r) => str(r.booked_job_id)).filter((x): x is string => Boolean(x)));

  // ---- proposals
  let proposals: ProposalFunnel = proposalFunnel([], new Map(), []);
  try {
    const rows = (
      await all((a, b) =>
        db
          .from("job_proposals")
          .select("id, job_id, status, sent_at, created_at, responded_at, payment_path_at, paid_at")
          .eq("organization_id", organizationId)
          .order("created_at")
          .range(a, b)
      )
    ).filter((r) => !testJobs.has(String(r.job_id)));
    const inRange = rows.filter((r) => !since || String(r.sent_at ?? r.created_at) >= since);
    const list: ProposalRow[] = inRange.map((r) => ({
      id: String(r.id),
      status: str(r.status),
      sentAt: str(r.sent_at),
      respondedAt: str(r.responded_at),
      paymentPathAt: str(r.payment_path_at),
      paidAt: str(r.paid_at),
    }));
    const ids = list.map((p) => p.id);
    const firstView = new Map<string, string>();
    const sections: ProposalSectionEvent[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const [views, evs] = await Promise.all([
        all((a, b) => db.from("proposal_views").select("proposal_id, viewed_at").in("proposal_id", chunk).range(a, b)),
        all((a, b) => db.from("proposal_events").select("proposal_id, kind, target, seconds, at").in("proposal_id", chunk).eq("kind", "section").range(a, b)),
      ]);
      for (const v of views) {
        const id = String(v.proposal_id);
        const at = String(v.viewed_at);
        if (!firstView.has(id) || at < firstView.get(id)!) firstView.set(id, at);
      }
      for (const e of evs)
        sections.push({ proposalId: String(e.proposal_id), kind: String(e.kind), target: String(e.target), seconds: Number(e.seconds) || 0, at: String(e.at) });
    }
    proposals = proposalFunnel(list, firstView, sections);
  } catch (err) {
    console.error("[funnels] proposals failed:", err);
  }

  // ---- sent links
  let links: LinkFunnel = linkFunnel([], new Map(), []);
  try {
    const [linkRows, profiles] = await Promise.all([
      all((a, b) =>
        after(db.from("outreach_links").select("id, code, profile_id, kind, platform, created_at, first_click_at").eq("organization_id", organizationId), "created_at")
          .order("created_at")
          .range(a, b)
      ),
      all((a, b) => db.from("profiles").select("id, full_name, first_name").eq("organization_id", organizationId).range(a, b)),
    ]);
    const nameOf = new Map(
      profiles.map((p) => {
        const name = str(p.first_name) ?? str(p.full_name)?.split(" ")[0] ?? "Someone";
        return [String(p.id), name.charAt(0).toUpperCase() + name.slice(1)];
      })
    );
    const list: OutreachLink[] = linkRows.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      senderName: nameOf.get(String(r.profile_id)) ?? "Someone",
      kind: str(r.kind),
      platform: str(r.platform),
      createdAt: String(r.created_at),
      firstClickAt: str(r.first_click_at),
    }));
    const clickAt = new Map<string, string>();
    const ids = list.map((l) => l.id);
    for (let i = 0; i < ids.length; i += 200) {
      const clicks = await all((a, b) =>
        db.from("outreach_clicks").select("link_id, clicked_at, agent").in("link_id", ids.slice(i, i + 200)).range(a, b)
      );
      for (const c of clicks) {
        if (c.agent === "crawler") continue;
        const id = String(c.link_id);
        const at = String(c.clicked_at);
        if (!clickAt.has(id) || at < clickAt.get(id)!) clickAt.set(id, at);
      }
    }
    links = linkFunnel(list, clickAt, people);
  } catch (err) {
    console.error("[funnels] links failed:", err);
  }

  return {
    since,
    booking: chainStats(BOOKING_PAGES, people),
    bookingSources: bookingBySource(people),
    estimateLinks: chainStats(ESTIMATE_LINK_PAGES, estimateLinkPeople(events, bookedJobs)),
    proposals,
    links,
  };
}
