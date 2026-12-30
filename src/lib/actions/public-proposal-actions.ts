"use server";

import { BANK_ACCOUNT_OPTIONS } from "@/lib/bank-fee";
import { createHash, randomBytes } from "node:crypto";

import { revalidateJobViews } from "@/lib/revalidate-job";
import { headers } from "next/headers";

import { createAdminClient } from "@/lib/supabase/admin";
import { createAndSendInvoice, freshInvoiceLink, limitInvoiceToBank, openInvoiceFor, voidOpenInvoice } from "@/lib/invoicing";
import { zeroPriceBlocker } from "@/lib/proposal-guard";
import { isExpired } from "@/lib/proposal-validity";
import { reportStripeFailure } from "@/lib/data/payments-health";
import { isStripeConfigured } from "@/lib/env";
import { stripeClient, stripeCustomerFor } from "@/lib/stripe-customer";
import { getJobCustomerContact } from "@/lib/job-customer";
import { sendOutbound } from "@/lib/email/outbound";
import { env } from "@/lib/env";
import { collectEmail, isOfflineMethod, offlineConfirmation, offlineThreadNote, type OfflineMethod } from "@/lib/collect-payment";
import { notifyJobTeam } from "@/lib/notifications";
import { reportSaleToMeta } from "@/lib/data/meta-report";
import { reduceScope, type ScopeLine } from "@/lib/objections";
import { amountForPath, confirmationFor, optionById } from "@/lib/acceptance-path";
import { OVER_TIME_METHODS, startProposalCheckout } from "@/lib/proposal-checkout";
import { previewResult, schedulePath } from "@/lib/proposal-flow";
import { isSameSitting } from "@/lib/proposal-views";
import { buildSchedule, checkPlan } from "@/lib/payment-plan";
import type { ProposalZoneSnapshot } from "@/types/domain";
import { applyOption, readOptions } from "@/lib/proposal-options";
import { addonsCents, markChosen, pickAddons, readAddons, withAddons } from "@/lib/proposal-addons";
import { atSigningForSnapshot } from "@/lib/sales/mhic";
import { offerLive, sameDayReason, noFreeSalting, takeOffer, withSameDay } from "@/lib/same-day-offer";
import { dropSameDayIfDue } from "@/lib/data/same-day-offer";
import { isFinalInvoice } from "@/lib/final-invoice";
import { checkTipAmount } from "@/lib/tips";
import type { Json } from "@/lib/supabase/database.types";
import { dollars, firstNameOf, friendCreditFor } from "@/lib/client-referral";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NO_PAY_LATER } from "@/lib/pay-later";

/**
 * The client's Accept/Decline click — no logged-in user exists, so this runs
 * entirely on the service-role client (same pattern as /book). Accepting
 * moves the underlying job to "approved" directly and sends the invoice;
 * nothing else touches that transition today, so this is the one real
 * conversion action.
 */
/** The client already has an invoice to pay; no checkout needs starting. */
class AlreadyInvoiced extends Error {}

export async function respondToProposal(
  token: string,
  response: "accepted" | "declined",
  note: string,
  optionKey?: string | null,
  addonKeys?: string[] | null
) {
  if (response !== "accepted" && response !== "declined") throw new Error("Invalid response.");

  const admin = createAdminClient();
  const { data: proposal, error } = await admin
    .from("job_proposals")
    .select("id, job_id, status, total_cost, discount_amount, discount_reason, sent_at, expires_at, options, scope_snapshot")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!proposal) throw new Error("This proposal link isn't valid.");
  if (proposal.status === "needs_approval") throw new Error("This proposal isn't ready yet, check back soon.");
  if (proposal.status !== "sent") throw new Error("This proposal has already been responded to.");
  // The price stood for a while and that while is over. The morning run
  // will close it; until then the button must not work either.
  if (response === "accepted" && isExpired(proposal.expires_at, new Date())) {
    throw new Error("This proposal has expired. Message us and we will send you a fresh one.");
  }
  // A $0 proposal should never have got this far. If one did, it is not accepted.
  if (response === "accepted" && zeroPriceBlocker(proposal)) {
    throw new Error("This proposal has no price on it yet. Please give us a call before accepting.");
  }

  // Offered more than one way: accepting is accepting one of them, and the
  // proposal takes that one's price and areas before anything is billed.
  const snapshot = (Array.isArray(proposal.scope_snapshot) ? proposal.scope_snapshot : []) as unknown as ProposalZoneSnapshot[];
  const offered = readOptions(proposal.options, snapshot.length);
  let chosen: { totalCost: number; snapshot: ProposalZoneSnapshot[] } | null = null;
  if (response === "accepted" && offered) {
    const option = offered.options.find((o) => o.key === optionKey);
    if (!option) throw new Error("Choose one of the options first.");
    chosen = applyOption(snapshot, option);
  }

  // Add-ons they ticked (Christmas lights, say): their price goes on top of
  // the proposal's, and they are marked as chosen for the crew and the office.
  // Only add-ons that are on the proposal count, so a tampered key adds nothing.
  const addons = readAddons(proposal.options);
  const ticked = response === "accepted" ? pickAddons(addons, addonKeys) : [];
  const baseTotal = chosen ? chosen.totalCost : Number(proposal.total_cost ?? 0);
  const newTotal = baseTotal + addonsCents(ticked) / 100;
  let newOptions: Record<string, unknown> | null = chosen ? { ...(proposal.options as Record<string, unknown>), chosen: optionKey } : null;
  if (response === "accepted" && addons.length) {
    newOptions = withAddons(newOptions ?? proposal.options, markChosen(addons, addonKeys));
  }

  // A friend of a client, booked through that client's share link: their
  // credit comes off now, once, before the same-day 10% is worked out on what
  // is left. Kept on options.friendCredit so it is never given twice.
  let friendDiscount: { discountAmount: number; reason: string } | null = null;
  if (response === "accepted") {
    const friend = await friendCreditOnAccept(admin, proposal, newTotal).catch(() => null);
    if (friend) {
      newOptions = { ...((newOptions ?? proposal.options) as Record<string, unknown>), friendCredit: friend.record };
      friendDiscount = { discountAmount: friend.discountAmount, reason: friend.reason };
      proposal.discount_amount = friend.discountAmount;
      proposal.discount_reason = friend.reason;
    }
  }

  // Accepted on the day it was sent: 10% off and a free salting, as long as
  // they pay today. The 10% goes on the discount so the invoice raised below
  // is already at the lower price. See same-day-offer.ts.
  const now = new Date();
  const live = response === "accepted" ? offerLive(proposal, now) : null;
  let sameDay: { discountAmount: number; reason: string } | null = null;
  if (live) {
    const priorDiscount = Number(proposal.discount_amount ?? 0);
    const owedCents = Math.max(0, Math.round((newTotal - priorDiscount) * 100));
    const record = takeOffer({ owedCents, previousReason: proposal.discount_reason ?? null, endsAt: live.endsAt, now, noSalting: noFreeSalting(proposal.options) });
    if (record.discountCents > 0) {
      newOptions = withSameDay(newOptions ?? proposal.options, record);
      sameDay = { discountAmount: Math.round(priorDiscount * 100 + record.discountCents) / 100, reason: sameDayReason(proposal.discount_reason ?? null) };
    }
  }

  const { error: updateError } = await admin
    .from("job_proposals")
    .update({
      status: response,
      responded_at: now.toISOString(),
      client_response_note: note.trim() || null,
      ...(chosen ? { scope_snapshot: chosen.snapshot as unknown as Json } : {}),
      ...(chosen || ticked.length ? { total_cost: newTotal } : {}),
      ...(newOptions ? { options: newOptions as unknown as Json } : {}),
      ...(friendDiscount && !sameDay ? { discount_amount: friendDiscount.discountAmount, discount_reason: friendDiscount.reason } : {}),
      ...(sameDay ? { discount_amount: sameDay.discountAmount, discount_reason: sameDay.reason } : {}),
    })
    .eq("id", proposal.id);
  if (updateError) throw updateError;
  if (chosen || ticked.length) proposal.total_cost = newTotal;
  if (sameDay) proposal.discount_amount = sameDay.discountAmount;

  notifyJobTeam(
    proposal.job_id,
    "proposal_responses",
    `A client ${response} their proposal${ticked.length ? `, with ${ticked.map((a) => a.name).join(" and ")} added` : ""}${sameDay ? ", on the same day it was sent (10% off and a free salting if they pay today)" : ""}.`,
    { dedupeKey: proposal.id }
  ).catch(() => {
    // Best-effort — the client's response is already recorded.
  });

  if (response === "accepted") {
    const { error: jobError } = await admin.from("jobs").update({ status: "approved" }).eq("id", proposal.job_id);
    if (jobError) throw jobError;

    // The invoice exists from the moment they sign. It does not have to be
    // paid now: the next screen still offers a card form and a payment
    // plan, and a plan voids this and bills its own way. But a client who
    // signs at half past eight and closes the phone has a bill with a pay
    // link in their thread, not a promise waiting on a second decision.
    const owed = Math.max(0, (proposal.total_cost ?? 0) - (proposal.discount_amount ?? 0));
    // Maryland home-improvement work (planting, beds, grading, stone) is
    // billed a deposit of at most a third at signing, never the whole
    // price; the rest is billed as the work is done. Exempt work is billed
    // in full, as before.
    const signing = atSigningForSnapshot(Math.round(owed * 100), chosen ? chosen.snapshot : proposal.scope_snapshot);
    await createAndSendInvoice(proposal.job_id, proposal.id, signing.dueNowCents / 100).catch((err) => {
      console.error("invoice at signing failed:", err);
    });

    // A sale, for the ads to learn from. Off until Meta is connected.
    await reportSaleToMeta(admin, proposal.job_id, Math.round(owed * 100)).catch(() => {});
  }

  // Every screen, not just this job and the list. The pipeline reads the
  // proposal status too, and a card left in the old column is what a client
  // signing looks like when only half the caches are cleared.
  revalidateJobViews(proposal.job_id);
}

