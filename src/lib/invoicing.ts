import Stripe from "stripe";

import { createAdminClient } from "@/lib/supabase/admin";
import { env, isStripeConfigured } from "@/lib/env";
import { getJobCustomerContact } from "@/lib/job-customer";
import { stripeCustomerFor } from "@/lib/stripe-customer";
import { sendSms, toE164 } from "@/lib/sms";
import { stripeOptions } from "@/lib/stripe-options";
import { invoicePaymentSettings } from "@/lib/finance/autopay";
import { BANK_ACCOUNT_OPTIONS } from "@/lib/bank-fee";

function getStripeClient(): Stripe {
  return new Stripe(env.stripeSecretKey, stripeOptions());
}

/**
 * Creates a real, payable Stripe invoice for the amount the client just
 * accepted, then sends the hosted payment link the same way a client
 * message goes out — posted to the external thread and texted if a phone
 * number is on file. Best-effort: a failure here never undoes the client's
 * acceptance, so callers should swallow errors the same way
 * notifyCustomerBySms does.
 */
export async function createAndSendInvoice(
  jobId: string,
  proposalId: string,
  amount: number
): Promise<{ hostedUrl: string | null } | null> {
  if (!isStripeConfigured) return null;
  if (!(amount > 0)) return null;

  const admin = createAdminClient();

  // Guards against double-sending on a duplicate/retried accept. A voided
  // invoice does not count: the client switched to a plan, and if they
  // switch back they need a live one.
  const { data: existing } = await admin
    .from("invoices")
    .select("id, hosted_invoice_url")
    .eq("job_id", jobId)
    .neq("status", "void")
    .maybeSingle();
  if (existing) return { hostedUrl: existing.hosted_invoice_url };

  const contact = await getJobCustomerContact(jobId);
  if (!contact) return null;

  const { data: job } = await admin.from("jobs").select("name").eq("id", jobId).maybeSingle();
  if (!job) return null;

  const stripe = getStripeClient();

  // One Stripe customer per contact, found or created once. Creating a fresh
  // one per invoice is what stopped payments reconciling to anybody.
  const reused = contact.customerId ? await stripeCustomerFor(contact.customerId) : null;
  const stripeCustomer = reused
    ? { id: reused }
    : await stripe.customers.create({
        name: contact.customerName,
        email: contact.email || undefined,
        phone: contact.phone || undefined,
      });

  const expectedCents = Math.round(amount * 100);

  // The invoice first, then the line on it. The other way round — a pending
  // invoice item, then an invoice that is meant to sweep it up — is what sent
  // a client a bill for nothing: `pending_invoice_items_behavior` defaults to
  // "exclude", so the invoice was created without the line, finalized at zero
  // and sent. The item stayed pending on the customer, unbilled. Naming the
  // behaviour as well, because it is a default that has already changed once.
  // Card and, when the business offers it, US bank (ACH): 0.8% capped at $5
  // against 2.9% + 30¢ for a card. If Stripe refuses the bank option (ACH
  // not switched on for the account), the invoice goes out card-only rather
  // than not at all.
  const invoiceParams: Stripe.InvoiceCreateParams = {
    customer: stripeCustomer.id,
    collection_method: "send_invoice",
    days_until_due: 30,
    pending_invoice_items_behavior: "exclude",
  };
  // Card only when there is no bank option: left blank, Stripe's invoice
  // page shows every lender (Klarna, Affirm...) switched on for the account,
  // and pay over time is only offered when a booking is signed.
  const cardOnly: Stripe.InvoiceCreateParams = { ...invoiceParams, payment_settings: { payment_method_types: ["card"] } };
  const paymentSettings = await invoicePaymentSettings(contact.organizationId);
  const draft = paymentSettings
    ? await stripe.invoices.create({ ...invoiceParams, payment_settings: paymentSettings }).catch(() => stripe.invoices.create(cardOnly))
    : await stripe.invoices.create(cardOnly);
  const draftId = draft.id;
  if (!draftId) throw new Error("Stripe did not return an invoice to bill against.");

  await stripe.invoiceItems.create({
    customer: stripeCustomer.id,
    invoice: draftId,
    amount: expectedCents,
    currency: "usd",
    description: job.name || "Landscaping services",
  });

  // Read the price back off Stripe rather than trusting that what we asked
  // for is what it holds. A draft can still be deleted, so a bill for the
  // wrong amount dies here instead of going to a client — which is the whole
  // difference between the bug above being caught and being posted.
  const priced = await stripe.invoices.retrieve(draftId);
  if (priced.total !== expectedCents) {
    await stripe.invoices.del(draftId).catch(() => {});
    throw new Error(
      `Stripe priced this invoice at ${priced.total} cents, not ${expectedCents}. Nothing was sent.`
    );
  }

  const stripeInvoice = await stripe.invoices.finalizeInvoice(draftId);

  const { error } = await admin.from("invoices").insert({
    organization_id: contact.organizationId,
    job_id: jobId,
    proposal_id: proposalId,
    amount,
    status: "open",
    stripe_customer_id: stripeCustomer.id,
    stripe_invoice_id: stripeInvoice.id,
    hosted_invoice_url: stripeInvoice.hosted_invoice_url,
    invoice_pdf: stripeInvoice.invoice_pdf,
    sent_at: new Date().toISOString(),
  });
  if (error) throw error;

  const link = stripeInvoice.hosted_invoice_url;
  if (!link) return { hostedUrl: null };

  const message = `Your invoice for ${job.name || "your project"} is ready: ${link}`;
  await admin.from("job_messages").insert({
    job_id: jobId,
    organization_id: contact.organizationId,
    channel: "external",
    author_type: "team",
    author_name: "Invoice",
    body: message,
  });

  if (contact.phone) {
    const e164 = toE164(contact.phone);
    if (e164) await sendSms(e164, message).catch(() => {});
  }
  return { hostedUrl: link };
}

