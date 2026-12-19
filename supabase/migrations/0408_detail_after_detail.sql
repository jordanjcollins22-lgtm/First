-- Apex Shine, after the detail (Jordan 2026-12-19): once Apex marks a job
-- done, the client's page offers a Monthly plan (a Stripe subscription; each
-- month's payment becomes its own paid visit the client books a time for)
-- and a refer-a-friend link (friend gets $ off, the client gets a reward
-- once the friend pays).
alter table public.detail_quotes
  add column if not exists kind text not null default 'quote',
  add column if not exists done_at timestamptz,
  add column if not exists plan_subscription_id text,
  add column if not exists plan_status text,
  add column if not exists plan_monthly_cents integer,
  add column if not exists parent_quote_id uuid references public.detail_quotes(id) on delete set null,
  add column if not exists plan_invoice_id text,
  add column if not exists referred_by uuid references public.detail_quotes(id) on delete set null,
  add column if not exists referred_by_name text,
  add column if not exists referral_reward_given_at timestamptz,
  add column if not exists client_phone text;

-- One visit per monthly payment, even when Stripe sends the webhook twice.
create unique index if not exists detail_quotes_plan_invoice_idx
  on public.detail_quotes(plan_invoice_id)
  where plan_invoice_id is not null;

create index if not exists detail_quotes_plan_sub_idx
  on public.detail_quotes(plan_subscription_id)
  where plan_subscription_id is not null;
