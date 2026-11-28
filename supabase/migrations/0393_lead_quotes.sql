-- A price and a draft reply for every new lead, waiting on a team member's
-- Yes or No (Jordan, Nov 28: get a price to them within 5 minutes).
--
-- The moment a lead comes in through HighLevel (Facebook form, website
-- form, missed call, a text from a new number), the app reads what they
-- sent and any photos, prices it from the production rates, writes the
-- reply, and texts the account manager: who it is, where they are, the
-- photos, the recommended price, the draft, Yes or No. Nothing reaches the
-- lead until somebody says Yes. One open quote per HighLevel contact; a
-- later message from them updates it.
create table if not exists public.lead_quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- The link texted to the approver: /lead/<token>. Long and random.
  token text not null unique,
  -- Four digits, so "YES 4821" by text picks the right lead.
  code text not null,
  ghl_contact_id text not null,
  contact_name text,
  phone text,
  address text,
  area text,
  source text,
  -- What they said, and the photos they sent, as read.
  lead_message text,
  photo_urls jsonb not null default '[]'::jsonb,
  -- What the price was worked from: the services and amounts, and how.
  work_summary text,
  lines jsonb not null default '[]'::jsonb,
  price_cents integer,
  price_basis text,
  confidence text,
  draft text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'declined', 'failed')),
  decided_by text,
  decided_at timestamptz,
  decline_reason text,
  sent_text text,
  sent_message_id text,
  error text,
  approver_texted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists lead_quotes_one_open_per_contact
  on public.lead_quotes (organization_id, ghl_contact_id) where status = 'pending';
create index if not exists lead_quotes_open_idx
  on public.lead_quotes (organization_id, created_at desc) where status = 'pending';

alter table public.lead_quotes enable row level security;

-- Office staff read their own business's; every write is the server's.
drop policy if exists lead_quotes_read on public.lead_quotes;
create policy lead_quotes_read on public.lead_quotes
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

comment on table public.lead_quotes is
  'AI price + draft reply for each new HighLevel lead, sent only after a team member says Yes (/lead/<token> or a YES text).';
