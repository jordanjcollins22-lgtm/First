"use server";

import { revalidatePath } from "next/cache";

import { randomUUID } from "node:crypto";
import { revalidateJobViews } from "@/lib/revalidate-job";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/team";
import {
  describeDiff,
  diffScope,
  regenDecision,
  statusAfterRegen,
  priceAfterRegen,
  type ProposalStatus,
} from "@/lib/evaluation-resubmit";
import { getCurrentOrganizationId } from "@/lib/data/organizations";
import { fertilizerBlock } from "@/lib/data/fertilizer-guard";
import { forwardPriceForJob } from "@/lib/data/forward-price";
import { requestMeasurements } from "@/lib/data/measurement-request";
import { deliverApproval, queueApproval } from "@/lib/data/outbound-approvals";
import { isOwnerLevel } from "@/lib/roles";
import { isAccountManager } from "@/lib/affiliate-roles";
import { markUpProposal, readSameDay, readSameDayMarkup, withSameDay } from "@/lib/same-day-offer";
import { staleAfter } from "@/lib/outbound-approval";
import { proposalReadyEmail } from "@/lib/proposal-ready-email";
import { proposalPath } from "@/lib/proposal-flow";
import { outboundBaseUrl } from "@/lib/base-url";
import { senderFor } from "@/lib/email/send";
import { getJobCustomerContact } from "@/lib/job-customer";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCanvasDesignForJob } from "@/lib/data/canvas-design";
import { getCanvasCatalog } from "@/lib/data/canvas-catalog";
import { serviceTypeById } from "@/components/canvas/service-catalog";
import { formatMeasurements, zoneMeasurements } from "@/lib/proposal-pricing";
import { type JobEstimate } from "@/lib/job-estimate";
import { priceSiteMap } from "@/lib/job-price";
import { feesForJobs } from "@/lib/data/job-fee";
import { DEFAULT_SALT_SETTINGS } from "@/lib/salt";
import { combinedSaltingValues, repriceSaltingScope, saltingAreas, saltingScope } from "@/lib/salting";
import { travelForProperty } from "@/lib/data/job-travel";
import { scopesForZones, serviceLabelFor, type ZoneScopeInput } from "@/lib/zone-scope";
import { CANVAS_WIDTH, CANVAS_HEIGHT } from "@/lib/canvas-dimensions";
import type { WorkZone } from "@/components/canvas/types";
import type { ProposalSiteImageTransform, ProposalZoneSnapshot } from "@/types/domain";
import type { Database, Json } from "@/lib/supabase/database.types";
import { addonFromForm, readAddons, setAddon, withAddons, type ProposalAddon } from "@/lib/proposal-addons";
import { listScopeRecommendations, zonesForReview } from "@/lib/data/scope-reviews";
import { reviewBlocker, reviewsFor } from "@/lib/scope-review";
import { zeroPriceBlocker } from "@/lib/proposal-guard";
import { DEFAULT_VALID_DAYS, expiryOf, isValidDays } from "@/lib/proposal-validity";
import { zoneTagFor } from "@/lib/zone-types";

function generateToken(): string {
  return randomUUID().replace(/-/g, "");
}

/**
 * What came of asking for a new snapshot.
 *
 * A result rather than a throw or a bare null: this is called from a button
 * an evaluator presses on a driveway, and "nothing happened" with no reason
 * is what let a proposal sit on the wrong service for a week.
 */
export type GenerateOutcome =
  | { ok: true; token: string; changes: string[]; unchanged: boolean; note: string | null }
  | { ok: false; reason: "no_design" | "no_services" }
  | { ok: false; reason: "needs_confirmation"; confirm: string | null }
  /** The rebuild itself failed. The message is what went wrong, for the person looking at the button. */
  | { ok: false; reason: "failed"; message: string };

/**
 * Snapshots the current site map into a proposal awaiting an account
 * manager's approval — price and scope text are frozen at this moment (see
 * the migration's comment for why). Keeps the same shareable token across
 * regenerations, but resets any prior client response and drops it back to
 * "needs_approval", since a changed scope/price has to go through review
 * again before a client sees it.
 *
 * Runs when an evaluation is submitted, and again every time it is
 * resubmitted — a site map corrected an hour later has to be able to reach
 * the paperwork, which for a long time it could not.
 *
 * Reports why nothing happened rather than returning a bare null: no site
 * map, no zone with a service on it, or an accepted proposal that needs
 * somebody to agree before it is torn up. Pass `force` for that last one.
 */
