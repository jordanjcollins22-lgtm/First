import { redirect } from "next/navigation";

import { Deferred } from "@/components/deferred";
import { isSupabaseConfigured } from "@/lib/env";
import { getCurrentProfile, listProfiles } from "@/lib/data/team";
import { advanceOwed, listAdvances, type AdvanceRow } from "@/lib/data/commission-advances";
import { AdvanceApprovals } from "@/components/payments/commission-advances";
import { PayoutRequests } from "@/components/payments/payout-requests";
import { listPayoutRequests } from "@/lib/data/payout-requests";
import type { PayoutRequestRow } from "@/lib/wallet";
import { getPaymentsData } from "@/lib/data/payments";
import { getCommissionByManager, type ManagerCommission } from "@/lib/data/commission";
import { SetupRequiredNotice } from "@/components/setup-required-notice";
import { PaymentsDashboard } from "@/components/payments/payments-dashboard";
import { PageTabs } from "@/components/ui/page-tabs";
import { Timesheet } from "@/components/payments/timesheet";
import { listDayEntries, listPayPeople } from "@/lib/data/time-clock";
import { localDayKey } from "@/lib/data/crew-day";
import { getReceivedPayments } from "@/lib/data/received-payments";
import { ReceivedPanel } from "@/components/payments/received-panel";
import { TransactionImportPanel } from "@/components/payments/transaction-import-panel";
import { RecordPaymentPanel } from "@/components/payments/record-payment-panel";
import { PaymentsHealthBanner } from "@/components/payments/payments-health-banner";
import { WebhookBanner } from "@/components/payments/webhook-banner";
import { checkWebhook, syncStripeCheckouts } from "@/lib/actions/stripe-settlement";
import { DebtPlanPanel } from "@/components/payments/debt-plan-panel";
import { getDebtInputs } from "@/lib/data/debt-plan";
import { planDebt } from "@/lib/debt-plan";
import { paymentsHealthFor } from "@/lib/data/payments-health";
import { getCurrentOrganization } from "@/lib/data/organizations";
import { respondedMoment } from "@/lib/proposal-accepted";
import { createAdminClient } from "@/lib/supabase/admin";
import { listDepositsToConfirm, loadOpenJobs, matchBankDeposits } from "@/lib/data/deposit-matches";
import { jobLabel } from "@/lib/deposit-match";
import { DepositsToConfirm, type DepositToConfirm, type JobChoice } from "@/components/payments/deposits-to-confirm";

/**
 * Money in and out, all of it.
 *
 * Gated to admin and overhead — the same people who could already see pay
 * rates and costs, so folding Overhead in here exposes nothing new. The
 * Overhead tab still checks the overhead role separately, because that role
 * exists precisely to scope who sees fixed costs.
 */
