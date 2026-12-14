-- Apex Shine: one optional discount per detail quote ({key,label,kind,amount,beforeCents,cents}).
alter table public.detail_quotes add column if not exists discount jsonb;
