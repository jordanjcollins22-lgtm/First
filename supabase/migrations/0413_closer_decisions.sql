-- The AI closer (Jordan, Dec 29): one closer works every lead and sent
-- proposal until a yes or a no. lib/data/closer.ts saves each step it decides
-- here. In shadow mode (the default) nothing is sent: this table is the
-- whole output, shown on /triggers?tab=closer.
--
-- One row per step per case: (case_kind, case_id, step_key) is unique, so a
-- touch, a reply or a close is decided exactly once.

create table if not exists public.closer_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_kind text not null check (case_kind in ('proposal', 'lead')),
  case_id text not null,
  customer_id uuid references public.customers(id) on delete set null,
  -- The job, for proposal cases. A close_won row is the hand-off to
  -- operations: the operations AI reads the job (scope, contract documents,
  -- payment) from here. See docs/closer.md.
  job_id uuid references public.jobs(id) on delete set null,
  person_name text,
  step_key text not null,
  action text not null check (action in ('send', 'call_task', 'team_task', 'close_won', 'close_lost', 'stop', 'none')),
  stage text not null,
  channel text,
  subject text,
  message text,
  reply_kind text,
  for_team text,
  reason text,
  status text not null default 'shadow' check (status in ('shadow', 'failed', 'approved', 'sent', 'skipped')),
  note text,
  created_at timestamptz not null default now()
);

create unique index if not exists closer_decisions_step
  on public.closer_decisions (case_kind, case_id, step_key);
create index if not exists closer_decisions_won
  on public.closer_decisions (organization_id, created_at desc) where action = 'close_won';
create index if not exists closer_decisions_recent
  on public.closer_decisions (organization_id, created_at desc);

alter table public.closer_decisions enable row level security;

drop policy if exists closer_decisions_read on public.closer_decisions;
create policy closer_decisions_read on public.closer_decisions
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

-- Every 5 minutes, the same way the communicator is called.
do $$
declare cmd text;
begin
  select replace(command, '/api/cron/ghl-inbox-sweep', '/api/cron/closer') into cmd
  from cron.job where jobname = 'ghl-inbox-sweep' limit 1;
  if cmd is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'closer';
    perform cron.schedule('closer', '*/5 * * * *', cmd);
  end if;
end $$;
