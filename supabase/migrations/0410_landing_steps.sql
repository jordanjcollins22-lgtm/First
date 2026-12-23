-- Where people leave the ad landing pages (Jordan 2026-12-23).
--
-- The salting ad sent 3 people to /salt and none of them reached the card,
-- and nothing said which screen they stopped on. One row per visit per step,
-- written by the page as they go: /salt (address, house, what you get,
-- details, card, paid) and /junk (what, photos, address, contact, sent).
--
-- visit_id is a random id the browser makes for one visit, not a person.
-- Written and read only with the service role (no client policies).
create table if not exists public.landing_steps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  page text not null check (page in ('salt', 'junk')),
  visit_id text not null check (char_length(visit_id) between 8 and 64),
  step text not null check (char_length(step) between 1 and 24),
  detail text check (detail is null or char_length(detail) <= 60),
  -- The ad, from the link: utm_content says which ad (salting-a, salting-b).
  source text check (source is null or char_length(source) <= 60),
  ad text check (ad is null or char_length(ad) <= 60),
  created_at timestamptz not null default now(),
  unique (page, visit_id, step)
);

create index if not exists landing_steps_page_time_idx
  on public.landing_steps(page, created_at desc);

alter table public.landing_steps enable row level security;
