-- Customer message tickets (Jordan, Nov 28): every time a customer writes in
-- (a text, or email, Facebook, Instagram or Google chat through HighLevel)
-- they get a ticket. If they already have an open one, the message joins it
-- instead of opening a second. A ticket stays open until someone closes it;
-- the next message after that opens a fresh one.
--
-- "One open ticket per person" is the partial unique index below, so two
-- messages arriving in the same second (webhook and sweep) still make one.
create table if not exists public.message_tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Who the ticket is for: the HighLevel contact id, else the phone's last
  -- 10 digits, else the email. Same person, same key.
  person_key text not null,
  contact_id text,
  phone text,
  email text,
  contact_name text,
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  last_message text,
  last_channel text,
  message_count int not null default 1,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_by_name text,
  close_note text
);

create unique index if not exists message_tickets_one_open_per_person
  on public.message_tickets (organization_id, person_key) where status = 'open';
create index if not exists message_tickets_open_idx
  on public.message_tickets (organization_id, last_message_at desc) where status = 'open';

alter table public.ghl_inbound_messages
  add column if not exists ticket_id uuid references public.message_tickets(id) on delete set null;
create index if not exists ghl_inbound_messages_ticket_idx on public.ghl_inbound_messages (ticket_id);

alter table public.message_tickets enable row level security;

-- Office staff read their own business's tickets; opening and closing go
-- through the server (service role), which checks the role first.
drop policy if exists message_tickets_read on public.message_tickets;
create policy message_tickets_read on public.message_tickets
  for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));

-- Open a ticket for this person, or add the message to the one already open.
-- Returns the ticket id.
create or replace function public.touch_message_ticket(
  p_org uuid,
  p_person_key text,
  p_contact_id text,
  p_phone text,
  p_email text,
  p_name text,
  p_customer_id uuid,
  p_body text,
  p_channel text,
  p_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.message_tickets as t (
    organization_id, person_key, contact_id, phone, email, contact_name, customer_id,
    opened_at, last_message_at, last_message, last_channel, message_count
  ) values (
    p_org, p_person_key, p_contact_id, p_phone, p_email, p_name, p_customer_id,
    p_at, p_at, left(p_body, 500), p_channel, 1
  )
  on conflict (organization_id, person_key) where status = 'open'
  do update set
    message_count = t.message_count + 1,
    last_message_at = greatest(t.last_message_at, excluded.last_message_at),
    last_message = case when excluded.last_message_at >= t.last_message_at then excluded.last_message else t.last_message end,
    last_channel = case when excluded.last_message_at >= t.last_message_at then excluded.last_channel else t.last_channel end,
    contact_name = coalesce(t.contact_name, excluded.contact_name),
    contact_id = coalesce(t.contact_id, excluded.contact_id),
    phone = coalesce(t.phone, excluded.phone),
    email = coalesce(t.email, excluded.email),
    customer_id = coalesce(t.customer_id, excluded.customer_id)
  returning t.id into v_id;
  return v_id;
end;
$$;

revoke all on function public.touch_message_ticket(uuid, text, text, text, text, text, uuid, text, text, timestamptz) from public, anon, authenticated;

comment on table public.message_tickets is
  'One open ticket per person who writes in through HighLevel. New messages join the open ticket; closing it means the next message opens a new one.';

-- Messages from the last 14 days that have no ticket yet get one, oldest
-- first, so people already waiting show up. Team members' own texts (saved
-- already handled) are left out. Safe to run twice: only rows without a
-- ticket are touched.
do $$
declare
  m record;
  v_ticket uuid;
begin
  for m in
    select id, organization_id, contact_id, phone, email, contact_name, customer_id, body, channel, received_at,
           coalesce(contact_id, nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10), ''), lower(email)) as person_key
    from public.ghl_inbound_messages
    where ticket_id is null and handled_at is null and received_at > now() - interval '14 days'
    order by received_at
  loop
    continue when m.person_key is null;
    v_ticket := public.touch_message_ticket(m.organization_id, m.person_key, m.contact_id, m.phone, m.email,
      m.contact_name, m.customer_id, m.body, m.channel, m.received_at);
    update public.ghl_inbound_messages set ticket_id = v_ticket where id = m.id;
  end loop;
end $$;