// ---------------------------------------------------------------------------
// Questions from the client, before they decide
// ---------------------------------------------------------------------------

/** Results rather than throws — a thrown Server Action loses its message in
 * production and surfaces to a client as an unexplained crash, on the one
 * page where that costs a job. */
export type PublicResult<T = Record<string, never>> =
  | ({ ok: true } & T)
  | { ok: false; message: string };

/**
 * What a client is told when something breaks.
 *
 * Deliberately says nothing. This used to return the underlying message,
 * which meant a missing column or a constraint name went onto a paying
 * customer's screen. The real error is logged where the office can find it;
 * the client gets a sentence they can act on.
 */
function describe(err: unknown): string {
  if (err) console.error("public proposal action failed:", err);
  return "Something went wrong on our end. Please try again, or contact us and we will sort it out.";
}

/** The proposal behind a link, or null. Never leaks why it failed. */
async function proposalForToken(token: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("job_proposals")
    .select("id, job_id, organization_id, status, total_cost, discount_amount, scope_snapshot")
    .eq("token", token)
    .maybeSingle();
  return data;
}

/**
 * Record that a client tapped a question, and whether our answer settled it.
 *
 * Called twice for one objection: once when they open it, and again with
 * `resolved` once they say whether it helped. Two rows would double-count the
 * objection and halve the apparent answer rate, so the second call updates
 * the first.
 */
