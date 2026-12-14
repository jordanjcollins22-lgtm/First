-- Auto-reply to every client text within minutes, and the 5-minute text to
-- Jace and Jordan when a person has to answer (lib/data/auto-reply.ts,
-- Jordan Dec 7). Adds columns only; safe to run twice.

alter table public.ghl_inbound_messages
  add column if not exists auto_reply_status text,
  add column if not exists auto_reply_text text,
  add column if not exists auto_reply_message_id text,
  add column if not exists auto_replied_at timestamptz,
  add column if not exists auto_reply_note text,
  add column if not exists staff_texted_at timestamptz,
  add column if not exists staff_retexted_at timestamptz,
  add column if not exists human_replied_at timestamptz;

-- Everything already captured is old news: mark it so the first run doesn't
-- answer messages from before the switch was turned on.
update public.ghl_inbound_messages
  set auto_reply_status = 'before_auto_reply'
  where auto_reply_status is null and received_at < now() - interval '20 minutes';

create index if not exists ghl_inbound_messages_auto_reply_idx
  on public.ghl_inbound_messages (organization_id, received_at desc)
  where auto_reply_status is null or auto_reply_status = 'held';
