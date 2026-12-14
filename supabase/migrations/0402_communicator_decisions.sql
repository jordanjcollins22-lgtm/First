-- The one communicator AI (Jordan, Dec 9): every trigger and every captured
-- HighLevel message goes to one AI that understands every conversation. Each
-- row is what it understood and decided for one event (lib/data/communicator.ts).
-- status: shadow = decided only, nothing sent (until the system is switched on);
-- duplicate = same conversation already decided from the HighLevel inbox;
-- failed = the AI gave no usable answer (note says why).
create table if not exists public.communicator_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_table text not null check (source_table in ('contact_events', 'ghl_inbound_messages')),
  source_id text not null,
  item int,
  sop_key text not null,
  platform text not null,
  person_name text,
  contact_id text,
  customer_id uuid references public.customers(id) on delete set null,
  said text not null default '',
  understood text,
  category text,
  action text check (action in ('reply', 'team', 'hold', 'none')),
  reply_channel text,
  reply text,
  public_reply text,
  for_team text,
  escalate_to text,
  sop_step text,
  status text not null default 'shadow' check (status in ('shadow', 'duplicate', 'failed', 'approved', 'sent', 'skipped')),
  note text,
  created_at timestamptz not null default now()
);

create unique index if not exists communicator_decisions_source
  on public.communicator_decisions (source_table, source_id);
create index if not exists communicator_decisions_recent
  on public.communicator_decisions (organization_id, created_at desc);

alter table public.communicator_decisions enable row level security;

drop policy if exists communicator_decisions_read on public.communicator_decisions;
create policy communicator_decisions_read on public.communicator_decisions
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

-- Every minute, with the same scheduler token as the inbox sweep.
do $$
declare cmd text;
begin
  select replace(command, '/api/cron/ghl-inbox-sweep', '/api/cron/communicator') into cmd
  from cron.job where jobname = 'ghl-inbox-sweep' limit 1;
  if cmd is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'communicator';
    perform cron.schedule('communicator', '* * * * *', cmd);
  end if;
end $$;