export async function recordObjection(input: {
  token: string;
  objectionId: string;
  resolution?: "explain" | "payment_plan" | "reduce_scope" | "talk" | null;
  resolved?: boolean | null;
  note?: string | null;
  /** Set by the internal preview, which reads the client's real proposal. */
  preview?: boolean;
}): Promise<PublicResult<{ id: string }>> {
  try {
    if (input.preview) return previewResult();

    const proposal = await proposalForToken(input.token);
    if (!proposal) return { ok: false, message: "This proposal link isn't valid." };

    const admin = createAdminClient();
    const note = input.note?.trim() || null;

    // The open-then-answer pair. Matched on the most recent unanswered row for
    // this objection so a client who opens the same question twice in one
    // sitting does not leave a half-finished row behind.
    const { data: open } = await admin
      .from("proposal_objections")
      .select("id")
      .eq("proposal_id", proposal.id)
      .eq("objection_id", input.objectionId)
      .is("resolved", null)
      .order("raised_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (open?.id) {
      const { error } = await admin
        .from("proposal_objections")
        .update({
          resolution: input.resolution ?? null,
          resolved: input.resolved ?? null,
          note,
        })
        .eq("id", open.id);
      if (error) return { ok: false, message: describe(error) };
      return { ok: true, id: open.id };
    }

    const { data: created, error } = await admin
      .from("proposal_objections")
      .insert({
        organization_id: proposal.organization_id,
        proposal_id: proposal.id,
        objection_id: input.objectionId,
        resolution: input.resolution ?? null,
        resolved: input.resolved ?? null,
        note,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, message: describe(error) };

    // Worth waking somebody for only when we failed to answer it. A client
    // reading the stock answer and moving on is not news.
    if (input.resolved === false || note) {
      notifyJobTeam(
        proposal.job_id,
        "proposal_responses",
        "A client has a question we couldn't answer on their proposal.",
        { dedupeKey: `${proposal.id}:${input.objectionId}` }
      ).catch(() => {});
    }

    return { ok: true, id: created.id };
  } catch (err) {
    return { ok: false, message: describe(err) };
  }
}

/**
 * A client asking to keep only part of the work.
 *
 * Re-prices where every line came off the rate card, and refers to a person
 * where it did not — a hand-entered price, an agreed discount, or a line we
 * never captured a price for. The client is told which happened, because a
 * quote whose number moves on its own is worse than one that takes a day.
 */
export async function requestScopeChange(input: {
  token: string;
  keepZones: string[];
  /** Set by the internal preview, which reads the client's real proposal. */
  preview?: boolean;
}): Promise<PublicResult<{ applied: boolean; newTotalCents: number | null; reviewReason: string | null }>> {
  try {
    if (input.preview) return previewResult();

    const proposal = await proposalForToken(input.token);
    if (!proposal) return { ok: false, message: "This proposal link isn't valid." };
    if (proposal.status !== "sent") {
      return { ok: false, message: "This proposal has already been responded to." };
    }

    const snapshot = (proposal.scope_snapshot ?? []) as unknown as ProposalZoneSnapshot[];
    const lines: ScopeLine[] = snapshot.map((z) => ({
      zoneName: z.zoneName,
      serviceLabel: z.serviceLabel,
      priceCents: z.priceCents ?? null,
      priceDerived: z.priceDerived ?? false,
    }));

    const statedTotalCents = Math.round((proposal.total_cost ?? 0) * 100);
    const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
    const change = reduceScope(lines, input.keepZones, { discountCents, statedTotalCents });

    if (change.droppedNames.length === 0) {
      return { ok: false, message: "Nothing was removed, pick the areas you'd like to keep." };
    }
    if (change.keptNames.length === 0) {
      return { ok: false, message: change.reviewReason ?? "Keep at least one area." };
    }

    const admin = createAdminClient();
    const { error } = await admin.from("proposal_scope_requests").insert({
      organization_id: proposal.organization_id,
      proposal_id: proposal.id,
      kept_zones: change.keptNames,
      dropped_zones: change.droppedNames,
      previous_total_cents: statedTotalCents,
      new_total_cents: change.newTotalCents,
      status: change.auto ? "applied" : "needs_review",
      review_reason: change.reviewReason,
    });
    if (error) return { ok: false, message: describe(error) };

    // Only rewrite the proposal when the price stood on its own. Trimming the
    // scope without a price behind it would leave the client looking at work
    // they did not agree to at a number nobody calculated.
    if (change.auto && change.newTotalCents != null) {
      const keep = new Set(change.keptNames);
      const { error: updateError } = await admin
        .from("job_proposals")
        .update({
          total_cost: change.newTotalCents / 100,
          scope_snapshot: snapshot.filter((z) => keep.has(z.zoneName)),
        })
        .eq("id", proposal.id);
      if (updateError) return { ok: false, message: describe(updateError) };
    }

    notifyJobTeam(
      proposal.job_id,
      "proposal_responses",
      change.auto
        ? "A client trimmed their proposal, the price updated automatically."
        : "A client asked to change their proposal scope. Needs a new price.",
      { dedupeKey: `${proposal.id}:scope` }
    ).catch(() => {});

    revalidateJobViews(proposal.job_id);

    return {
      ok: true,
      applied: change.auto,
      newTotalCents: change.newTotalCents,
      reviewReason: change.reviewReason,
    };
  } catch (err) {
    return { ok: false, message: describe(err) };
  }
}

// ---------------------------------------------------------------------------
// What happens straight after accepting
// ---------------------------------------------------------------------------

/**
 * The client choosing how to pay, and by doing so, when they get booked.
 *
 * Runs on the service-role client: this is a person with an emailed link and
 * no account, which is the same footing as accepting in the first place.
 *
 * Recording the choice on the proposal is what makes this safe to press
 * twice. A phone that resent the request would otherwise raise a second
 * invoice or a second payment plan against the same job.
 */
/**
 * The client would rather pay by cash or check.
 *
 * Nothing is charged. The choice is recorded on the proposal like any other,
 * the invoice from signing is marked as waiting to be collected, and the
 * account manager is emailed at once with whose money, how much and where.
 * The client goes on to pick their day, the same as somebody who paid.
 */
export async function chooseOfflinePayment(input: {
  token: string;
  method: OfflineMethod;
  preview?: boolean;
}): Promise<PublicResult<{ message: string; next: string }>> {
  try {
    if (input.preview) return previewResult();
    if (!isOfflineMethod(input.method)) return { ok: false, message: "Cash or check." };

    const admin = createAdminClient();
    const { data: proposal } = await admin
      .from("job_proposals")
      .select("id, job_id, organization_id, status, total_cost, discount_amount, payment_path, scope_snapshot")
      .eq("token", input.token)
      .maybeSingle();
    if (!proposal) return { ok: false, message: "This proposal link isn't valid." };
    if (proposal.status !== "accepted") return { ok: false, message: "Accept the proposal first." };
    if (proposal.payment_path) return { ok: false, message: "You've already chosen how to pay. We'll be in touch." };
    // The same-day 10% is for paying online that day; cash or check is the full price.
    proposal.discount_amount = (await dropSameDayIfDue(admin, proposal.id, "cash_check")) ?? proposal.discount_amount;

    const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
    // A deposit of at most a third on home-improvement work (Maryland MHIC).
    const amountCents = atSigningForSnapshot(Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents), proposal.scope_snapshot).dueNowCents;
    if (amountCents <= 0) return { ok: false, message: "There is nothing to pay on this one." };

    const { data: claimed } = await admin
      .from("job_proposals")
      .update({ payment_path: "cash_check", payment_path_at: new Date().toISOString() })
      .eq("id", proposal.id)
      .is("payment_path", null)
      .select("id")
      .maybeSingle();
    if (!claimed) return { ok: false, message: "You've already chosen how to pay. We'll be in touch." };

    // The bill exists from signing; if it somehow does not, raise it so
    // there is one thing to mark paid when the money arrives. One raised at a
    // price that no longer stands (the same-day 10% put back) is raised again.
    let open = await openInvoiceFor(proposal.job_id).catch(() => null);
    if (open && Math.abs(Math.round(open.amount * 100) - amountCents) >= 50) {
      await voidOpenInvoice(proposal.job_id).catch((err) => console.error("could not void the stale invoice:", err));
      open = null;
    }
    if (!open) {
      await createAndSendInvoice(proposal.job_id, proposal.id, amountCents / 100).catch((err) =>
        console.error("could not raise the invoice for an offline payment:", err)
      );
      open = await openInvoiceFor(proposal.job_id).catch(() => null);
    }
    if (open) {
      await admin
        .from("invoices")
        .update({ pay_by: input.method, pay_by_requested_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", open.id);
    }

    await admin.from("job_messages").insert({
      job_id: proposal.job_id,
      organization_id: proposal.organization_id,
      channel: "internal",
      author_type: "client",
      author_name: "Client",
      body: offlineThreadNote(input.method, amountCents),
    });

    const manager = await emailCollector({
      organizationId: proposal.organization_id,
      jobId: proposal.job_id,
      amountCents,
      method: input.method,
    }).catch((err) => {
      console.error("could not email the account manager about a cash/check payment:", err);
      return null;
    });

    notifyJobTeam(
      proposal.job_id,
      "proposal_responses",
      `A client accepted and wants to pay by ${input.method}. Arrange to collect it.`,
      { dedupeKey: `${proposal.id}:path` }
    ).catch(() => {});

    revalidateJobViews(proposal.job_id);
    return {
      ok: true,
      message: offlineConfirmation(input.method, amountCents, manager),
      next: schedulePath(input.token),
    };
  } catch (err) {
    console.error("chooseOfflinePayment failed:", err);
    return { ok: false, message: "Couldn't record that. Please try again." };
  }
}

/**
 * Emails whoever collects: the client's account manager, or every account
 * manager when the client has none, or the owners when there are none of
 * those either. Returns the first name to tell the client, if one person.
 */
async function emailCollector(input: { organizationId: string; jobId: string; amountCents: number; method: OfflineMethod }): Promise<string | null> {
  const admin = createAdminClient();
  const [{ data: job }, contact, { data: org }] = await Promise.all([
    admin.from("jobs").select("property_id, properties(address, customers(name, phone, account_manager_id))").eq("id", input.jobId).maybeSingle(),
    getJobCustomerContact(input.jobId),
    admin.from("organizations").select("name").eq("id", input.organizationId).maybeSingle(),
  ]);
  const property = (job as { properties?: { address: string | null; customers?: { name: string; phone: string | null; account_manager_id: string | null } | null } | null } | null)?.properties ?? null;
  const managerId = property?.customers?.account_manager_id ?? null;

  let recipients: { id: string; email: string; first_name: string | null; full_name: string | null }[] = [];
  if (managerId) {
    const { data } = await admin.from("profiles").select("id, email, first_name, full_name").eq("id", managerId).maybeSingle();
    if (data?.email) recipients = [data];
  }
  for (const role of [["account manager"], ["owner", "admin"]]) {
    if (recipients.length > 0) break;
    const { data: roles } = await admin.from("profile_roles").select("profile_id").in("role_name", role);
    const ids = [...new Set((roles ?? []).map((r) => r.profile_id))];
    if (ids.length === 0) continue;
    const { data } = await admin.from("profiles").select("id, email, first_name, full_name").in("id", ids).eq("organization_id", input.organizationId);
    recipients = (data ?? []).filter((p) => p.email);
  }
  if (recipients.length === 0) return null;

  const base = env.appUrl.replace(/\/$/, "");
  await Promise.all(
    recipients.map((p) => {
      const firstName = p.first_name || (p.full_name ?? "").split(" ")[0] || null;
      const mail = collectEmail({
        clientName: contact?.customerName ?? property?.customers?.name ?? "A client",
        amountCents: input.amountCents,
        method: input.method,
        address: property?.address ?? null,
        phone: contact?.phone ?? property?.customers?.phone ?? null,
        jobUrl: `${base}/jobs/${input.jobId}?tab=invoice`,
        managerFirstName: firstName,
      });
      return sendOutbound({
        organizationId: input.organizationId,
        to: p.email,
        toName: p.full_name,
        subject: mail.subject,
        text: mail.text,
        fromName: org?.name ?? "JS Landscaping",
      });
    })
  );
  const only = recipients.length === 1 ? recipients[0] : null;
  return only ? only.first_name || (only.full_name ?? "").split(" ")[0] || null : null;
}

async function payByBankViaInvoice(
  admin: ReturnType<typeof createAdminClient>,
  token: string
): Promise<PublicResult<{ message: string; checkoutUrl?: string; next?: string }>> {
  const { data: proposal } = await admin
    .from("job_proposals")
    .select("id, job_id, status, total_cost, discount_amount, payment_path, paid_at, scope_snapshot")
    .eq("token", token)
    .maybeSingle();
  if (!proposal) return { ok: false, message: "This proposal link isn't valid." };
  if (proposal.status !== "accepted") return { ok: false, message: "Accept the proposal first." };
  if (proposal.paid_at) return { ok: false, message: "This one is already paid. Thank you!" };
  // A plan bills in parts on its own invoices; this is for paying in full.
  if (proposal.payment_path && proposal.payment_path !== "full" && proposal.payment_path !== "cash_check") {
    return { ok: false, message: "You've already chosen how to pay. We'll be in touch." };
  }
  // The same-day 10% holds only if the money starts moving that day.
  proposal.discount_amount = (await dropSameDayIfDue(admin, proposal.id)) ?? proposal.discount_amount;

  const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
  const totalCents = Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents);
  const dueNowCents = atSigningForSnapshot(totalCents, proposal.scope_snapshot).dueNowCents;
  if (!(dueNowCents > 0)) return { ok: false, message: "There is nothing to pay on this one." };

  let open = await openInvoiceFor(proposal.job_id).catch(() => null);
  if (open && Math.abs(Math.round(open.amount * 100) - dueNowCents) >= 50) {
    await voidOpenInvoice(proposal.job_id).catch((err) => console.error("could not void the stale invoice:", err));
    open = null;
  }
  if (!open) {
    await createAndSendInvoice(proposal.job_id, proposal.id, dueNowCents / 100).catch((err) =>
      console.error("could not raise an invoice for a bank payment:", err)
    );
    open = await openInvoiceFor(proposal.job_id).catch(() => null);
  }
  if (!open) return { ok: false, message: "Couldn't open the bank payment. Give us a ring and we'll sort it." };
  // They chose the bank, so the page offers only the bank. Left as it was,
  // the invoice also takes a card with no surcharge, and the business eats
  // the card fee on a payment the client meant to make for free.
  if (!(await limitInvoiceToBank(open.stripeInvoiceId))) {
    return { ok: false, message: "Couldn't open the bank payment. Give us a ring and we'll sort it." };
  }
  const link = await freshInvoiceLink(open);
  if (!link) return { ok: false, message: "Couldn't open the bank payment. Give us a ring and we'll sort it." };

  // Paying in full now, not by check: the office should stop expecting one.
  await admin
    .from("job_proposals")
    .update({ payment_path: "full", payment_path_at: new Date().toISOString() })
    .eq("id", proposal.id);

  return { ok: true, message: "Opening your bank payment…", checkoutUrl: link };
}

export async function choosePaymentPath(input: {
  token: string;
  pathId: string;
  /** How many payments to split it into. Ignored for paying in full. */
  instalments?: number;
  /** Pay over time through Klarna, which pays us in full now. Paying in full only. */
  overTime?: boolean;
  /** Pay from their bank (ACH) on the invoice page, no fee. Paying in full only. */
  byBank?: boolean;
  /**
   * A tip for the crew, in cents, on a final invoice. Card in full only; it is
   * its own line on the checkout and never lands on the job as revenue.
   */
  tipCents?: number;
  /** Set by the internal preview, which reads the client's real proposal. */
  preview?: boolean;
}): Promise<PublicResult<{ message: string; checkoutUrl?: string; next?: string }>> {
  try {
    if (input.preview) return previewResult();

    const admin = createAdminClient();

    // Paying from their bank without the in-page form: the invoice raised at
    // signing is Stripe's own page, and it already takes a US bank account
    // with no fee to the client. Allowed after "cash or check" too, because
    // switching from a check to a bank transfer is exactly who this is for.
    if (input.byBank) return await payByBankViaInvoice(admin, input.token);

    const { data: proposal } = await admin
      .from("job_proposals")
      .select("id, job_id, organization_id, status, total_cost, discount_amount, payment_path, paid_at, scope_snapshot, options")
      .eq("token", input.token)
      .maybeSingle();

    if (!proposal) return { ok: false, message: "This proposal link isn't valid." };
    if (proposal.status !== "accepted") {
      return { ok: false, message: "Accept the proposal first." };
    }
    // Chose to pay in full and never finished: back to the same payment page,
    // not a wall. Only a plan is a choice with something behind it.
    const retrying = proposal.payment_path === "full" && input.pathId === "full" && !proposal.paid_at;
    if (proposal.payment_path && !retrying) {
      return { ok: false, message: "You've already chosen how to pay. We'll be in touch." };
    }
    // The same-day 10% holds only if the money starts moving that day.
    proposal.discount_amount = (await dropSameDayIfDue(admin, proposal.id)) ?? proposal.discount_amount;

    const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
    const context = {
      discountCents,
      totalCents: Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents),
    };

    const option = optionById(context, input.pathId);
    if (!option) return { ok: false, message: "Pick one of the options." };

    // Paying now on Maryland home-improvement work is a deposit of at most
    // a third (MHIC); the rest is billed as the work is done.
    const signing = option.id === "full" ? atSigningForSnapshot(amountForPath(context, option), proposal.scope_snapshot) : null;
    const amountCents = signing ? signing.dueNowCents : amountForPath(context, option);
    if (amountCents <= 0) return { ok: false, message: "There is nothing to pay on this one." };

    // A tip only where the page asked for one, only by card for the whole
    // amount, and only an amount the tip page itself would take.
    // Pay over time is only offered when the booking is signed, never on the
    // bill for finished work.
    if (input.overTime && isFinalInvoice(proposal.options)) {
      return { ok: false, message: "Pay over time is only offered when you sign your booking." };
    }
    let tipCents = 0;
    if ((input.tipCents ?? 0) > 0) {
      if (!isFinalInvoice(proposal.options) || option.id !== "full" || input.overTime) {
        return { ok: false, message: "A tip can only be added to a card payment on your final invoice." };
      }
      const checked = checkTipAmount((input.tipCents ?? 0) / 100);
      if (!checked.ok) return { ok: false, message: checked.message };
      tipCents = checked.cents;
    }
    // A deposit already in is not taken twice: paid_at stays empty after a
    // deposit, because the job is not paid for, so retrying would otherwise
    // raise a second one.
    if (signing?.isDeposit && retrying) {
      const { data: paid } = await admin.from("invoices").select("id").eq("job_id", proposal.job_id).eq("status", "paid").limit(1);
      if ((paid ?? []).length > 0) return { ok: false, message: "Your deposit is in. We'll bill the rest as the work is done." };
    }

    // Claim the choice before doing the work. Two taps on a slow connection
    // otherwise both get past the check above and raise two of everything.
    if (!retrying) {
      const { data: claimed } = await admin
        .from("job_proposals")
        .update({ payment_path: option.id, payment_path_at: new Date().toISOString() })
        .eq("id", proposal.id)
        .is("payment_path", null)
        .select("id")
        .maybeSingle();
      if (!claimed) return { ok: false, message: "You've already chosen how to pay. We'll be in touch." };
    }

    // What is owed right now, and what to call it on their receipt. Paying
    // in full is the whole amount; a plan is its first payment, because a
    // plan whose first payment is left for later is a promise, not a sale.
    let dueNowCents = amountCents;
    let description = signing?.isDeposit ? "Deposit (up to one-third of the contract, Maryland home improvement)" : "Landscaping services";
    let planId: string | null = null;
    let instalmentId: string | null = null;

    if (option.id !== "full") {
      // The invoice raised at signing is for the whole amount; the plan
      // bills in parts from here, so that one goes.
      await voidOpenInvoice(proposal.job_id).catch((err) => console.error("could not void the signing invoice:", err));
      const built = await buildClientPlan({
        organizationId: proposal.organization_id,
        jobId: proposal.job_id,
        proposalId: proposal.id,
        amountCents,
        instalments: input.instalments ?? 3,
        keepsDiscount: option.keepsDiscount,
        schedulesAfterFinalPayment: option.schedulesAfterFinalPayment,
      });
      if (!built.ok) return built;
      dueNowCents = built.firstAmountCents;
      description = `Landscaping services, payment 1 of ${built.instalments}`;
      planId = built.planId;
      instalmentId = built.instalmentId;
    }

    // Checkout rather than an emailed invoice. A card form in front of
    // somebody who has already decided gets paid; a link in an inbox
    // tomorrow is a second decision, and plenty of those never got made.
    let checkoutUrl: string | undefined;

    // Paying in full pays the invoice that already exists. Its hosted page
    // takes a card or Apple Pay just as checkout would, and a second
    // charge alongside an open invoice is how a client pays twice.
    // Not when paying over time: the invoice's own page takes cards, and the
    // client asked for the lender.
    // With a tip the invoice cannot carry it, so it goes and checkout takes
    // the bill and the tip together: one card entry, two lines.
    if (tipCents > 0) {
      await voidOpenInvoice(proposal.job_id).catch((err) => console.error("could not void the invoice for a tipped payment:", err));
    } else if (option.id === "full" && !input.overTime) {
      let open = await openInvoiceFor(proposal.job_id).catch(() => null);
      // An invoice for a price the proposal no longer says (a discount taken
      // off after it went) is voided and raised again at what is owed now.
      if (open && Math.abs(Math.round(open.amount * 100) - dueNowCents) >= 50) {
        await voidOpenInvoice(proposal.job_id).catch((err) => console.error("could not void the stale invoice:", err));
        await createAndSendInvoice(proposal.job_id, proposal.id, dueNowCents / 100).catch((err) => console.error("could not reissue the invoice:", err));
        open = await openInvoiceFor(proposal.job_id).catch(() => null);
      }
      if (open) {
        const link = await freshInvoiceLink(open);
        if (link) checkoutUrl = link;
      }
    }

    try {
      if (checkoutUrl) throw new AlreadyInvoiced();
      const started = await startProposalCheckout({
        token: input.token,
        jobId: proposal.job_id,
        proposalId: proposal.id,
        organizationId: proposal.organization_id,
        amountCents: dueNowCents,
        description,
        planId,
        instalmentId,
        deposit: Boolean(signing?.isDeposit),
        overTime: option.id === "full" && Boolean(input.overTime),
        tip: tipCents > 0 ? await tipRowFor(admin, proposal.job_id, proposal.organization_id, amountCents, tipCents) : null,
      });
      if (started) {
        checkoutUrl = started.url;
        await admin
          .from("job_proposals")
          .update({ checkout_session_id: started.sessionId })
          .eq("id", proposal.id);
      }
    } catch (err) {
      if (err instanceof AlreadyInvoiced) {
        // Nothing to start: the invoice from signing is the payment page.
      } else {
      // Fall through to the invoice. The choice is already recorded, and a
      // payment we could not start is not a reason to lose it.
      //
      // Logged, though. This used to be a bare catch, so the one client whose
      // checkout would not open left no record of why anywhere — and the
      // invoice that was raised instead went out for nothing, which nobody
      // found for five days.
      console.error("proposal checkout would not start:", err);
      // And say so out loud if the reason was Stripe itself. A rolled key
      // costs every payment after it, so the office hears at the first one
      // rather than at the daily check tomorrow.
      reportStripeFailure(proposal.organization_id, err).catch(() => {});
      }
    }

    if (!checkoutUrl && option.id === "full") {
      // Awaited rather than fired off. Whether a client can pay is the whole
      // question this function answers, and answering "we'll be in touch"
      // while both ways of paying have failed is how a sale sits still.
      const billed = await createAndSendInvoice(proposal.job_id, proposal.id, dueNowCents / 100)
        .then(() => true)
        .catch((err) => {
          console.error("falling back to an invoice failed too:", err);
          reportStripeFailure(proposal.organization_id, err).catch(() => {});
          return false;
        });

      if (!billed) {
        // Let go of the claim. It exists to stop a second invoice or a second
        // plan against the same job, and neither was raised — so holding it
        // only locks the client out of the one screen that could take their
        // money. Safe here and nowhere else: the plan branch has a plan.
        await admin
          .from("job_proposals")
          .update({ payment_path: null, payment_path_at: null })
          .eq("id", proposal.id);

        revalidateJobViews(proposal.job_id);
        return {
          ok: false,
          message: "We couldn't start the payment just now. Please try again in a minute.",
        };
      }
    }

    notifyJobTeam(
      proposal.job_id,
      "proposal_responses",
      option.id === "full"
        ? signing?.isDeposit
          ? "A client accepted and is paying the deposit (a third at most, Maryland home improvement). Bill the rest as the work is done."
          : "A client accepted and is paying in full."
        : "A client accepted and set up a payment plan.",
      { dedupeKey: `${proposal.id}:path` }
    ).catch(() => {});

    revalidateJobViews(proposal.job_id);

    return {
      ok: true,
      message: confirmationFor(option),
      checkoutUrl,
      next: schedulePath(input.token),
    };
  } catch (err) {
    return { ok: false, message: describe(err) };
  }
}