export async function generateProposal(
  jobId: string,
  /** live: a draft built while the evaluator is still on site, as each area goes in. It asks nobody for anything. */
  options: { force?: boolean; live?: boolean } = {}
): Promise<GenerateOutcome> {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Not signed in.");

  const [design, catalog, organizationId] = await Promise.all([
    getCanvasDesignForJob(jobId),
    getCanvasCatalog(),
    getCurrentOrganizationId(),
  ]);
  if (!design) return { ok: false, reason: "no_design" };

  const zones = (design.zones as unknown as WorkZone[]).filter((z) => z.service);
  if (zones.length === 0) return { ok: false, reason: "no_services" };

  const pricingBy = new Map(catalog.servicePricing.map((p) => [p.service_type_id, p]));

  // Worked out for the whole plan at once rather than a zone at a time. The
  // crew does the same thing in every lawn area and the same thing in every
  // bed, so the paragraph belongs to the service and every area of it gets the
  // same one. A note typed on one area during the evaluation still wins for
  // that area, because it was written about that area.
  const scopeInputs: ZoneScopeInput[] = zones.map((zone) => {
    const def = zone.service ? serviceTypeById(zone.service.typeId) : undefined;
    // A service this business invented has no built-in definition, and its
    // name lives on the pricing row. Without this the label fell through to
    // the raw `custom-<uuid>` and the client read a database id.
    const pricingRow = zone.service ? pricingBy.get(zone.service.typeId) : undefined;
    return {
      serviceId: zone.service?.typeId ?? null,
      def,
      pricing: pricingRow ? { name: pricingRow.name, scopeTemplate: pricingRow.scope_template } : undefined,
      values: zone.service?.values ?? {},
      // The evaluator's note is for us, not the client. It used to go here
      // and straight onto the proposal. It stays on the design, and what
      // the client reads is the recommendation the office approved.
      notes: undefined,
    };
  });
  const scopeTexts = scopesForZones(scopeInputs);
  const approved = new Map(
    (await listScopeRecommendations(jobId).catch(() => []))
      .filter((r) => r.status === "approved")
      .sort((a, b) => a.round - b.round)
      .map((r) => [r.zoneName, r.recommendedText])
  );

  // Each area's own price, then the estimate around them: hours, crew, the
  // drive from the shop every day and to the supplier, the materials, in
  // whole hours and never under the gross profit floor after the fee.
  // Travel and the rest are shared across the areas, so they still add up.
  const supabaseForEstimate = await createClient();
  const { data: place } = await supabaseForEstimate
    .from("jobs")
    .select("property:properties(lat, lng)")
    .eq("id", jobId)
    .maybeSingle();
  const point = (place as unknown as { property: { lat: number | null; lng: number | null } | null } | null)?.property;
  const [travel, fees] = await Promise.all([
    travelForProperty(supabaseForEstimate, organizationId, point?.lat != null && point?.lng != null ? { lat: point.lat, lng: point.lng } : null).catch(
      (err: unknown) => {
        console.error("[proposal] travel failed:", jobId, err);
        return { toSiteMinutes: null, fromSiteMinutes: null, pickupExtraMinutes: null, from: null, pickupFrom: null, notes: ["Drive time could not be worked out."] };
      }
    ),
    feesForJobs(supabaseForEstimate, organizationId, [jobId]),
  ]);
  const priced = priceSiteMap({
    zones,
    catalog,
    travel,
    feePct: fees.get(jobId)?.pct ?? 0,
    labelFor: (zone, index) => {
      const measured = zoneMeasurements(zone);
      return { service: serviceLabelFor(scopeInputs[index].def, scopeInputs[index].pricing), sizeLabel: measured ? formatMeasurements(measured, zone) : null };
    },
  });
  // The salting areas folded into the first carry nothing of their own.
  const estimate: JobEstimate = {
    ...priced.estimate,
    salting: priced.salting.filter((s, index): s is NonNullable<typeof s> => s != null && (s.totalCents > 0 || priced.salting.findIndex((x) => x != null) === index)),
  };
  const areaPrices = priced.areaPricesCents;
  const total = priced.totalCents / 100;
  const own = zones.map((_, index) => ({ hasMissingTiming: priced.hasMissingTiming[index], hasUnknownMaterialCost: priced.hasUnknownMaterialCost[index] }));

  // Every salting area at the house is one line: one price, the areas named
  // together, drawn together on the map, every photo. Written out once on
  // the first salting area; the rest are part of it.
  const saltIndexes = zones.map((_, index) => index).filter((index) => priced.salting[index] != null);
  const firstSalt = saltIndexes[0] ?? -1;
  const saltValues = saltIndexes.map((index) => zones[index].service?.values ?? {});
  const saltingText =
    firstSalt < 0
      ? ""
      : repriceSaltingScope(
          saltingScope(combinedSaltingValues(saltValues), catalog.salt ?? DEFAULT_SALT_SETTINGS, undefined, saltingAreas(saltValues)),
          areaPrices[firstSalt]
        );

  const scopeSnapshot: ProposalZoneSnapshot[] = zones.flatMap((zone, index): ProposalZoneSnapshot[] => {
    if (priced.salting[index] && index !== firstSalt) return [];
    const salting = index === firstSalt;
    const def = scopeInputs[index].def;
    const pricingRow = zone.service ? pricingBy.get(zone.service.typeId) : undefined;
    const pricing = scopeInputs[index].pricing;
    // Priced one area at a time as well as all together, so that a client who
    // later asks to drop an area can be shown the price they were quoted
    // minus that area — rather than whatever today's rate card would say.
    const areaCost = own[index];
    return [{
      zoneName: zone.name,
      zoneTag: zoneTagFor({
        zoneTag: zone.zoneTag,
        serviceTypeId: zone.service?.typeId,
        values: zone.service?.values,
        serviceLabel: serviceLabelFor(def, pricing),
        zoneName: zone.name,
      }),
      serviceLabel: serviceLabelFor(def, pricing),
      // Salting says its price in its words: at the price it came to.
      // Salting in its own area's words: a walkway is not "on the driveway"
      // because a driveway on the same job came first.
      scopeText: approved.get(zone.name) ?? (salting ? saltingText : scopeTexts[index]),
      photoPaths: salting ? saltIndexes.flatMap((i) => zones[i].service?.photos ?? []) : (zone.service?.photos ?? []),
      points: zone.points,
      ...(salting && saltIndexes.length > 1 ? { shapes: saltIndexes.slice(1).map((i) => zones[i].points) } : {}),
      color: zone.color,
      facts: zoneFacts(zone),
      // With its share of the travel: the areas add up to the total.
      priceCents: areaPrices[index],
      // A service with no timing on it, or a material we have no cost for,
      // means this number is not something the costing fully produced.
      priceDerived: !areaCost.hasMissingTiming && !areaCost.hasUnknownMaterialCost,
      // Who a client will actually meet, frozen with the rest of the quote.
      performedBy: pricingRow?.performed_by === "partner" ? "partner" : "own",
      partnerName: pricingRow?.partner_name ?? null,
    }];
  });

  const siteImageTransform: ProposalSiteImageTransform | null = design.image_path
    ? {
        x: design.image_x,
        y: design.image_y,
        scale: design.image_scale,
        rotation: design.image_rotation,
        canvasWidth: CANVAS_WIDTH,
        canvasHeight: CANVAS_HEIGHT,
      }
    : null;

  const supabase = await createClient();
  const { data: existing, error: existingError } = await supabase
    .from("job_proposals")
    .select("token, status, responded_at, approved_at, scope_snapshot, total_cost")
    .eq("job_id", jobId)
    .maybeSingle();
  if (existingError) throw existingError;

  // A price typed in by hand outlives a rebuild that could not price the
  // zones. Saying so is the difference between "nothing changed" and "the
  // services have no hours on them", which is the thing to go and fix.
  const price = priceAfterRegen(total, existing ? { totalCost: existing.total_cost == null ? null : Number(existing.total_cost) } : null);
  const priceNote = price.kept
    ? `Price kept at $${price.total.toLocaleString()}: the costing could not price these zones (no hours or measurement on the service), so the hand-set price stands.`
    : null;

  // Regenerating clears a client's acceptance. That is right — they agreed to
  // work that is no longer what we are proposing — but it destroys a record
  // of somebody saying yes, so it never happens as a side effect.
  const decision = regenDecision(
    existing
      ? { status: existing.status as ProposalStatus, respondedAt: existing.responded_at }
      : null
  );
  if (!decision.allowed && !options.force) {
    return { ok: false, reason: "needs_confirmation", confirm: decision.confirm };
  }

  const previous = (existing?.scope_snapshot ?? []) as unknown as ProposalZoneSnapshot[];
  // An area priced while the evaluation was going on keeps the services it
  // was priced with, as long as it is the same area with the same answers.
  // Only what is new or changed is priced afresh.
  for (const area of scopeSnapshot) {
    const was = previous.find((p) => p.zoneName === area.zoneName && p.facts != null && p.facts === area.facts);
    if (was?.lines) area.lines = was.lines;
  }
  const token = existing?.token ?? generateToken();
  const nextStatus = statusAfterRegen(
    existing ? { status: existing.status as ProposalStatus, respondedAt: existing.responded_at } : null
  );

  const { error } = await supabase.from("job_proposals").upsert(
    {
      job_id: jobId,
      organization_id: organizationId,
      token,
      // The same token, and — once a client has it — the same live page.
      // Updating a proposal updates what their link shows; it does not take
      // the link away while somebody re-approves it.
      status: nextStatus,
      total_cost: price.total,
      scope_snapshot: scopeSnapshot,
      estimate: estimate as unknown as Database["public"]["Tables"]["job_proposals"]["Row"]["estimate"],
      site_image_path: design.image_path,
      site_image_transform: siteImageTransform,
      generated_at: new Date().toISOString(),
      // A proposal that stays live stays approved — clearing this would leave
      // a sent proposal claiming nobody ever approved it.
      approved_at:
        nextStatus === "sent" ? existing?.approved_at ?? new Date().toISOString() : null,
      responded_at: null,
      client_response_note: null,
    },
    { onConflict: "job_id" }
  );
  if (error) throw error;

  // Priced the forward way straight away, service by service, as the price
  // card prices it, so the job page, the proposal and the card all say the
  // same price from the start. Best effort: the rate card's price above
  // stands if it can't be worked out. Salting keeps its own.
  let forwardPriced = false;
  if (nextStatus === "needs_approval") {
    const forward = await forwardPriceForJob(supabase, organizationId, jobId).catch((err: unknown) => {
      console.error("[proposal] forward price failed:", jobId, err);
      return null;
    });
    if (forward?.ok) {
      const { error: forwardError } = await supabase
        .from("job_proposals")
        .update({ total_cost: forward.totalCents / 100, scope_snapshot: forward.snapshot as unknown as Database["public"]["Tables"]["job_proposals"]["Update"]["scope_snapshot"] })
        .eq("job_id", jobId);
      if (forwardError) console.error("[proposal] forward price not saved:", jobId, forwardError.message);
      else forwardPriced = true;
    }
  }

  revalidateJobViews(jobId);

  // Areas drawn but never measured cannot be priced. The evaluator is
  // asked for them, once per set, and the answer is said here so the person
  // who pressed the button knows an email went (or is waiting to go).
  const asked = options.live ? null : await requestMeasurements(createAdminClient(), {
    jobId,
    zones,
    catalog,
    serviceLabel: (zone) => {
      const def = zone.service ? serviceTypeById(zone.service.typeId) : undefined;
      const row = zone.service ? pricingBy.get(zone.service.typeId) : undefined;
      return serviceLabelFor(def, row ? { name: row.name, scopeTemplate: row.scope_template } : undefined) || null;
    },
  }).catch((err: unknown) => {
    console.error("[proposal] measurements request failed:", jobId, err);
    return null;
  });
  const askedNote = asked?.asked
    ? asked.how === "sent"
      ? `Asked the evaluator by email to measure ${asked.zones.join(", ")}.`
      : asked.how === "queued"
        ? `An email asking the evaluator to measure ${asked.zones.join(", ")} is waiting for approval on My Day.`
        : null
    : null;

  // What actually moved, so "the paperwork is stuck on lawn care" is
  // something the evaluator can check on the spot rather than days later.
  const diff = diffScope(previous, scopeSnapshot);
  return { ok: true, token, changes: describeDiff(diff), unchanged: diff.identical, note: [decision.note, forwardPriced ? null : priceNote, askedNote].filter(Boolean).join(" ") || null };
}

