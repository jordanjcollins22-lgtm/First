-- Training quizzes a technician takes before a kind of work: the first is
-- mulch beds. Every try is a row (passed or not), so the office can see who
-- watched and how they did. The crew page has no login, so a row carries the
-- name the technician picked or typed, and their profile when they picked
-- themselves from the job's crew.
create table if not exists public.training_passes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  module text not null,
  profile_id uuid references public.profiles(id) on delete set null,
  person_name text not null,
  job_id uuid references public.jobs(id) on delete set null,
  score int not null,
  total int not null,
  passed boolean not null,
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists training_passes_profile on public.training_passes (organization_id, module, profile_id) where passed;
create index if not exists training_passes_name on public.training_passes (organization_id, module, lower(person_name)) where passed;
alter table public.training_passes enable row level security;
drop policy if exists training_passes_read on public.training_passes;
create policy training_passes_read on public.training_passes
  for select to authenticated
  using (organization_id = current_org_id());
-- Writes come only from the server (the crew page's quiz), never a browser.
