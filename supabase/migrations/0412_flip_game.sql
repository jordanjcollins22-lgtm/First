-- Flip (Jordan 2026-12-26): the company's buy-and-resell app at /flip,
-- laid out like a flipping game's phone (Market, Deals, Sell, Jobs, Garage)
-- but all real: real items found for sale, real offers, real money paid,
-- real Marketplace listings and buyers. Starts empty. Anyone with a company
-- login works the same shared list. The app reads and writes with the
-- service key, so row level security is on with no policies.

create table if not exists public.flip_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- found -> negotiating -> bought -> listed -> sold, or passed.
  status text not null default 'found'
    check (status in ('found', 'negotiating', 'bought', 'listed', 'sold', 'passed')),
  title text not null,
  category text not null default 'Other',
  description text not null default '',
  -- Public URLs in the flip-photos bucket; the first is the cover.
  photos jsonb not null default '[]'::jsonb,
  source_url text not null default '',
  seller_name text not null default '',
  location text not null default '',
  asking_price integer check (asking_price >= 0),
  resale_estimate integer check (resale_estimate >= 0),
  repair_estimate integer not null default 0 check (repair_estimate >= 0),
  offer_amount integer check (offer_amount >= 0),
  seller_counter integer check (seller_counter >= 0),
  meetup_at timestamptz,
  meetup_place text not null default '',
  bought_price integer check (bought_price >= 0),
  bought_at timestamptz,
  repair_spent integer not null default 0 check (repair_spent >= 0),
  other_costs integer not null default 0 check (other_costs >= 0),
  list_price integer check (list_price >= 0),
  listing_title text not null default '',
  listing_text text not null default '',
  -- [{platform, url}] where it is posted for sale.
  listings jsonb not null default '[]'::jsonb,
  -- [{id, buyer, amount, note, at}] real buyer offers, logged by hand.
  offers jsonb not null default '[]'::jsonb,
  sold_price integer check (sold_price >= 0),
  sold_to text not null default '',
  sold_at timestamptz,
  notes text not null default '',
  added_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists flip_items_org_status_idx on public.flip_items(organization_id, status, updated_at desc);

alter table public.flip_items enable row level security;

-- Item photos are pictures of things for sale, like a listing.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('flip-photos', 'flip-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
