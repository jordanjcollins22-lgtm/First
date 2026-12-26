"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/supabase/admin";
import { getProductionPricing } from "@/lib/data/production-pricing";
import { getMaterialSuppliers } from "@/lib/data/material-suppliers";
import { travelForProperty } from "@/lib/data/job-travel";
import { zipOf } from "@/lib/material-suppliers";
import type { ForwardSetup } from "@/lib/spot-forward";
import { cleanAnswers } from "@/lib/evaluation-intake";
import { priceSpots, type SpotInput } from "@/lib/spot-price";
import { sizePriorsFor } from "@/lib/data/size-priors";
import { aiSpotSizes } from "@/lib/data/ai-spot-size";
import { aiReadingKey, aiRunAllowed, cropScale, othersInCrop, readAiCache, recentRuns, type AiReadingCache } from "@/lib/ai-spot-size";
import type { AiSpotSize } from "@/lib/spot-sizing";
import type { EstimateSizing } from "@/lib/spot-size-words";
import { estimateCatalogFor } from "@/lib/data/estimate-catalog";
import { lotForProperty } from "@/lib/data/lot-map";
import { estimatePath, schedulePath, tiersForOrganization } from "@/lib/data/tap-estimate";
import { isTierId, tierById, type TierId } from "@/lib/evaluation-tiers";
import { trustPictureReadings, answersFromSpots, areaForPoint, depositCents, dollars, outlineAreaSqft, parseTapSpots, regionsFor } from "@/lib/tap-estimate";
import { isStripeConfigured } from "@/lib/env";
import { outboundBaseUrl } from "@/lib/base-url";
import { absolute } from "@/lib/proposal-flow";
import { getJobCustomerContact } from "@/lib/job-customer";
import { stripeClient, stripeCustomerFor } from "@/lib/stripe-customer";
import { surchargeCents, SURCHARGE_LABEL } from "@/lib/card-surcharge";
import { notifyJobTeam } from "@/lib/notifications";
import { log } from "@/lib/log";
import { recordFunnelStep } from "@/lib/data/funnel-events";
import { getBookingNotice } from "@/lib/data/public-booking";
import { isStartDayOption } from "@/lib/start-day";
import { dayOnly } from "@/lib/time-zone";
import type { Json } from "@/lib/supabase/database.types";
import { NO_PAY_LATER } from "@/lib/pay-later";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const TOKEN = /^[0-9a-f]{24}$/;
const LINK_GONE = "That link has expired or was never ours. Give us a call.";

