-- Apex Shine public booking link (Jordan 2026-12-19): anyone can ask for a
-- quote at /detail/book/<username> with photos of their vehicles, and
-- ?ref=<code> credits the affiliate who sent them.
alter table public.detail_quotes
  add column if not exists photos jsonb not null default '[]'::jsonb,
  add column if not exists ref_code text,
  add column if not exists source text,
  -- Apex's own during/after photos of the job: [{path, kind, at}]. They feed
  -- the portfolio on Apex's home and on their booking link.
  add column if not exists job_photos jsonb not null default '[]'::jsonb;

create index if not exists detail_quotes_ref_code_idx
  on public.detail_quotes(partner_id, ref_code)
  where ref_code is not null;