/**
 * An account manager's edits before approving — price, per-zone scope
 * wording, and/or a discount picked from the org's discount catalog.
 * `discountId` is optional so a quick price tweak (e.g. from the Proposals
 * tab) doesn't have to touch it; pass `null` to clear an existing discount.
 * The resolved dollar amount is computed here (percentage-of-subtotal or a
 * flat figure) so display code never has to. Doesn't touch status, so it
 * works whether they're adjusting a draft still awaiting approval or
 * correcting one already sent.
 */
export async function updateProposalDraft(
  jobId: string,
  input: {
    totalCost: number;
    scopeSnapshot: ProposalZoneSnapshot[];
    discountId?: string | null;
  }
) {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Not signed in.");

  const supabase = await createClient();
  const patch: Database["public"]["Tables"]["job_proposals"]["Update"] = {
    total_cost: input.totalCost,
    scope_snapshot: input.scopeSnapshot,
  };
  // The discount as it will stand after this save, so a save that keeps the
  // old discount is judged on the price it actually produces.
  let discountAfter = 0;
  if (input.discountId === undefined) {
    const { data: current } = await supabase.from("job_proposals").select("discount_amount").eq("job_id", jobId).maybeSingle();
    discountAfter = Number(current?.discount_amount ?? 0);
  }

  if (input.discountId === null) {
    patch.discount_id = null;
    patch.discount_kind = null;
    patch.discount_value = null;
    patch.discount_amount = 0;
    patch.discount_reason = null;
  } else if (input.discountId !== undefined) {
    const { data: discount, error: discountError } = await supabase
      .from("discounts")
      .select("id, name, kind, value")
      .eq("id", input.discountId)
      .maybeSingle();
    if (discountError) throw discountError;
    if (!discount) throw new Error("That discount no longer exists.");

    patch.discount_id = discount.id;
    patch.discount_kind = discount.kind;
    patch.discount_value = discount.value;
    patch.discount_amount = discount.kind === "percentage" ? (input.totalCost * discount.value) / 100 : discount.value;
    patch.discount_reason = discount.name;
    discountAfter = Number(patch.discount_amount);
  }

  // Never saved at nothing, draft or sent. A draft at $0 is a draft one
  // click from a $0 quote.
  const blocker = zeroPriceBlocker({ total_cost: input.totalCost, discount_amount: discountAfter });
  if (blocker) throw new Error(blocker);

  const { error } = await supabase.from("job_proposals").update(patch).eq("job_id", jobId);
  if (error) throw error;

  revalidateJobViews(jobId);
}

