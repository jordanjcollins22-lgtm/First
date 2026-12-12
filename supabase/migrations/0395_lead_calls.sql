-- What a lead said on the phone (Jordan, Dec 1: "when I click call it needs
-- to let me say what they said"). One row per call from Sales › Leads: who
-- made it, how it went, what they said (talked or typed), and a day to call
-- back. A lead can be an app client, a HighLevel contact, or just a number,
-- so all three are kept and any one of them finds the lead again.
create table if not exists public.lead_calls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  ghl_contact_id text,
  phone text,
  lead_name text,
  profile_id uuid references public.profiles(id) on delete set null,
  -- talked, wants_visit, call_back, no_answer, left_message, not_interested
  outcome text not null check (outcome in ('talked', 'wants_visit', 'call_back', 'no_answer', 'left_message', 'not_interested')),
  note text,
  callback_on date,
  created_at timestamptz not null default now()
);

create index if not exists lead_calls_org_idx on public.lead_calls (organization_id, created_at desc);

alter table public.lead_calls enable row level security;

-- The team reads and writes its own organization's calls.
drop policy if exists lead_calls_read on public.lead_calls;
create policy lead_calls_read on public.lead_calls
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

drop policy if exists lead_calls_insert on public.lead_calls;
create policy lead_calls_insert on public.lead_calls
  for insert to authenticated
  with check (
    organization_id in (select organization_id from public.profiles where id = auth.uid())
    and profile_id = auth.uid()
  );

comment on table public.lead_calls is
  'Calls to leads from Sales › Leads: outcome, what they said, call-back day. Shown on the lead and used to order the list.';