export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  if (!isSupabaseConfigured) return <SetupRequiredNotice />;

  const profile = await getCurrentProfile();
  const isAdmin = Boolean(profile?.roles.includes("admin"));
  const allowed = isAdmin || profile?.roles.includes("overhead");
  if (!allowed) redirect("/me");

  // Before the numbers are read, ask Stripe for anything it was paid that we
  // have no row for. The webhook is how this is meant to arrive and for a
  // stretch there was no webhook at all, so a thousand dollars sat on Stripe
  // while this page read zero. Never allowed to fail the page: Stripe being
  // slow is not a reason to hide the money we do know about.
  const [synced, webhook] = await Promise.all([
    syncStripeCheckouts().catch((err) => {
      console.error("Stripe sync on Money page failed:", err);
      return null;
    }),
    checkWebhook().catch((err) => {
      console.error("Webhook check failed:", err);
      return null;
    }),
  ]);
  if (synced && synced.recorded > 0) {
    console.info(`Money page recorded ${synced.recorded} payment(s) Stripe never delivered.`);
  }

  let data: Awaited<ReturnType<typeof getPaymentsData>> | null = null;
  try {
    data = await getPaymentsData();
  } catch (err) {
    console.error("Payments page failed to load:", err);
  }

  // Whether we can still take money. Read on its own and allowed to fail on
  // its own — a page about money should not go blank because the table that
  // says whether Stripe is up has not been created yet.
  const organization = await getCurrentOrganization().catch(() => null);
  const advances = await listAdvances().catch((err) => {
    console.error("Advances failed to load:", err);
    return [] as AdvanceRow[];
  });
  // Wallet payout requests: a table of its own, so a missing migration costs only this.
  const payoutRequests = await listPayoutRequests().catch(() => [] as PayoutRequestRow[]);
  const health = organization
    ? await paymentsHealthFor(organization.id).catch(() => null)
    : null;
  const downSince =
    health?.state === "down" && health.changedAt
      ? (() => {
          const moment = respondedMoment(health.changedAt, organization?.reminder_time_zone);
          return moment ? `${moment.day} at ${moment.time} ${moment.zone}` : null;
        })()
      : null;

  // Loaded separately: commission is a read across four other tables, and a
  // problem in any of them should cost that one tab rather than the page.
  const commission: ManagerCommission[] = await listProfiles()
    .then(getCommissionByManager)
    .catch((err) => {
      console.error("Commission failed to load:", err);
      return [];
    });
  // What each owes on advances, paid back first out of their next commission.
  const owedBy = await advanceOwed(commission.map((c) => c.profileId)).catch(() => new Map<string, number>());
  for (const book of commission) book.advanceOwed = owedBy.get(book.profileId) ?? 0;

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        <h1 className="mb-1 text-2xl font-bold">Money</h1>
        <p className="rounded-lg border border-white/60 bg-card/60 px-3 py-3 text-sm text-muted-foreground backdrop-blur-md">
          Couldn&apos;t load payments. If this is a fresh setup, the team_payments table may not exist yet, run{" "}
          <code>supabase/migrations/0074_team_payments.sql</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-2xl font-bold">Money</h1>
      <p className="mb-4 text-sm text-muted-foreground sm:mb-6 sm:text-base">
        Everything in and out, cash jobs, team pay, materials and overhead. Each invoice lives on
        its job.
      </p>
      <PaymentsHealthBanner
        state={health?.state ?? "ok"}
        detail={health?.detail ?? null}
        since={downSince}
      />
      <WebhookBanner verdict={webhook} />
      {/* Checks and Zelle the bank got that need one tap to land on a job. */}
      {organization && <Deferred load={() => DepositsPanel(organization.id)} />}
      {/* Wallet payouts: approve, send, then mark sent. */}
      {payoutRequests.length > 0 && (
        <div className="mb-4">
          <PayoutRequests requests={payoutRequests} />
        </div>
      )}
      {/* Advances on commission: approve, pay, and the ones done with. */}
      {advances.length > 0 && (
        <div className="mb-4">
          <AdvanceApprovals advances={advances} />
        </div>
      )}
      <PageTabs
        tabs={[
          {
            key: "money",
            label: "Money",
            content: (
              <PaymentsDashboard
                data={data}
                canSeeOverhead={!!profile?.roles.includes("overhead")}
                commission={commission}
              />
            ),
          },
          // Money that arrived, and what we did for it. Separate from Money
          // above because that tab answers "how are we doing" and this one
          // answers "is every payment attached to the work it paid for" —
          // which is a list of things to fix, not a number to read.
          {
            key: "received",
            label: "Received",
            content: <Deferred load={ReceivedTab} />,
          },
          // What is owed and what to pay, in one place. Card debt, wages and
          // unpaid invoices lived on three screens that never met, which is
          // how a card ends up over its limit while there is money in the
          // current account.
          {
            key: "debt",
            label: "Debt & plan",
            content: <Deferred load={() => DebtTab(isAdmin || !!profile?.roles.includes("overhead"))} />,
          },
          // Hours are money: this is what the day cost in wages, and the only
          // honest input to what a job cost. Admin only — correcting a logged
          // time is not something the person who logged it should do.
          {
            key: "time",
            label: "Time & pay",
            content: isAdmin ? <Deferred load={() => TimeTab(searchParams)} /> : null,
            visible: isAdmin,
          },
        ]}
      />
    </div>
  );
}

