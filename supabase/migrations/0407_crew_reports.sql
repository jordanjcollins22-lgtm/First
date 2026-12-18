-- Reports from the job (Jordan, Dec 16): a technician on site opens the crew
-- page from the QR code on the printed job sheet and tells the office one of
-- two things: the client is asking for more work, or something had to go in
-- a different spot than the sheet shows. A position change stays on the crew
-- page so the next crew installs it the same way, until the office has
-- reprinted the sheet and ticks it off.
--
-- The crew page has no login, so it writes through the server (service role)
-- after checking the job id. No insert policy. Office staff read and tick off
-- their own business's reports.
create table if not exists public.crew_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  kind text not null check (kind in ('extra_work', 'position_change')),
  area text,
  note text not null,
  photo_paths text[] not null default '{}',
  reporter_name text,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  -- Extra work: the office has answered it. Position change: the sheet is reprinted.
  resolved_at timestamptz
);

create index if not exists crew_reports_job_idx on public.crew_reports (job_id, created_at desc);
create index if not exists crew_reports_open_idx on public.crew_reports (organization_id, created_at desc) where resolved_at is null;

alter table public.crew_reports enable row level security;

drop policy if exists crew_reports_read on public.crew_reports;
create policy crew_reports_read on public.crew_reports
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

drop policy if exists crew_reports_update on public.crew_reports;
create policy crew_reports_update on public.crew_reports
  for update to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()))
  with check (organization_id in (select organization_id from public.profiles where id = auth.uid()));