/** Who the proposal would go to: null when the client has no email on file. */
export type ApproveOutcome = { sendTo: string | null };

/** The sign-off: the Yes. It makes the proposal live on its link. Nothing
 * goes to the client from here: Send to client, beside Preview, does that,
 * straight away, when somebody presses it. */
export async function approveProposal(jobId: string): Promise<ApproveOutcome> {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Not signed in.");

  // Every zone the evaluator wrote on has to have an approved recommendation
  // standing for it. A proposal sent with a zone still under review sends
  // the template wording for that zone, which is not what anybody meant.
  const [design, catalog] = await Promise.all([getCanvasDesignForJob(jobId), getCanvasCatalog()]);
  if (design) {
    const zones = zonesForReview(design.zones as unknown as WorkZone[], catalog.servicePricing);
    const blocker = reviewBlocker(reviewsFor(zones, await listScopeRecommendations(jobId).catch(() => [])));
    if (blocker) throw new Error(blocker);
  }

  const supabase = await createClient();

  // Priced while the evaluator was still on site, and approved only once
  // they have finished: an area added after the yes would not be in it.
  const { data: visit } = await supabase.from("jobs").select("evaluation_status, evaluation_date").eq("id", jobId).maybeSingle();
  if (visit?.evaluation_date && visit.evaluation_status && !["completed", "cancelled"].includes(visit.evaluation_status)) {
    throw new Error("The evaluation is still going on. It can be approved once it is submitted.");
  }

  // The last look at the number before a client sees it.
  const { data: priced } = await supabase.from("job_proposals").select("total_cost, discount_amount").eq("job_id", jobId).maybeSingle();
  if (!priced) throw new Error("There is no proposal on this job to send.");
  const priceBlocker = zeroPriceBlocker(priced);
  if (priceBlocker) throw new Error(priceBlocker);

  // A fertilizer line planned for a day inside Maryland's blackout is not
  // something to promise a client. Quoting in winter for spring is fine:
  // only a start date already set inside the blackout stops it.
  const { data: planned } = await supabase.from("jobs").select("project_start_date, project_end_date").eq("id", jobId).maybeSingle();
  if (planned?.project_start_date) {
    const blackout = await fertilizerBlock(jobId, planned.project_start_date, planned.project_end_date ?? planned.project_start_date);
    if (blackout) throw new Error(`This proposal has fertilizer planned for ${planned.project_start_date}. ${blackout}`);
  }

  // The clock starts now. Seven or fourteen days, whichever was chosen on
  // the draft, and after that it closes on its own.
  const { data: life } = await supabase.from("job_proposals").select("valid_days, total_cost, scope_snapshot, options").eq("job_id", jobId).maybeSingle();
  const validDays = isValidDays(life?.valid_days) ? life.valid_days : DEFAULT_VALID_DAYS;
  const now = new Date();
  // Every proposal going out carries the same-day offer, so its prices go up
  // 10% first (old / 0.9): booking the same day lands back on the price it
  // was worked out at, and the discount costs nothing (Jordan, Dec 6). Once
  // only, and not on one already raised by hand.
  const bumped = life ? markUpProposal(life, now) : null;
  const { error } = await supabase
    .from("job_proposals")
    .update({
      status: "sent",
      approved_at: now.toISOString(),
      valid_days: validDays,
      expires_at: expiryOf(now, validDays).toISOString(),
      ...(bumped ? { total_cost: bumped.total_cost, scope_snapshot: bumped.scope_snapshot as Json, options: bumped.options as unknown as Json } : {}),
    })
    .eq("job_id", jobId)
    .eq("status", "needs_approval");
  if (error) throw error;

  // The job is quoted from this moment. Left at "estimating", every screen
  // that reads the job's own status went on treating it as an evaluation
  // still to be written up.
  await supabase.from("jobs").update({ status: "quoted" }).eq("id", jobId).eq("status", "estimating");

  const contact = await getJobCustomerContact(jobId).catch(() => null);
  revalidateJobViews(jobId);
  return { sendTo: contact?.email?.trim() || null };
}

