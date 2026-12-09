-- Contact triggers (Jordan, Dec 9): every way a customer reaches us that is
-- not automated yet fires a trigger into this table with its item number
-- (1-51, see src/lib/contact-triggers/catalog.ts). Only the trigger: the AI
-- that follows each item's SOP comes later and marks rows handled.
create table if not exists public.contact_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  item int not null,
  item_key text not null,
  platform text not null,
  source text not null check (source in ('email', 'highlevel', 'google', 'quick_add')),
  -- The platform's own id for it (email id, HighLevel message id, Google lead id), so one event counts once.
  external_id text,
  person_name text,
  phone text,
  email text,
  body text,
  link text,
  raw jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_note text
);

create unique index if not exists contact_events_external
  on public.contact_events (organization_id, source, external_id) where external_id is not null;
create index if not exists contact_events_recent
  on public.contact_events (organization_id, created_at desc);

alter table public.contact_events enable row level security;

drop policy if exists contact_events_read on public.contact_events;
create policy contact_events_read on public.contact_events
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));