/** The form behind a token, with what the estimate needs: the job, its business and the house. */
async function formFor(token: string) {
  if (!TOKEN.test(token)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("evaluation_intakes")
    .select("id, job_id, organization_id, answers, photo_outdated_at, wrong_property_at, job:jobs(cancelled_at, evaluation_status, is_test, property:properties(id, lat, lng, address))")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const job = data.job as unknown as {
    cancelled_at: string | null;
    evaluation_status: string;
    is_test?: boolean;
    property: { id: string; lat: number | null; lng: number | null; address: string | null } | null;
  } | null;
  return {
    admin,
    id: data.id,
    jobId: data.job_id,
    organizationId: data.organization_id,
    answers: cleanAnswers(data.answers),
    cancelled: Boolean(job?.cancelled_at) || job?.evaluation_status === "cancelled",
    /** A run from a ?test=1 link: nothing is charged and nobody's calendar is booked. */
    test: job?.is_test === true,
    property: job?.property ?? null,
    /** What the client said about the aerial photo on their map, in one tap. */
    photoFlags: { outdated: Boolean(data.photo_outdated_at), wrongProperty: Boolean(data.wrong_property_at) },
  };
}

/**
 * What the proposal's calculator needs to price this job: the business's
 * production rates and pricing equation, its suppliers, and the drive to the property.
 * Null when it can't be put together, and the estimate is then priced the
 * old way rather than not at all.
 */
async function forwardSetupFor(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  property: { lat: number | null; lng: number | null; address: string | null }
): Promise<ForwardSetup | null> {
  try {
    const point = property.lat != null && property.lng != null ? { lat: property.lat, lng: property.lng } : null;
    const [pricing, bulk, travel] = await Promise.all([
      getProductionPricing(admin, organizationId),
      getMaterialSuppliers(admin, organizationId),
      travelForProperty(admin, organizationId, point).catch(() => null),
    ]);
    // The same rates a proposal charges: every job budgeted for 2 technicians
    // at $95 a tech-hour unless the business saved its own. Never the team's
    // pay, which is what the crew earns, not what the work is charged at.
    return {
      equation: pricing.equation,
      services: pricing.services,
      suppliers: bulk.suppliers,
      site: point ? { ...point, zip: zipOf(property.address) } : null,
      // There and back, as a proposal works it out.
      driveMinutesPerDay: travel?.toSiteMinutes != null && travel.fromSiteMinutes != null ? travel.toSiteMinutes + travel.fromSiteMinutes : null,
    };
  } catch (err) {
    log.warn("estimate.forward_setup_failed", { organizationId, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

/** The picture readings kept on an estimate; none when the column isn't there yet or can't be read. */
async function readKeptReadings(admin: ReturnType<typeof createAdminClient>, estimateId: string): Promise<AiReadingCache> {
  const { data, error } = await admin.from("job_estimates").select("ai_readings").eq("id", estimateId).maybeSingle();
  return readAiCache(error ? null : data?.ai_readings);
}

/**
 * The map, sent: the spots fill in the pre-evaluation answers (so the
 * evaluator's site map is set up from them like any other form), and the
 * estimate is worked from those answers and kept. Sending again replaces
 * both, until the deposit is under way; after that the estimate is held.
 */
export async function submitTapPreEval(input: { token: string; spots: unknown }): Promise<Result> {
  const form = await formFor(input.token);
  if (!form) return { ok: false, error: LINK_GONE };
  if (form.cancelled) return { ok: false, error: "This visit was cancelled. Give us a call to book again." };
  if (!form.property || form.property.lat == null || form.property.lng == null) {
    return { ok: false, error: "We couldn't find your property on the map. Give us a call." };
  }

  const spots = parseTapSpots(input.spots, { jobId: form.jobId, home: [form.property.lng, form.property.lat] });
  if (!spots) return { ok: false, error: "Something about those spots didn't look right. Try again." };
  // Photos were saved to the form as they were added, so any other path is not theirs.
  if (spots.some((s) => s.photos.some((p) => !form.answers.photos.includes(p)))) {
    return { ok: false, error: "One of those photos didn't finish uploading. Remove it and add it again." };
  }

  const { data: existing } = await form.admin.from("job_estimates").select("id, paid_at").eq("job_id", form.jobId).maybeSingle();
  if (existing?.paid_at) return { ok: false, error: "You've already paid on this estimate. Message us to change anything." };

  // The picture readings already paid for on this estimate, and when the
  // model was last called for it. Read on its own, so a database without
  // the column (migration 0383) still prices the map, just without reuse.
  const cache = existing ? await readKeptReadings(form.admin, existing.id) : readAiCache(null);
  const nowDate = new Date();

  // Each spot's reading is keyed on what it depends on. An unchanged spot
  // reuses its kept reading; only new or changed spots are read again, and
  // only while this estimate is under its few model calls an hour. Past
  // that, those spots are priced from history or the lot like a spot the
  // picture couldn't read.
  const aiSpots = spots.map((s, index) => {
    const others = othersInCrop(s, spots, cropScale(s.lat, s.choices));
    return { index, lng: s.lng, lat: s.lat, choices: s.choices, photoPaths: s.photos, others, key: aiReadingKey({ ...s, photoPaths: s.photos }, others) };
  });
  const keptByKey = new Map(cache.readings.map((r) => [r.key, r]));
  const fresh = aiSpots.filter((s) => !keptByKey.has(s.key));
  const runs = recentRuns(cache.runs, nowDate);
  const callAi = fresh.length > 0 && aiRunAllowed(runs, nowDate);
  if (fresh.length > 0 && !callAi) log.warn("estimate.ai_run_limited", { jobId: form.jobId, spots: fresh.length });
  if (callAi) {
    runs.push(nowDate.toISOString());
    // Counted before the calls start, so sends close together see each other.
    if (existing) await form.admin.from("job_estimates").update({ ai_readings: { ...cache, runs } as unknown as Json }).eq("id", existing.id);
  }

  // Reading the satellite picture and photos is the slow part (up to its own
  // 25 second deadline), so it starts now, alongside the lot, and needs
  // nothing but the spots. It never throws: with no key, no map token or no
  // time left it gives back what it has, and those spots fall to the next
  // source. The catch is only so a surprise can't lose the client's map.
  const aiPending = callAi
    ? aiSpotSizes({
        organizationId: form.organizationId,
        address: "",
        spots: fresh.map((s) => ({ index: s.index, lng: s.lng, lat: s.lat, choices: s.choices, photoPaths: s.photoPaths, others: s.others })),
      }).catch(() => [])
    : Promise.resolve([]);
  const priorsPending = sizePriorsFor(form.admin, form.organizationId);

  const lot = await lotForProperty(form.property.id);
  const regions = regionsFor(lot);
  const areaOf = spots.map((s) => areaForPoint([s.lng, s.lat], regions));
  const answers = {
    ...answersFromSpots(form.answers, spots, (s) => areaOf[spots.indexOf(s)] ?? null),
    // Saved as they were added, never taken from what was sent.
    photos: form.answers.photos,
    photo_areas: form.answers.photo_areas,
  };

  const now = new Date().toISOString();
  const { error: intakeError } = await form.admin
    .from("evaluation_intakes")
    .update({ answers: answers as unknown as Json, submitted_at: now, submitted_by: "client", updated_at: now })
    .eq("id", form.id);
  if (intakeError) return { ok: false, error: "Could not save that. Try again in a moment." };

  // Each spot priced on its own, at its own size: traced if they drew round
  // it, else the picture, else this business's measured jobs, else a share
  // of the lot. Sizes are never pooled across spots.
  const [catalog, priors, freshAi, forward] = await Promise.all([
    estimateCatalogFor(form.admin, form.organizationId),
    priorsPending,
    aiPending,
    forwardSetupFor(form.admin, form.organizationId, form.property),
  ]);
  const freshByIndex = new Map(freshAi.map((a) => [a.index, a]));
  const read: AiSpotSize[] = aiSpots.flatMap((s) => {
    const read = freshByIndex.get(s.index);
    if (read) return [read];
    const kept = keptByKey.get(s.key);
    return kept ? [{ index: s.index, areaSqft: kept.areaSqft, count: kept.count, confidence: kept.confidence, notes: kept.notes }] : [];
  });
  // Trusted as much as the client says the photo deserves.
  const ai = trustPictureReadings(read, form.photoFlags);
  // Kept for next time: this map's readings only, so a moved pin's old one goes.
  const aiReadings: AiReadingCache = {
    readings: read.map((a) => ({ key: aiSpots[a.index].key, areaSqft: a.areaSqft, count: a.count, confidence: a.confidence, notes: a.notes })),
    runs,
  };
  const spotInputs: SpotInput[] = spots.map((s, index) => ({
    index,
    choices: s.choices,
    tracedSqft: outlineAreaSqft(s.outline),
    area: areaOf[index] ?? null,
  }));
  const { price, sizing } = priceSpots({ spots: spotInputs, ai, priors, lot, catalog, forward: forward ?? undefined });
  // The picture's own reading is kept with each spot even when a traced
  // outline set the price, so the office sees what to check at the visit.
  const aiByIndex = new Map(ai.map((a) => [a.index, a]));
  const kept: EstimateSizing[] = sizing.map((s) => {
    const read = aiByIndex.get(s.index);
    return { ...s, aiNote: read?.notes || null, aiConfidence: read?.confidence ?? null };
  });
  const row = {
    organization_id: form.organizationId,
    job_id: form.jobId,
    spots: spots as unknown as Json,
    price: price as unknown as Json,
    sizing: kept as unknown as Json,
    ai_readings: aiReadings as unknown as Json,
    total_cents: price.totalCents,
    deposit_cents: depositCents(price.totalCents),
    updated_at: now,
  };
  let saving: Partial<typeof row> & Omit<typeof row, "sizing" | "ai_readings"> = row;
  let { error } = await form.admin.from("job_estimates").upsert(saving, { onConflict: "job_id" });
  for (const column of ["ai_readings", "sizing"] as const) {
    if (!error || !new RegExp(column).test(error.message)) continue;
    // That column (migration 0382 or 0383) isn't on this database yet. The
    // price is what the client needs; save it without that column rather
    // than lose their map, and say so in the log so the migration gets run.
    log.warn("estimate.column_missing", { jobId: form.jobId, column, error: error.message });
    const { [column]: _unsaved, ...without } = saving;
    void _unsaved;
    saving = without;
    ({ error } = await form.admin.from("job_estimates").upsert(saving, { onConflict: "job_id" }));
  }
  if (error) {
    log.error("estimate.save_failed", { jobId: form.jobId, error: error.message });
    return { ok: false, error: "Could not work out your estimate. Try again in a moment." };
  }

  await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "map_sent", jobId: form.jobId });
  log.info("estimate.sent", {
    jobId: form.jobId,
    spots: spots.length,
    totalCents: price.totalCents,
    // How many spots each source sized, to see how often the picture lands in time.
    sources: sizing.map((s) => s.source).join(","),
  });
  notifyJobTeam(
    form.jobId,
    "proposal_responses",
    `A client marked ${spots.length} ${spots.length === 1 ? "spot" : "spots"} on their map pre-evaluation. Estimate ${dollars(price.totalCents)}.`,
    { dedupeKey: `estimate-${form.jobId}-${now}` }
  ).catch(() => {});
  revalidatePath(`/jobs/${form.jobId}`);
  return { ok: true };
}

/**
 * Paying, one of two ways, either of which comes before anybody drives out:
 *
 * - "deposit": a third of the estimate, which holds the job and comes with
 *   the basic evaluation visit;
 * - a tier id: an evaluation, for somebody not ready to commit. While
 *   evaluations are free (the Christmas special) it is booked with no card.
 *
 * Both are recorded against the job when Stripe says they landed, so the
 * proposal after the visit asks only for the rest: the evaluation fee comes
 * off the job like the deposit does. Afterwards they pick the visit time.
 */
export async function startEstimatePayment(input: { token: string; pay: string }): Promise<Result<{ url: string }>> {
  const form = await formFor(input.token);
  if (!form) return { ok: false, error: LINK_GONE };
  if (form.cancelled) return { ok: false, error: "This visit was cancelled. Give us a call to book again." };
  if (!form.test && !isStripeConfigured) return { ok: false, error: "Card payments aren't switched on yet. Give us a call." };

  const { data: estimate } = await form.admin
    .from("job_estimates")
    .select("id, deposit_cents, paid_at")
    .eq("job_id", form.jobId)
    .maybeSingle();
  if (!estimate) return { ok: false, error: "Send your map first, then your estimate shows here." };
  if (estimate.paid_at) return { ok: false, error: "You've already paid. Thank you!" };

  let choice: "deposit" | "evaluation";
  // Only an evaluation has a tier: after a deposit, the first visit is the work.
  let tierId: TierId | null;
  let amountCents: number;
  let description: string;
  if (input.pay === "deposit") {
    if (!(estimate.deposit_cents > 0)) return { ok: false, error: "We need to see this one before we can price it. Book an evaluation instead." };
    choice = "deposit";
    tierId = null;
    amountCents = estimate.deposit_cents;
    description = "Deposit, one third of your estimate";
  } else {
    // Prices come from the business's settings, never from the page.
    const tier = isTierId(input.pay) ? tierById(await tiersForOrganization(form.organizationId), input.pay) : null;
    if (!tier) return { ok: false, error: "Pick one of the evaluations." };
    choice = "evaluation";
    tierId = tier.id;
    amountCents = tier.priceCents;
    description = `${tier.name} (comes off your project if you go ahead)`;
  }

  // A free evaluation (the Christmas special) needs no card: it is kept as
  // booked, with nothing charged, and they go straight on to picking the time.
  if (choice === "evaluation" && amountCents === 0 && !form.test) {
    const now = new Date().toISOString();
    const { error } = await form.admin
      .from("job_estimates")
      .update({ accepted_at: now, choice, evaluation_tier: tierId, charged_cents: 0, paid_at: now, updated_at: now })
      .eq("id", estimate.id)
      .is("paid_at", null);
    if (error) return { ok: false, error: "Couldn't save that. Try again." };
    await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "pay_started", jobId: form.jobId, detail: "free_evaluation" });
    await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "paid", jobId: form.jobId, detail: "free_evaluation" });
    notifyJobTeam(form.jobId, "proposal_responses", "A client booked a free evaluation (Christmas special). They pick the visit time next.", {
      dedupeKey: `estimate-free-eval-${estimate.id}`,
    }).catch(() => {});
    revalidatePath(`/jobs/${form.jobId}`);
    return { ok: true, url: schedulePath(input.token) };
  }

  // A test run: the choice is kept as if it were paid, with nothing charged,
  // and they go straight on to picking the day, as they would after paying.
  if (form.test) {
    const now = new Date().toISOString();
    const { error } = await form.admin
      .from("job_estimates")
      .update({ accepted_at: now, choice, evaluation_tier: tierId, charged_cents: amountCents, paid_at: now, updated_at: now })
      .eq("id", estimate.id);
    if (error) return { ok: false, error: "Couldn't save that. Try again." };
    await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "pay_started", jobId: form.jobId, detail: tierId ?? "deposit" });
    await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "paid", jobId: form.jobId, detail: tierId ?? "deposit" });
    log.info("estimate.test_paid", { jobId: form.jobId, choice, tierId, amountCents, description });
    return { ok: true, url: schedulePath(input.token) };
  }

  const baseUrl = await outboundBaseUrl();
  const contact = await getJobCustomerContact(form.jobId);
  if (!baseUrl || !contact) return { ok: false, error: "Couldn't open the payment page. Give us a call." };
  const existing = contact.customerId ? await stripeCustomerFor(contact.customerId) : null;
  const fee = surchargeCents(amountCents);

  try {
    const session = await stripeClient().checkout.sessions.create({
      mode: "payment",
      ...NO_PAY_LATER,
      ...(existing ? { customer: existing } : { customer_email: contact.email || undefined, customer_creation: "always" as const }),
      line_items: [
        { price_data: { currency: "usd", unit_amount: amountCents, product_data: { name: description } }, quantity: 1 },
        ...(fee > 0
          ? [
              {
                price_data: {
                  currency: "usd",
                  unit_amount: fee,
                  product_data: { name: SURCHARGE_LABEL, description: "What the card processor charges to take a card payment." },
                },
                quantity: 1,
              },
            ]
          : []),
      ],
      // Straight on to picking the first day: the start day, or the evaluation.
      success_url: `${absolute(baseUrl, schedulePath(input.token))}?paid=1`,
      cancel_url: absolute(baseUrl, estimatePath(input.token)),
      metadata: {
        organization_id: form.organizationId,
        // On the job, so it counts towards what the proposal after the visit asks for.
        job_id: form.jobId,
        estimate_id: estimate.id,
        // What this checkout is for, so the webhook records what was paid
        // even if they started another one meanwhile.
        estimate_choice: choice,
        ...(tierId ? { estimate_tier: tierId } : {}),
        work_cents: String(amountCents),
        surcharge_cents: String(fee),
      },
    });
    if (!session.url) throw new Error("Stripe returned no checkout link.");

    const now = new Date().toISOString();
    await form.admin
      .from("job_estimates")
      .update({ accepted_at: now, choice, evaluation_tier: tierId, charged_cents: amountCents, checkout_session_id: session.id, updated_at: now })
      .eq("id", estimate.id);
    await recordFunnelStep(form.admin, {
      organizationId: form.organizationId,
      step: "pay_started",
      jobId: form.jobId,
      detail: tierId ?? "deposit",
    });
    notifyJobTeam(
      form.jobId,
      "proposal_responses",
      choice === "deposit"
        ? `A client accepted their estimate and is paying the ${dollars(amountCents)} deposit.`
        : `A client is booking a paid evaluation (${description.split(" (")[0]}, ${dollars(amountCents)}).`,
      { dedupeKey: `estimate-pay-${estimate.id}-${choice}-${tierId}` }
    ).catch(() => {});
    return { ok: true, url: session.url };
  } catch (err) {
    log.error("estimate.checkout_failed", { jobId: form.jobId, error: err instanceof Error ? err.message : String(err) });
    return { ok: false, error: "Couldn't open the payment page. Try again, or give us a call." };
  }
}