export type SendOutcome = { ok: true; to: string } | { ok: false; error: string };

/**
 * Send it: the email with the link, the price and how long it stands, to the
 * client, now.
 *
 * Pressing Send to client, after the Preview beside it, is the approval, so
 * it does not wait on My Day. It still goes through the same approval record
 * and the same sender as everything else, marked as decided by whoever
 * pressed it, so the client's message log and the proposal's sent date read
 * the same as any other send.
 */
export async function sendProposalToClient(jobId: string): Promise<SendOutcome> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Not signed in." };
  if (!isOwnerLevel(profile.roles) && !profile.roles.includes("admin") && !isAccountManager(profile.roles)) {
    return { ok: false, error: "Only an owner, admin or account manager can send a proposal." };
  }
  const supabase = await createClient();
  const { data: proposal } = await supabase.from("job_proposals").select("status, approved_at").eq("job_id", jobId).maybeSingle();
  if (!proposal) return { ok: false, error: "There is no proposal on this job." };
  if (proposal.status !== "sent" || !proposal.approved_at) return { ok: false, error: "Say yes to it first." };

  const signedBy = signerOf(profile);
  const admin = createAdminClient();
  const parked = await writeProposalEmail(jobId, new Date(proposal.approved_at), signedBy, `send:${Date.now()}`).catch((err: unknown) => {
    console.error("[proposal] client email not written:", jobId, err);
    return null;
  });
  if (!parked) return { ok: false, error: "Couldn't write the email. Try again." };
  if (parked.emailed === "no_email") return { ok: false, error: "The client has no email on file. Copy the link and text it to them." };

  const { data: row } = await admin.from("outbound_approvals").select("*").eq("id", parked.id).maybeSingle();
  if (!row) return { ok: false, error: "Couldn't send it. Try again." };
  const sent = await deliverApproval(admin, row, profile.id);
  revalidateJobViews(jobId);
  revalidatePath("/pipeline");
  return sent.ok ? { ok: true, to: parked.to } : { ok: false, error: sent.message };
}

