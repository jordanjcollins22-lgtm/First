-- Apex Shine Mobile Detailing: partner quote builder + client pay pages.
-- A partner (Apex) opens /detail/partner/<key>, writes a quote with a P&L,
-- approves it, and gets a client link /detail/<slug>. Read and written only
-- by the server (service role); RLS on with no policies.

create table if not exists public.detail_partners (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  -- Jordan's commission on every sale, in basis points (500 = 5%).
  fee_bps integer not null default 500,
  -- The partner's price list: per-vehicle prices/hours, add-ons, labor rate, supplies, gas.
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.detail_partners add column if not exists settings jsonb not null default '{}'::jsonb;

create table if not exists public.detail_quotes (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.detail_partners(id) on delete cascade,
  slug text not null unique,
  -- draft (being written) | sent (link live) | paid
  status text not null default 'draft',
  client_name text,
  address text,
  service_date text,
  vehicles jsonb not null default '[]'::jsonb,
  request text,
  service_title text not null default 'Complete Detail',
  service_subtitle text not null default 'Interior & Exterior',
  service_blurb text,
  exterior jsonb not null default '[]'::jsonb,
  interior jsonb not null default '[]'::jsonb,
  base_cents integer not null default 0,
  completion_time text,
  add_ons jsonb not null default '[]'::jsonb,
  expenses jsonb not null default '[]'::jsonb,
  notes jsonb not null default '[]'::jsonb,
  picks jsonb not null default '[]'::jsonb,
  amount_paid_cents integer,
  fee_cents integer,
  checkout_session_id text,
  approved_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists detail_quotes_partner_idx on public.detail_quotes(partner_id, created_at desc);

alter table public.detail_partners enable row level security;
alter table public.detail_quotes enable row level security;

alter table public.detail_partners add column if not exists username text unique;
alter table public.detail_partners add column if not exists password_hash text;
