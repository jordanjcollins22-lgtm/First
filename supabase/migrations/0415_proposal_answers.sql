-- Proposal yes/no answers, read from what the client said (Jordan, Dec 30:
-- "proposal yes or no's should be automatically tracked, either from
-- transcripts or messages"). lib/data/proposal-answers.ts reads every text,
-- email, call transcript and proposal-page tap since a proposal went out and
-- saves one row per source here: yes, no, or no_answer (unclear). Recording
-- only: job_proposals is not changed. The account manager's Do now shows the
-- standing answer (latest yes/no) ready to save.

create table if not exists public.proposal_answers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  proposal_id uuid not null references public.job_proposals(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  answer text not null check (answer in ('yes', 'no', 'no_answer')),
  reason text,
  -- Their words that show it.
  quote text,
  source_kind text not null check (source_kind in ('text', 'email', 'call', 'proposal_page')),
  -- msg:<id>, call:<id>, inbox:<id>, page:<status>
  source_id text not null,
  source_at timestamptz not null,
  read_by text not null default 'ai' check (read_by in ('rules', 'ai')),
  created_at timestamptz not null default now(),
  unique (proposal_id, source_id)
);

create index if not exists proposal_answers_proposal on public.proposal_answers (proposal_id, source_at desc);

alter table public.proposal_answers enable row level security;

drop policy if exists proposal_answers_read on public.proposal_answers;
create policy proposal_answers_read on public.proposal_answers
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

-- Every 15 minutes, the same way the other scheduled routes are called.
do $$
declare cmd text;
begin
  select replace(command, '/api/cron/ghl-inbox-sweep', '/api/cron/proposal-answers') into cmd
  from cron.job where jobname = 'ghl-inbox-sweep' limit 1;
  if cmd is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'proposal-answers';
    perform cron.schedule('proposal-answers', '*/15 * * * *', cmd);
  end if;
end $$;