/** The name the email is signed with: the first name of whoever presses Send. */
function signerOf(profile: { first_name?: string | null; full_name?: string | null }): string | null {
  return (profile.first_name || profile.full_name || "").trim().split(/\s+/)[0] || null;
}

export type EmailPreview =
  | { ok: true; to: string; from: string | null; replyTo: string | null; subject: string; text: string }
  | { ok: false; error: string; noEmail?: boolean };

/**
 * The email Send to client would send, word for word, before it is sent.
 * Written by the same code as the real one, signed by whoever is looking,
 * because they are the one who would press Send. Nothing is saved.
 */
export async function previewProposalEmail(jobId: string): Promise<EmailPreview> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Not signed in." };
  if (!isOwnerLevel(profile.roles) && !profile.roles.includes("admin") && !isAccountManager(profile.roles)) {
    return { ok: false, error: "Only an owner, admin or account manager can send a proposal." };
  }
  const email = await composeProposalEmail(jobId, signerOf(profile)).catch(() => null);
  if (!email) return { ok: false, error: "The client has no email on file. Copy the link and text it to them.", noEmail: true };
  const sender = await senderFor(email.organizationId, "transactional").catch(() => null);
  return { ok: true, to: email.to, from: sender?.from ?? null, replyTo: sender?.replyTo ?? null, subject: email.subject, text: email.text };
}