/**
 * After a deposit, the day they'd like the crew to start. A preference the
 * team confirms with them, not a booking: it goes on the estimate for the
 * scheduler to read, and the team is told to confirm it.
 */
export async function chooseStartDay(input: { token: string; day: string }): Promise<Result> {
  const form = await formFor(input.token);
  if (!form) return { ok: false, error: LINK_GONE };
  const { data: estimate } = await form.admin.from("job_estimates").select("id, choice, paid_at").eq("job_id", form.jobId).maybeSingle();
  if (!estimate?.paid_at || estimate.choice !== "deposit") return { ok: false, error: "Your deposit hasn't come through yet. Give it a minute and try again." };

  const notice = await getBookingNotice(form.organizationId);
  if (!isStartDayOption(input.day, new Date(), notice.timeZone)) return { ok: false, error: "Pick one of the days shown." };

  const { error } = await form.admin
    .from("job_estimates")
    .update({ start_day: input.day, updated_at: new Date().toISOString() })
    .eq("id", estimate.id);
  if (error) return { ok: false, error: "Couldn't save that day. Try again in a moment." };

  await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "visit_booked", jobId: form.jobId, detail: "start_day" });
  notifyJobTeam(form.jobId, "proposal_responses", `A deposit client would like to start on ${dayOnly(`${input.day}T12:00:00Z`)}. Confirm the day with them.`, {
    dedupeKey: `start-day-${estimate.id}-${input.day}`,
  }).catch(() => {});
  revalidatePath(`/jobs/${form.jobId}`);
  return { ok: true };
}

