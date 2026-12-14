-- Subcontractor bids (Jordan, Dec 8): work we sub out (fences first) is priced
-- by the sub, not by us. Each sub-out job gets a public bid page at
-- /bid/<ref> with a map and the scope; a contractor types in their price and
-- it lands here so the office can compare bids side by side.
--
-- The public page writes through the server (service role) after checking
-- the job ref, so there is no insert policy. Office staff read their own
-- business's bids.
create table if not exists public.sub_bids (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  job_ref text not null,
  company text not null,
  contact_name text,
  phone text not null,
  email text,
  price_cents integer not null check (price_cents > 0),
  start_date date,
  needs_site_visit boolean not null default false,
  notes text,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists sub_bids_job_idx on public.sub_bids (organization_id, job_ref, price_cents);

alter table public.sub_bids enable row level security;

drop policy if exists sub_bids_read on public.sub_bids;
create policy sub_bids_read on public.sub_bids
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));