/**
 * The client's email for a proposal: who it goes to and what it says. Null
 * when there is no email on file or no proposal link to put in it.
 */
async function composeProposalEmail(jobId: string, signedBy: string | null) {
  const admin = createAdminClient();
  const contact = await getJobCustomerContact(jobId);
  const to = contact?.email?.trim();
  if (!contact || !to) return null;

  const [{ data: proposal }, { data: org }, { data: property }] = await Promise.all([
    admin.from("job_proposals").select("token, total_cost, discount_amount, valid_days, expires_at").eq("job_id", jobId).maybeSingle(),
    admin.from("organizations").select("name").eq("id", contact.organizationId).maybeSingle(),
    admin.from("jobs").select("property:properties!inner(address)").eq("id", jobId).maybeSingle(),
  ]);
  if (!proposal?.token) return null;
  const address = (property as unknown as { property: { address: string } } | null)?.property.address ?? "";
  const total = Number(proposal.total_cost ?? 0) - Number(proposal.discount_amount ?? 0);
  const email = proposalReadyEmail({
    clientName: contact.customerName,
    address,
    total,
    discount: Number(proposal.discount_amount ?? 0),
    validDays: isValidDays(proposal.valid_days) ? proposal.valid_days : DEFAULT_VALID_DAYS,
    link: `${await outboundBaseUrl()}${proposalPath(proposal.token)}`,
    businessName: org?.name ?? "",
    signedBy,
  });
  return {
    to,
    toName: contact.customerName,
    customerId: contact.customerId,
    organizationId: contact.organizationId,
    expiresAt: proposal.expires_at,
    subject: email.subject,
    text: email.text,
  };
}

/**
 * The client's copy: the email with the link, the price and how long it
 * stands, written into an approval record ready for the sender. Send to
 * client delivers it at once. A client with no email on file gets nothing
 * written, and whoever pressed Send is told to text the link instead.
 */
async function writeProposalEmail(
  jobId: string,
  approvedAt: Date,
  signedBy: string | null,
  /** Makes each send its own record, so sending it again is possible. */
  sendKey: string
): Promise<{ emailed: "written"; to: string; id: string } | { emailed: "no_email" }> {
  const admin = createAdminClient();
  const email = await composeProposalEmail(jobId, signedBy);
  if (!email) return { emailed: "no_email" };
  const to = email.to;

  const dedupeKey = `proposal_ready:${jobId}:${approvedAt.toISOString()}:${sendKey}`;
  await queueApproval(admin, {
    organizationId: email.organizationId,
    source: "client_reminder",
    kind: "proposal_ready",
    dedupeKey,
    customerId: email.customerId,
    jobId,
    toEmail: to,
    toName: email.toName,
    subject: email.subject,
    body: email.text,
    payload: { reference_id: jobId },
    expiresAt: email.expiresAt ? new Date(email.expiresAt) : staleAfter("proposal_ready", approvedAt),
  });
  const { data: queued } = await admin
    .from("outbound_approvals")
    .select("id")
    .eq("organization_id", email.organizationId)
    .eq("dedupe_key", dedupeKey)
    .maybeSingle();
  if (!queued) return { emailed: "no_email" };
  return { emailed: "written", to, id: queued.id };
}

/** Somebody sent the link themselves, by text or in person. The proposal is sent from now. */
export async function markProposalSent(jobId: string): Promise<void> {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Not signed in.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("job_proposals")
    .update({ sent_at: new Date().toISOString() })
    .eq("job_id", jobId)
    .eq("status", "sent")
    .is("sent_at", null);
  if (error) throw error;
  revalidateJobViews(jobId);
  revalidatePath("/pipeline");
}