/**
 * Money in, gathered into the projects it paid for.
 *
 * Loaded on its own and allowed to fail on its own: it reads across payments,
 * contacts, jobs and properties, and a problem in any of them should cost
 * this tab rather than the whole Money page.
 */
async function ReceivedTab() {
  const data = await getReceivedPayments().catch((err) => {
    console.error("Received payments failed to load:", err);
    return null;
  });

  if (!data) {
    return (
      <p className="rounded-lg border border-border bg-card/60 px-3 py-3 text-sm text-muted-foreground">
        Couldn&apos;t load received payments. If this is a fresh setup, run{" "}
        <code>supabase/migrations/0116_payment_plans.sql</code>.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Money taken elsewhere, brought in and joined up. Above the list
          rather than behind a tab: it is the thing somebody came here to do
          the first few times, and invisible once the backlog is in. */}
      <TransactionImportPanel />
      {/* Cash on the driveway and cheques in the post come through neither
          the card processor nor an export, so without this they exist only
          in somebody's memory. Folded shut until it is wanted. */}
      <RecordPaymentPanel />
      <ReceivedPanel data={data} />
    </div>
  );
}

/**
 * Bank deposits that couldn't be tied to one job for sure. Matches anything
 * new first (the bank sync does too; this catches a sync that ran before
 * the matcher existed). Allowed to fail on its own.
 */
async function DepositsPanel(organizationId: string) {
  try {
    const admin = createAdminClient();
    await matchBankDeposits(admin, organizationId).catch((err) => console.error("Deposit matching failed:", err));
    const [rows, open] = await Promise.all([listDepositsToConfirm(admin, organizationId), loadOpenJobs(admin, organizationId)]);
    if (rows.length === 0) return null;
    const deposits: DepositToConfirm[] = rows.map((r) => ({
      id: r.id,
      postedOn: r.posted_on,
      amountCents: r.amount_cents,
      bankName: r.bank_name,
      suggestions: r.suggestions,
    }));
    const jobs: JobChoice[] = open
      .map((j) => ({ jobId: j.jobId, customerId: j.customerId, label: jobLabel(j), owedCents: j.owedCents }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return (
      <div className="mb-4">
        <DepositsToConfirm deposits={deposits} jobs={jobs} />
      </div>
    );
  } catch (err) {
    console.error("Deposits to confirm failed to load:", err);
    return null;
  }
}

/** Who was on what today, and what it cost. */
async function TimeTab(searchParams: Promise<{ day?: string }>) {
  const { day: requested } = await searchParams;
  // A date somebody typed into the URL should not take the page down.
  const day = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : localDayKey();

  const [entries, people] = await Promise.all([
    listDayEntries(day).catch(() => []),
    listPayPeople().catch(() => []),
  ]);

  return <Timesheet entries={entries} people={people} day={day} />;
}

/**
 * What is owed, and what to pay out of what has arrived.
 *
 * Read on its own and allowed to fail on its own: it talks to the bank feed
 * and to Stripe, and neither should be able to take the Money page down.
 */
async function DebtTab(canEdit: boolean) {
  const inputs = await getDebtInputs().catch((err) => {
    console.error("Debt plan failed to load:", err);
    return null;
  });

  if (!inputs) {
    return (
      <p className="rounded-lg border border-border bg-card/60 px-3 py-3 text-sm text-muted-foreground">
        Couldn&apos;t read the accounts. Check the bank links under Money and try again.
      </p>
    );
  }

  return (
    <DebtPlanPanel
      plan={planDebt(inputs.cards, inputs.cash)}
      cards={inputs.cards}
      cash={inputs.cash}
      balancesAt={inputs.balancesAt}
      missing={inputs.missing}
      canEdit={canEdit}
    />
  );
}
