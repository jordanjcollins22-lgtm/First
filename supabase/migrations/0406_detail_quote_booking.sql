-- Apex Shine: after paying, the client picks a day + start time on their quote
-- page, and the job goes on Apex's schedule. "YYYY-MM-DD HH:MM", Eastern.
alter table public.detail_quotes add column if not exists booked_for text;

-- One job per start time per partner.
create unique index if not exists detail_quotes_booked_slot_idx
  on public.detail_quotes(partner_id, booked_for)
  where booked_for is not null;
