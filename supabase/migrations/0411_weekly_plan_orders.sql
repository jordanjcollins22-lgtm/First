-- The Every Week Yard Plan, bought from /weekly (Jordan 2026-12-28).
--
-- We come every week of the year and do what the property needs. The client
-- types their address, sees their yard size and price, picks pay for the
-- year (2 months free) or monthly (start-up fee waived with 12 months), and
-- pays by card. Shaped like salt_orders and mow_orders: the row is written
-- unpaid before the card form opens, and the client, property and job are
-- made from it once the money lands.
create table if not exists public.weekly_plan_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,

  name text not null,
  email text not null,
  phone text not null,
  address text not null,
  lat double precision,
  lng double precision,

  -- The yard as measured from the county map, and the size they bought.
  lot_sqft integer,
  lawn_sqft integer,
  estimated_size text,
  size text not null,
  pay_way text not null check (pay_way in ('year', 'monthly')),
  -- Year: the one payment. Monthly: one month.
  amount_cents integer not null check (amount_cents > 0),
  monthly_cents integer not null check (monthly_cents > 0),
  year_cents integer not null check (year_cents > 0),
  -- Services they asked for ahead of time, and anything else they told us.
  requests text,
  note text,

  status text not null default 'unpaid' check (status in ('unpaid', 'paid', 'cancelled')),
  checkout_session_id text,
  stripe_subscription_id text,
  paid_at timestamptz,
  cancelled_at timestamptz,

  customer_id uuid references public.customers(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,

  -- When somebody called to set the first visit.
  called_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists weekly_plan_orders_org_time_idx
  on public.weekly_plan_orders(organization_id, created_at desc);
create index if not exists weekly_plan_orders_subscription_idx
  on public.weekly_plan_orders(stripe_subscription_id);

-- Written and read only with the service role (no client policies).
alter table public.weekly_plan_orders enable row level security;

-- The funnel counts its screens like /salt and /junk.
alter table public.landing_steps drop constraint if exists landing_steps_page_check;
alter table public.landing_steps
  add constraint landing_steps_page_check check (page in ('salt', 'junk', 'weekly'));