/**
 * The plan itself, written without a signed-in user.
 *
 * createPlan in payment-plan-actions is the office's version and needs a
 * profile to attribute it to. Nobody is signed in here, so the rows are
 * written directly with the same schedule maths rather than loosening that
 * function's requirements for everybody.
 */
async function buildClientPlan(input: {
  organizationId: string;
  jobId: string;
  proposalId: string;
  amountCents: number;
  instalments: number;
  keepsDiscount: boolean;
  schedulesAfterFinalPayment: boolean;
}): Promise<
  | {
      ok: true;
      planId: string;
      instalmentId: string | null;
      firstAmountCents: number;
      instalments: number;
    }
  | { ok: false; message: string }
> {
  const admin = createAdminClient();

  const { data: job } = await admin
    .from("jobs")
    .select("properties(customer_id)")
    .eq("id", input.jobId)
    .maybeSingle();
  const customerId =
    (job as unknown as { properties: { customer_id: string } | null } | null)?.properties
      ?.customer_id ?? null;
  if (!customerId) return { ok: false, message: "We couldn't match this to your account." };

  const planInput = {
    totalCents: input.amountCents,
    kind: "instalments" as const,
    // Clamped rather than refused: a number arriving from a form is not worth
    // failing a payment over, and the schedule maths is exact at any count.
    instalments: Math.min(12, Math.max(2, Math.round(input.instalments))),
    interval: "monthly" as const,
  };

  const verdict = checkPlan(planInput);
  if (!verdict.ok) return { ok: false, message: verdict.reason };

  const { data: plan, error } = await admin
    .from("payment_plans")
    .insert({
      organization_id: input.organizationId,
      job_id: input.jobId,
      proposal_id: input.proposalId,
      customer_id: customerId,
      kind: planInput.kind,
      total_cents: planInput.totalCents,
      instalments: planInput.instalments,
      interval: planInput.interval,
      // The client agreed to it on this screen, so it is accepted already.
      status: "accepted",
      accepted_at: new Date().toISOString(),
      keeps_discount: input.keepsDiscount,
      schedules_after_final_payment: input.schedulesAfterFinalPayment,
    })
    .select("id")
    .maybeSingle();

  if (error || !plan) return { ok: false, message: describe(error) };

  const today = new Date();
  const schedule = buildSchedule(planInput);
  const { data: written, error: scheduleError } = await admin
    .from("payment_plan_instalments")
    .insert(
      schedule.map((item) => {
        const due = new Date(today.getTime());
        due.setDate(due.getDate() + item.dueInDays);
        return {
          plan_id: plan.id,
          number: item.number,
          amount_cents: item.amountCents,
          due_on: due.toISOString().slice(0, 10),
          is_deposit: item.isDeposit,
        };
      })
    )
    .select("id, number, amount_cents");
  if (scheduleError) return { ok: false, message: describe(scheduleError) };

  // The one they pay on this screen: the deposit if there is one, otherwise
  // payment one. Read back from what was written rather than recalculated,
  // so the amount charged is the amount the schedule says is owed.
  const first = (written ?? [])
    .slice()
    .sort((a, b) => a.number - b.number)[0] ?? null;

  return {
    ok: true,
    planId: plan.id,
    instalmentId: first?.id ?? null,
    firstAmountCents: first?.amount_cents ?? schedule[0]?.amountCents ?? 0,
    instalments: schedule.length,
  };
}

