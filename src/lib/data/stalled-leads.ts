import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { upsertContact } from "@/lib/ghl/client";
import { isNight, leadStage, stalledLeadText } from "@/lib/auto-reply";
import { textStaff, watchLead } from "@/lib/data/auto-reply";

/**
 * Somebody who starts the instant estimate and stops partway (Jordan, Dec 7:
 * Nora left her details and never marked the map; Seth saw $400 and never
 * paid a deposit). The app only emailed them a reminder, and nobody on the
 * team heard. Now, 20 minutes after their last step, Jace and Jordan get a
 * text saying where they stopped, the person goes into HighLevel, and the
 * 5-minute re-text keeps going until somebody calls or texts them.
 */

type Db = SupabaseClient;

const JS_ORG_ID = "00000000-0000-0000-0000-000000000001";
const QUIET_MINUTES = 20;
const LOOK_BACK_HOURS = 30;

type Job = {
  id: string;
  is_test: boolean | null;
  cancelled_at: string | null;
  status: string;
  evaluation_date: string | null;
  property: {
    address: string;
    customer: {
      id: string;
      name: string | null;
      phone: string | null;
      email: string | null;
      ghl_contact_id: string | null;
      do_not_contact: boolean | null;
    };
  };
};
type Est = {
  job_id: string;
  total_cents: number | null;
  deposit_cents: number | null;
  paid_at: string | null;
};

export async function runStalledLeadAlerts(now = new Date()): Promise<number> {
  if (isNight(now) || !env.ghlApiKey) return 0;
  const db = createAdminClient() as unknown as Db;
  const since = new Date(
    now.getTime() - LOOK_BACK_HOURS * 3600_000,
  ).toISOString();
  const { data: events, error } = await db
    .from("funnel_events")
    .select("job_id, step, created_at")
    .eq("organization_id", JS_ORG_ID)
    .not("job_id", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error || !events?.length) return 0;

  const byJob = new Map<
    string,
    { steps: string[]; last: string; hasLead: boolean }
  >();
  for (const e of events as {
    job_id: string;
    step: string;
    created_at: string;
  }[]) {
    const j = byJob.get(e.job_id) ?? {
      steps: [],
      last: e.created_at,
      hasLead: false,
    };
    j.steps.push(e.step);
    j.last = e.created_at;
    if (e.step === "lead") j.hasLead = true;
    byJob.set(e.job_id, j);
  }
  const quietBefore = now.getTime() - QUIET_MINUTES * 60_000;
  const candidates = [...byJob.entries()]
    .filter(([, j]) => j.hasLead && Date.parse(j.last) < quietBefore)
    .map(([id]) => id);
  if (!candidates.length) return 0;

  // Alerted once already: never again for the same job.
  const { data: watched } = await db
    .from("ghl_inbound_messages")
    .select("ghl_message_id")
    .in(
      "ghl_message_id",
      candidates.map((id) => `stalled:${id}`),
    );
  const done = new Set(
    ((watched ?? []) as { ghl_message_id: string }[]).map((w) =>
      w.ghl_message_id.slice("stalled:".length),
    ),
  );
  const open = candidates.filter((id) => !done.has(id));
  if (!open.length) return 0;

  const [{ data: jobs }, { data: estimates }] = await Promise.all([
    db
      .from("jobs")
      .select(
        "id, is_test, cancelled_at, status, evaluation_date, property:properties!inner(address, customer:customers!inner(id, name, phone, email, ghl_contact_id, do_not_contact))",
      )
      .in("id", open),
    db
      .from("job_estimates")
      .select("job_id, total_cents, deposit_cents, paid_at")
      .in("job_id", open),
  ]);
  const est = new Map(((estimates ?? []) as Est[]).map((e) => [e.job_id, e]));
  const base =
    env.appUrl.replace(/\/$/, "") || "https://app.jslandscapingmd.com";

  let sent = 0;
  for (const job of (jobs ?? []) as unknown as Job[]) {
    if (job.is_test || job.cancelled_at || job.status !== "estimating")
      continue;
    const c = job.property.customer;
    if (c.do_not_contact) continue;
    const e = est.get(job.id);
    const stage = leadStage({
      steps: byJob.get(job.id)?.steps ?? [],
      totalCents: e?.total_cents ?? null,
      depositCents: e?.deposit_cents ?? null,
      paid: Boolean(e?.paid_at),
      visitBooked: Boolean(job.evaluation_date),
    });
    if (stage.done) continue;
    try {
      // Into HighLevel, so the team can text them from there.
      let contactId = c.ghl_contact_id;
      if (!contactId && (c.phone || c.email)) {
        const [firstName, ...rest] = (c.name ?? "Lead").trim().split(/\s+/);
        contactId = await upsertContact({
          firstName: firstName || "Lead",
          lastName: rest.join(" "),
          email: c.email,
          phone: c.phone,
          address: job.property.address,
        });
        await db
          .from("customers")
          .update({ ghl_contact_id: contactId })
          .eq("id", c.id)
          .is("ghl_contact_id", null);
      }
      if (!contactId) continue;
      const name = c.name || "Someone";
      // Claimed first, so two overlapping runs can't both text.
      const claimed = await watchLead({
        key: `stalled:${job.id}`,
        organizationId: JS_ORG_ID,
        contactId,
        name,
        phone: c.phone,
        customerId: c.id,
        said: `Instant estimate: ${stage.words} (${job.property.address})`,
        ourTextId: null,
        staffTexted: false,
        now,
      });
      if (!claimed) continue;
      const n = await textStaff(
        stalledLeadText({
          name,
          phone: c.phone,
          address: job.property.address,
          stage: stage.words,
          link: `${base}/clients/${c.id}`,
        }),
      );
      if (n > 0) {
        sent += 1;
        await db
          .from("ghl_inbound_messages")
          .update({ staff_texted_at: now.toISOString() })
          .eq("ghl_message_id", `stalled:${job.id}`);
      }
    } catch (err) {
      log.warn("stalled-lead.failed", {
        jobId: job.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return sent;
}
