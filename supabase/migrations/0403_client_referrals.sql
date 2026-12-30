-- Refer a friend after an order (Jordan, Dec 13).
--
-- Every client gets a share link once they have placed an order
-- (/book?friend=<code>). A friend who books through it is marked on their
-- job, gets a credit off their first job when they accept, and the client who
-- sent them is owed a reward once the friend's job is paid.
--
-- customers.referral_code   the client's own code, made the first time the
--                           confirmation page is shown.
-- jobs.referred_by_customer_id  the client whose link the friend booked through.
-- jobs.referral_reward_given_at when the office gave the referrer their reward.

alter table public.customers add column if not exists referral_code text;
create unique index if not exists customers_referral_code_key
  on public.customers (lower(referral_code)) where referral_code is not null;

alter table public.jobs add column if not exists referred_by_customer_id uuid
  references public.customers(id) on delete set null;
alter table public.jobs add column if not exists referral_reward_given_at timestamptz;
create index if not exists jobs_referred_by_customer_idx
  on public.jobs (referred_by_customer_id) where referred_by_customer_id is not null;
