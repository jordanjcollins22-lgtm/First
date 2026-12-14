-- Lights leads with no photo of the house online wait for theirs (Jordan, Dec 7).
alter table public.ad_leads drop constraint if exists ad_leads_status_check;
alter table public.ad_leads add constraint ad_leads_status_check check (status in (
  'new', 'proposal_sent', 'needs_address', 'needs_photo', 'needs_human', 'declined_area',
  'accepted', 'paid', 'not_interested', 'failed', 'duplicate'
));
