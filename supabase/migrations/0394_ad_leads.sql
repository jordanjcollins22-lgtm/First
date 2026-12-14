-- Every Facebook / Instagram lead form answer, closed on autopilot
-- (Jordan, Nov 30: "every time someone fills out that form we close them
-- just like we did now, all on autopilot").
--
-- One row per form answer. The app reads it from Meta (webhook, and an
-- every-minute check under it), or from HighLevel when its Facebook sync
-- does create the contact, then: checks it is in Harford County (a polite
-- no outside it), measures the house from the county map, builds and opens
-- the proposal with a satellite map and Zone dots, texts and emails the
-- link (no price in the message), and tells Jordan and Jace. Replies are
-- drafted for a YES (lead_quotes, source 'ad-lead reply'); acceptance and
-- payment are announced once each.
create table if not exists public.ad_leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- 'meta' (from Meta itself), 'ghl' (HighLevel created the contact), 'test'.
  source text not null default 'meta',
  -- Meta's lead id (leadgen_id), or ghl:<contact id>. Never processed twice.
  external_id text not null,
  form_id text,
  form_name text,
  ad_name text,
  campaign_name text,
  submitted_at timestamptz,
  answers jsonb not null default '{}'::jsonb,
  name text,
  first_name text,
  phone text,
  email text,
  address text,
  lat double precision,
  lng double precision,
  in_harford boolean,
  -- 'lights', 'cleanup' or 'other', and the areas / work they picked.
  kind text,
  wants jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in (
    'new',            -- just in, being worked
    'proposal_sent',  -- proposal opened + text/email sent
    'needs_address',  -- asked for their street address first
    'needs_human',    -- couldn't price it by itself; Jace told
    'declined_area',  -- outside Harford, polite no sent
    'accepted',
    'paid',
    'not_interested',
    'failed',
    'duplicate'
  )),
  ghl_contact_id text,
  customer_id uuid references public.customers(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  proposal_token text,
  price_cents integer,
  price_basis text,
  sms_sent boolean not null default false,
  email_sent boolean not null default false,
  first_message text,
  accepted_notified_at timestamptz,
  paid_notified_at timestamptz,
  error text,
  log jsonb not null default '[]'::jsonb,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, external_id)
);

create index if not exists ad_leads_contact_idx on public.ad_leads (organization_id, ghl_contact_id);
create index if not exists ad_leads_open_idx on public.ad_leads (organization_id, created_at desc)
  where status in ('proposal_sent', 'accepted', 'needs_address');

-- Where the every-minute Meta check got up to, per form.
create table if not exists public.ad_lead_sweep (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  form_id text not null,
  checked_through timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, form_id)
);

alter table public.ad_leads enable row level security;
alter table public.ad_lead_sweep enable row level security;

drop policy if exists ad_leads_read on public.ad_leads;
create policy ad_leads_read on public.ad_leads
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

comment on table public.ad_leads is
  'Facebook/Instagram lead form answers, each closed on autopilot: Harford check, proposal, text + email, replies for a YES, alerts to Jordan and Jace.';
