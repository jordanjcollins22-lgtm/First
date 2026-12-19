-- Partner booking pages (Jordan 2026-12-18, the roofer first).
-- A partner company gets a public page /booking/<slug> where clients book an
-- open time and send name, email, phone, address, notes and photos. The same
-- page with ?ref=<code> is an affiliate link: the booking is marked as sent by
-- that referrer. The partner logs in at /booking/login to see their schedule.
-- Read and written only by the server (service role); RLS on, no policies.

create table if not exists public.booking_partners (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  -- Login: lowercase username + scrypt "salt:hash" (hex).
  username text not null unique,
  password_hash text not null,
  -- The key kept in the httpOnly session cookie, never in a link.
  session_key text not null unique,
  company_name text not null,
  -- Storage path in canvas-images, null until they upload a logo.
  logo_path text,
  -- Days, times, notify email, phone, color, referrer codes (lib/partner-booking.ts).
  settings jsonb not null default '{}'::jsonb,
  -- Team section: roles (playbooks), sales reps, applicants (lib/partner-team.ts).
  team jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.partner_bookings (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.booking_partners(id) on delete cascade,
  slot_date date not null,
  -- "HH:MM", Eastern.
  slot_time text not null,
  name text not null,
  email text not null,
  phone text not null,
  address text not null,
  notes text,
  -- Storage paths in canvas-images.
  photos jsonb not null default '[]'::jsonb,
  -- The ?ref= code it came through, and that referrer's name at the time.
  ref_code text,
  ref_name text,
  -- booked | done | cancelled
  status text not null default 'booked',
  -- The sales rep it's assigned to (an id from booking_partners.team.reps).
  assigned_to text,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No double-booking: one live booking per partner per start time. A cancelled
-- booking frees its time.
create unique index if not exists partner_bookings_slot_idx
  on public.partner_bookings(partner_id, slot_date, slot_time)
  where status <> 'cancelled';

create index if not exists partner_bookings_partner_idx
  on public.partner_bookings(partner_id, slot_date);

alter table public.booking_partners enable row level security;
alter table public.partner_bookings enable row level security;

-- Storm map (Jordan 2026-12-19): what the roofer logged at each house.
create table if not exists public.partner_doors (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.booking_partners(id) on delete cascade,
  parcel_key text not null,
  address text not null default '',
  lat double precision not null,
  lng double precision not null,
  status text not null default 'none',
  note text not null default '',
  updated_at timestamptz not null default now(),
  unique (partner_id, parcel_key)
);
create index if not exists partner_doors_where_idx on public.partner_doors(partner_id, lat, lng);
alter table public.partner_doors enable row level security;
