-- JS Flip (Jordan 2026-12-26): a flipping game behind the company login at
-- /flip. The Market shows REAL items the owner adds here; it starts empty.
-- What players do with them (offers, cash, garage, buyers) is a game saved
-- per player. The app reads and writes both tables with the service key, so
-- row level security is on with no policies.

create table if not exists public.flip_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  category text not null default 'Other',
  description text not null default '',
  -- Public URLs of the photos in the flip-photos bucket, first is the cover.
  photos jsonb not null default '[]'::jsonb,
  asking_price integer not null check (asking_price > 0),
  resale_value integer not null check (resale_value > 0),
  repair_cost integer not null default 0 check (repair_cost >= 0),
  condition text not null default 'Good',
  -- Truck space: 1 small, 2 medium, 3 large.
  size integer not null default 1 check (size between 1 and 3),
  location text not null default '',
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists flip_items_org_active_idx on public.flip_items(organization_id, active, created_at desc);

create table if not exists public.flip_saves (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.flip_items enable row level security;
alter table public.flip_saves enable row level security;

-- Item photos are public pictures of things for sale, like a listing.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('flip-photos', 'flip-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