// ---------------------------------------------------------------------------
// Picking the day
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Did they actually open it
// ---------------------------------------------------------------------------

/**
 * Log that a client opened their proposal.
 *
 * Silent in every direction. It returns nothing the page uses, it never
 * throws, and a failure here is not allowed to be visible: proposals are
 * already out with clients, and a counter for the office is not worth a
 * broken page for any of them. If the table is missing because the migration
 * has not been run, the client sees exactly what they saw before.
 *
 * Not counted: the internal preview, and a client who refreshes or comes
 * back from a photo they tapped. Those are the same sitting, and a number
 * inflated by them is a number nobody can act on.
 */
export async function recordProposalView(input: {
  token: string;
  preview?: boolean;
}): Promise<void> {
  try {
    if (input.preview) return;

    const admin = createAdminClient();
    const { data: proposal } = await admin
      .from("job_proposals")
      .select("id")
      .eq("token", input.token)
      .maybeSingle();
    if (!proposal) return;

    // Roughly who, without keeping anything about them. Salted with the
    // proposal's own id so the same person's visits to two proposals cannot
    // be lined up against each other.
    const list = await headers();
    const fingerprint = [
      list.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "",
      list.get("user-agent") ?? "",
    ].join("|");
    const visitorHash = fingerprint.trim()
      ? createHash("sha256").update(`${proposal.id}:${fingerprint}`).digest("hex").slice(0, 32)
      : null;

    if (visitorHash) {
      const { data: last } = await admin
        .from("proposal_views")
        .select("viewed_at")
        .eq("proposal_id", proposal.id)
        .eq("visitor_hash", visitorHash)
        .order("viewed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (isSameSitting(last?.viewed_at ?? null, new Date())) return;
    }

    await admin.from("proposal_views").insert({
      proposal_id: proposal.id,
      visitor_hash: visitorHash,
      viewed_at: new Date().toISOString(),
    });
  } catch {
    // Deliberately silent. Nothing the client can see depends on this.
  }
}

/** The most a single flush may carry, so a long read cannot become a flood. */
const MAX_EVENTS_PER_FLUSH = 40;

/** A section cannot have been on screen longer than an hour in one go. */
const MAX_SECONDS = 3_600;

/**
 * What they read, and what they pressed.
 *
 * Sent in batches from the browser rather than one call per movement: a
 * client scrolling a proposal generates a measurement every time a section
 * leaves the screen, and a round trip for each of those would be both slower
 * for them and noisier for us than the thing being measured.
 *
 * Silent on every failure and awaited by nothing the client can see, for the
 * same reason the view beacon is. A quote that would not open because an
 * analytics write failed is a far worse outcome than not knowing what they
 * looked at.
 */
export async function recordProposalEvents(input: {
  token: string;
  preview?: boolean;
  events: { kind: string; target: string; label?: string | null; seconds?: number; at: string }[];
}): Promise<void> {
  try {
    // The internal preview is somebody on our own side reading the client's
    // page. Counting it would put the account manager's own reading habits in
    // the client's column.
    if (input.preview) return;
    if (!Array.isArray(input.events) || input.events.length === 0) return;

    const admin = createAdminClient();
    const { data: proposal } = await admin
      .from("job_proposals")
      .select("id")
      .eq("token", input.token)
      .maybeSingle();
    if (!proposal) return;

    const list = await headers();
    const fingerprint = [
      list.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "",
      list.get("user-agent") ?? "",
    ].join("|");
    const visitorHash = fingerprint.trim()
      ? createHash("sha256").update(`${proposal.id}:${fingerprint}`).digest("hex").slice(0, 32)
      : null;

    const rows = input.events
      .slice(0, MAX_EVENTS_PER_FLUSH)
      .filter((event) => event.kind === "section" || event.kind === "click")
      .filter((event) => typeof event.target === "string" && event.target.trim().length > 0)
      .map((event) => ({
        proposal_id: proposal.id,
        kind: event.kind,
        target: event.target.trim().slice(0, 120),
        label: event.label?.trim().slice(0, 120) || null,
        // Clamped rather than trusted. The number comes from a timer in
        // somebody else's browser, and a tab left open over a weekend should
        // not read as a client who studied the price for two days.
        seconds:
          event.kind === "section"
            ? Math.min(MAX_SECONDS, Math.max(0, Math.round(Number(event.seconds) || 0)))
            : 0,
        at: Number.isFinite(Date.parse(event.at)) ? event.at : new Date().toISOString(),
        visitor_hash: visitorHash,
      }));

    if (rows.length === 0) return;
    await admin.from("proposal_events").insert(rows);
  } catch {
    // Deliberately silent, like the view beacon above it.
  }
}

/**
 * Start a payment the client can finish without leaving the page.
 *
 * The hosted checkout worked, but it is a redirect to somebody else's page
 * where the wallet buttons are one row among several. What a client actually
 * wants is the sheet their phone already has their card, name and address
 * in, opening the moment they say how they are paying. That needs a payment
 * intent rather than a checkout session, so the browser can raise Apple Pay
 * or Google Pay itself.
 *
 * The same claim on payment_path as choosePaymentPath, and the same plan
 * built behind it, so the two ways of paying cannot produce two different
 * pieces of paperwork.
 */
export async function startProposalPayment(input: {
  token: string;
  pathId: string;
  instalments?: number;
  /** Pay over time through Klarna, which pays us in full now. */
  overTime?: boolean;
  /** Pay straight from their bank (ACH), no fee to the client. Paying in full only. */
  byBank?: boolean;
  preview?: boolean;
}): Promise<PublicResult<{ clientSecret: string; amountCents: number }>> {
  try {
    if (input.preview) return previewResult();
    if (!isStripeConfigured) {
      return { ok: false, message: "Card payments aren't switched on yet. Give us a ring." };
    }

    const admin = createAdminClient();
    const { data: proposal } = await admin
      .from("job_proposals")
      .select("id, job_id, organization_id, status, total_cost, discount_amount, payment_path, scope_snapshot, options")
      .eq("token", input.token)
      .maybeSingle();

    if (!proposal) return { ok: false, message: "This proposal link isn't valid." };
    if (proposal.status !== "accepted") return { ok: false, message: "Accept the proposal first." };
    // Pay over time is only offered when the booking is signed, never on the
    // bill for finished work.
    if (input.overTime && isFinalInvoice(proposal.options)) {
      return { ok: false, message: "Pay over time is only offered when you sign your booking." };
    }
    // The same-day 10% holds only if the money starts moving that day.
    proposal.discount_amount = (await dropSameDayIfDue(admin, proposal.id)) ?? proposal.discount_amount;

    const discountCents = Math.round((proposal.discount_amount ?? 0) * 100);
    const context = {
      discountCents,
      totalCents: Math.max(0, Math.round((proposal.total_cost ?? 0) * 100) - discountCents),
    };
    const option = optionById(context, input.pathId);
    if (!option) return { ok: false, message: "Pick one of the options." };

    // Home-improvement work takes a deposit of at most a third now (MHIC).
    const signing = option.id === "full" ? atSigningForSnapshot(amountForPath(context, option), proposal.scope_snapshot) : null;
    const amountCents = signing ? signing.dueNowCents : amountForPath(context, option);
    if (!(amountCents > 0)) return { ok: false, message: "There is nothing to pay on this one." };
    if (signing?.isDeposit) {
      const { data: paid } = await admin.from("invoices").select("id").eq("job_id", proposal.job_id).eq("status", "paid").limit(1);
      if ((paid ?? []).length > 0) return { ok: false, message: "Your deposit is in. We'll bill the rest as the work is done." };
    }

    // Claimed before any money is raised, exactly as the redirect path does,
    // so two taps cannot produce two plans.
    if (!proposal.payment_path) {
      const { data: claimed } = await admin
        .from("job_proposals")
        .update({ payment_path: option.id, payment_path_at: new Date().toISOString() })
        .eq("id", proposal.id)
        .is("payment_path", null)
        .select("id")
        .maybeSingle();

      if (claimed && option.id !== "full") {
        const built = await buildClientPlan({
          organizationId: proposal.organization_id,
          jobId: proposal.job_id,
          proposalId: proposal.id,
          amountCents,
          instalments: input.instalments ?? 3,
          keepsDiscount: option.keepsDiscount,
          schedulesAfterFinalPayment: option.schedulesAfterFinalPayment,
        });
        if (!built.ok) return built;
      }
    }

    const contact = await getJobCustomerContact(proposal.job_id);
    const existing = contact?.customerId ? await stripeCustomerFor(contact.customerId) : null;

    // Paying from their bank is a bank-only payment at the price, no fee on
    // top: the business covers Stripe's 0.8% (max $5).
    const byBank = Boolean(input.byBank) && !input.overTime && option.id === "full";

    const intent = await stripeClient().paymentIntents.create({
      amount: amountCents,
      currency: "usd",
      // Lets Stripe offer the wallets and Link the browser can actually use,
      // rather than us guessing which and hiding the rest. Paying over time
      // is one exception: only the lender, so that is what they get. Paying
      // by bank is the other: only the bank form.
      ...(byBank
        ? {
            payment_method_types: ["us_bank_account"],
            payment_method_options: { us_bank_account: BANK_ACCOUNT_OPTIONS },
          }
        : input.overTime && option.id === "full"
          ? { payment_method_types: [...OVER_TIME_METHODS] }
          : { automatic_payment_methods: { enabled: true }, ...NO_PAY_LATER }),
      ...(existing ? { customer: existing } : {}),
      ...(contact?.email ? { receipt_email: contact.email } : {}),
      metadata: {
        proposal_id: proposal.id,
        organization_id: proposal.organization_id,
        job_id: proposal.job_id,
        ...(signing?.isDeposit ? { deposit: "1" } : {}),
        ...(input.overTime ? { over_time: "1" } : {}),
        ...(byBank ? { by_bank: "1" } : {}),
      },
    });

    if (!intent.client_secret) {
      return { ok: false, message: "Couldn't start that payment. Try again." };
    }

    await admin
      .from("job_proposals")
      .update({ checkout_session_id: intent.id })
      .eq("id", proposal.id);

    return { ok: true, clientSecret: intent.client_secret, amountCents };
  } catch (err) {
    return { ok: false, message: describe(err) };
  }
}

/**
 * The friend credit this acceptance earns, if the job came in through a
 * client's share link. Null before the migration is pasted (the column read
 * fails and is swallowed by the caller), and for everybody else.
 */
async function friendCreditOnAccept(
  admin: ReturnType<typeof createAdminClient>,
  proposal: { job_id: string; discount_amount: number | null; discount_reason?: string | null; options: unknown },
  newTotal: number
): Promise<{ discountAmount: number; reason: string; record: { cents: number; referrerId: string; givenAt: string } } | null> {
  const db = admin as unknown as SupabaseClient;
  const { data: job, error } = await db.from("jobs").select("referred_by_customer_id").eq("id", proposal.job_id).maybeSingle();
  if (error || !job?.referred_by_customer_id) return null;
  const opts = (proposal.options ?? {}) as { friendCredit?: unknown };
  const priorDiscount = Number(proposal.discount_amount ?? 0);
  const owedCents = Math.max(0, Math.round((newTotal - priorDiscount) * 100));
  const cents = friendCreditFor({ referred: true, alreadyGiven: Boolean(opts.friendCredit), owedCents });
  if (cents <= 0) return null;
  const { data: referrer } = await db.from("customers").select("name").eq("id", job.referred_by_customer_id).maybeSingle();
  const who = firstNameOf(referrer?.name as string | undefined);
  const label = `${dollars(cents)} friend credit${who ? ` from ${who}` : ""}`;
  return {
    discountAmount: Math.round(priorDiscount * 100 + cents) / 100,
    reason: proposal.discount_reason ? `${proposal.discount_reason}; ${label}` : label,
    record: { cents, referrerId: job.referred_by_customer_id as string, givenAt: new Date().toISOString() },
  };
}

/**
 * The tip row a tipped final invoice settles into, made or reused per job
 * (one tip per job). Unpaid until Stripe says the checkout went through.
 */
async function tipRowFor(
  admin: ReturnType<typeof createAdminClient>,
  jobId: string,
  organizationId: string,
  jobTotalCents: number,
  tipCents: number
): Promise<{ id: string; cents: number } | null> {
  const { data: existing } = await admin.from("job_tips").select("id, status").eq("job_id", jobId).maybeSingle();
  if (existing?.status === "paid") return null;
  if (existing) {
    await admin
      .from("job_tips")
      .update({ status: "unpaid", amount_cents: tipCents, declined_at: null, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    return { id: existing.id, cents: tipCents };
  }
  const { data: made } = await admin
    .from("job_tips")
    .insert({
      organization_id: organizationId,
      job_id: jobId,
      token: randomBytes(16).toString("hex"),
      status: "unpaid",
      amount_cents: tipCents,
      job_total_cents: jobTotalCents,
    })
    .select("id")
    .maybeSingle();
  return made ? { id: made.id, cents: tipCents } : null;
}
