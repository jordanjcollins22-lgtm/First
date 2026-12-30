-- Bank deposits matched to the job they paid for (Jordan, Dec 30 2026:
-- "payment records should be automatically tracked").
--
-- Card payments already record themselves from Stripe. Checks, Zelle and
-- other deposits only reached the app when somebody typed them in, so a paid
-- job could still read "not paid". After every bank sync each client deposit
-- (MOBILE BANKING DEPOSIT, Zelle <name>, Deposit) gets one row here:
--
--   matched    a payment was already recorded for it (typed in by hand)
--   auto       it clearly matched one job and was recorded automatically
--   confirm    it could be more than one job, or none: waits for one tap
--   confirmed  somebody picked the job
--   not_client somebody said it isn't a client paying
--
-- Stripe payouts are never matched: those payments were recorded from Stripe
-- already, and counting the payout too would count the money twice.

create table if not exists public.bank_deposit_matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Plaid's id for the bank row. One match per deposit, ever.
  transaction_id text not null unique,
  posted_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  -- What the bank called it, e.g. "Zelle MARGARET MCKINLEY".
  bank_name text not null,
  kind text not null check (kind in ('check', 'zelle', 'deposit')),
  status text not null check (status in ('matched', 'auto', 'confirm', 'confirmed', 'not_client')),
  payment_id uuid references public.payments(id) on delete set null,
  -- Up to four likely jobs for a confirm: [{jobId, customerId, label, owedCents, reason}].
  suggestions jsonb not null default '[]'::jsonb,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bank_deposit_matches_org_status_idx
  on public.bank_deposit_matches (organization_id, status, posted_on desc);
create unique index if not exists bank_deposit_matches_payment_idx
  on public.bank_deposit_matches (payment_id) where payment_id is not null;

alter table public.bank_deposit_matches enable row level security;

-- The office reads its own business's rows; every write goes through the
-- server with the service role.
drop policy if exists bank_deposit_matches_own_org on public.bank_deposit_matches;
create policy bank_deposit_matches_own_org on public.bank_deposit_matches
  for select to authenticated
  using (organization_id = current_org_id());

notify pgrst, 'reload schema';