/**
 * One tap under the map's photo: "Not up to date?" or "Not my property?".
 * Kept on their form, the team is told, and the estimate leans less on the
 * picture from then on (trustPictureReadings). Never in their way: it can't
 * fail loudly, and tapping it twice is the same as once.
 */
export async function flagMapPhoto(input: { token: string; kind: "outdated" | "wrong_property"; photo: string | null }): Promise<Result> {
  if (input.kind !== "outdated" && input.kind !== "wrong_property") return { ok: false, error: "Unknown." };
  const form = await formFor(input.token);
  if (!form) return { ok: false, error: LINK_GONE };
  const column = input.kind === "outdated" ? ("photo_outdated_at" as const) : ("wrong_property_at" as const);
  const photo = input.photo?.replace(/[^\w ,.()-]/g, "").slice(0, 80) || null;
  const { data: updated } = await form.admin
    .from("evaluation_intakes")
    .update(
      input.kind === "outdated"
        ? { photo_outdated_at: new Date().toISOString(), photo_seen: photo }
        : { wrong_property_at: new Date().toISOString(), photo_seen: photo }
    )
    .eq("id", form.id)
    .is(column, null)
    .select("id");
  if (updated && updated.length > 0) {
    notifyJobTeam(
      form.jobId,
      "client_messages",
      input.kind === "outdated"
        ? `A client says the aerial photo of their property looks out of date${photo ? ` (${photo})` : ""}. Check the sizes at the visit.`
        : "A client says the map isn't showing their property. Check the address before the visit.",
      { dedupeKey: `photo-flag-${form.id}-${input.kind}` }
    ).catch(() => {});
    revalidatePath(`/jobs/${form.jobId}`);
  }
  return { ok: true };
}