/** How long the proposal will stand once it goes out. Set on the draft, before approval. */
export async function setProposalValidity(jobId: string, days: number): Promise<void> {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Not signed in.");
  if (!isValidDays(days)) throw new Error("A proposal is good for 7 or 14 days.");

  const supabase = await createClient();
  const { data: current } = await supabase.from("job_proposals").select("status, approved_at").eq("job_id", jobId).maybeSingle();
  if (!current) throw new Error("There is no proposal on this job.");

  // Already out: the clock is running from the day it was sent, so the new
  // life is measured from then, not from today.
  const patch: Database["public"]["Tables"]["job_proposals"]["Update"] = { valid_days: days };
  if (current.status === "sent" && current.approved_at) patch.expires_at = expiryOf(current.approved_at, days).toISOString();

  const { error } = await supabase.from("job_proposals").update(patch).eq("job_id", jobId);
  if (error) throw error;
  revalidateJobViews(jobId);
}

/** What an area's price is worked out from: its service and its answers. Two the same are the same area to price. */
function zoneFacts(zone: WorkZone): string {
  return JSON.stringify({
    t: zone.service?.typeId ?? null,
    v: zone.service?.values ?? {},
    a: zone.areaSqFt ?? null,
    p: zone.perimeterFt ?? null,
    l: zone.lengthFt ?? null,
    w: zone.widthFt ?? null,
    k: zone.measurementKind ?? null,
  });
}

/**
 * Put an add-on (Christmas lights, say) on a proposal, change it, or take it
 * off with `form: null`. The client sees it as a box to tick when they
 * accept, and its price is added only if they tick it. Only while the
 * proposal is still open: once the client has answered, what they agreed to
 * stands.
 */
export async function saveProposalAddon(
  jobId: string,
  key: string,
  form: {
    name: string;
    price: string;
    areas?: { name: string; price: string }[];
    decorate: string;
    lights: string;
    takedown: string;
    note: string;
  } | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Not signed in." };
  if (!(isOwnerLevel(profile.roles) || profile.roles.includes("admin") || isAccountManager(profile.roles))) {
    return { ok: false, error: "Only the account manager or owner can change this." };
  }

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from("job_proposals")
    .select("status, responded_at, options")
    .eq("job_id", jobId)
    .maybeSingle();
  if (readError) return { ok: false, error: "Couldn't load the proposal. Try again." };
  if (!current) return { ok: false, error: "There is no proposal on this job." };
  if (current.responded_at || (current.status !== "needs_approval" && current.status !== "sent")) {
    return { ok: false, error: "The client already answered this proposal, so it can't change now." };
  }

  const existing = readAddons(current.options);
  let next: ProposalAddon | null = null;
  if (form) {
    const made = addonFromForm({ key, ...form });
    if (typeof made === "string") return { ok: false, error: made };
    // The form has no picture fields, so pictures already on this add-on stay.
    const was = existing.find((a) => a.key === key);
    // Stamped so the newest saved prices become the standard on the next proposal.
    next = {
      ...made,
      ...(was?.imageUrl ? { imageUrl: was.imageUrl } : {}),
      ...(was?.layerUrl ? { layerUrl: was.layerUrl } : {}),
      // Prices typed on a proposal already bumped for the same-day offer are
      // client prices, not the standard, so they are not stamped as one.
      ...(readSameDayMarkup(current.options) ? {} : { savedAt: new Date().toISOString() }),
    };
  }
  const options = withAddons(current.options, setAddon(existing, key, next));

  const { error } = await supabase
    .from("job_proposals")
    .update({ options: (Object.keys(options).length ? options : null) as unknown as Json })
    .eq("job_id", jobId);
  if (error) return { ok: false, error: "Couldn't save it. Try again." };
  revalidateJobViews(jobId);
  return { ok: true };
}

/**
 * The same-day booking bonus's free salting is done (or used up): it stops
 * showing as owed on the client's file and the account manager's home.
 */
export async function markFreeSaltingUsed(jobId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "Not signed in." };
  if (!(isOwnerLevel(profile.roles) || profile.roles.includes("admin") || isAccountManager(profile.roles))) {
    return { ok: false, error: "Only the account manager or owner can change this." };
  }
  const supabase = await createClient();
  const { data: current } = await supabase.from("job_proposals").select("options").eq("job_id", jobId).maybeSingle();
  const record = readSameDay(current?.options);
  if (!record || record.status !== "pending") return { ok: false, error: "There is no free salting on this job." };
  if (record.saltingUsedAt) return { ok: true };
  const options = withSameDay(current?.options, { ...record, saltingUsedAt: new Date().toISOString() });
  const { error } = await supabase.from("job_proposals").update({ options: options as unknown as Json }).eq("job_id", jobId);
  if (error) return { ok: false, error: "Couldn't save it. Try again." };
  revalidateJobViews(jobId);
  return { ok: true };
}