/** The live invoice on a job, if there is one to pay. */
export async function openInvoiceFor(jobId: string): Promise<{ id: string; hostedUrl: string | null; stripeInvoiceId: string | null; amount: number } | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("invoices")
    .select("id, hosted_invoice_url, stripe_invoice_id, status, amount")
    .eq("job_id", jobId)
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return { id: data.id, hostedUrl: data.hosted_invoice_url, stripeInvoiceId: data.stripe_invoice_id, amount: Number(data.amount) };
}

/**
 * The invoice's payment page, as Stripe has it now.
 *
 * The link stored at signing can stop matching what Stripe serves, and a
 * client tapping a dead link is a client who does not pay. Read fresh and
 * remembered, so the next tap is right too.
 */
export async function freshInvoiceLink(invoice: { id: string; hostedUrl: string | null; stripeInvoiceId: string | null }): Promise<string | null> {
  if (!isStripeConfigured || !invoice.stripeInvoiceId) return invoice.hostedUrl;
  try {
    const stripe = getStripeClient();
    const live = await stripe.invoices.retrieve(invoice.stripeInvoiceId);
    // Invoices raised before the bank sign-in was limited to "account
    // details only" still ask for balances. Bring an open one up to date on
    // the way to its page. Best-effort: a refusal leaves it as it was.
    if (live.status === "open" && live.payment_settings?.payment_method_types?.includes("us_bank_account")) {
      await stripe.invoices
        .update(invoice.stripeInvoiceId, {
          payment_settings: {
            payment_method_types: live.payment_settings.payment_method_types,
            payment_method_options: { us_bank_account: BANK_ACCOUNT_OPTIONS },
          },
        })
        .catch((err) => console.error("could not limit the bank permissions on the invoice:", err));
    }
    const url = live.hosted_invoice_url ?? invoice.hostedUrl;
    if (url && url !== invoice.hostedUrl) {
      await createAdminClient().from("invoices").update({ hosted_invoice_url: url, invoice_pdf: live.invoice_pdf ?? null }).eq("id", invoice.id);
    }
    return url;
  } catch (err) {
    console.error("could not read the invoice back from Stripe:", err);
    return invoice.hostedUrl;
  }
}

/**
 * Narrows an open invoice to US bank account (ACH) only.
 *
 * For the client who tapped "Pay from your bank". The invoice raised at
 * signing takes a card as well, and a card paid there carries no surcharge:
 * the business would absorb about 3% on a payment the client chose to make
 * by bank. So once they have chosen the bank, the page they land on offers
 * only the bank.
 *
 * Returns false when Stripe refuses (ACH not switched on, or the invoice is
 * no longer open), so the caller can decide; it never throws.
 */
export async function limitInvoiceToBank(stripeInvoiceId: string | null): Promise<boolean> {
  if (!isStripeConfigured || !stripeInvoiceId) return false;
  try {
    const stripe = getStripeClient();
    const live = await stripe.invoices.retrieve(stripeInvoiceId);
    if (live.status !== "open") return false;
    await stripe.invoices.update(stripeInvoiceId, {
      payment_settings: {
        payment_method_types: ["us_bank_account"],
        payment_method_options: { us_bank_account: BANK_ACCOUNT_OPTIONS },
      },
    });
    return true;
  } catch (err) {
    console.error("could not limit the invoice to bank only:", err);
    return false;
  }
}

/**
 * Voids the job's open invoice.
 *
 * For a client who signed, got an invoice for the whole amount, and then
 * chose a payment plan: the plan bills them from here on, and a second
 * bill for the full amount sitting in their inbox is the surest way to a
 * confused phone call or a double payment.
 */
export async function voidOpenInvoice(jobId: string): Promise<void> {
  const open = await openInvoiceFor(jobId);
  if (!open) return;
  if (isStripeConfigured && open.stripeInvoiceId) {
    await getStripeClient().invoices.voidInvoice(open.stripeInvoiceId).catch(() => {});
  }
  await createAdminClient().from("invoices").update({ status: "void" }).eq("id", open.id);
}