/** The first spot tapped on the map: counted on the admin Funnel page, where most of the map's drop-off is before it. */
export async function recordMapTapped(token: string): Promise<void> {
  const form = await formFor(token);
  if (!form) return;
  await recordFunnelStep(form.admin, { organizationId: form.organizationId, step: "map_tapped", jobId: form.jobId });
}

/** A question about the estimate, on the job's thread with the client, and to the team. */
export async function askEstimateQuestion(input: { token: string; body: string }): Promise<Result> {
  const body = input.body.trim().slice(0, 2000);
  if (!body) return { ok: false, error: "Write your question first." };
  const form = await formFor(input.token);
  if (!form) return { ok: false, error: LINK_GONE };

  const contact = await getJobCustomerContact(form.jobId).catch(() => null);
  const { error } = await form.admin.from("job_messages").insert({
    job_id: form.jobId,
    organization_id: form.organizationId,
    channel: "external",
    author_type: "client",
    author_name: contact?.customerName?.trim() || "Client",
    body,
    reference_label: "Their estimate",
    reference_kind: "proposal",
  });
  if (error) return { ok: false, error: "Couldn't send that. Try again in a moment." };

  notifyJobTeam(form.jobId, "client_messages", `A client asked about their estimate: "${body.slice(0, 280)}"`).catch(() => {});
  revalidatePath(`/jobs/${form.jobId}`);
  revalidatePath(`/conversations/job/${form.jobId}`);
  return { ok: true };
}
