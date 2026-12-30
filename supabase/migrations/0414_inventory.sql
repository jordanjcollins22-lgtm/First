-- Inventory (Jordan, Dec 30 2026): quantities on hand, what each job has
-- reserved, the pick onto the job's pallet and the return at end of day.
--
-- Copied from how the big operators run it (research doc in the thread
-- "Build our inventory system"):
--   * Amazon's inventory ledger: on hand is never typed over. Every change
--     is a row in inventory_movements (receive, pick, return, adjust,
--     count), and on hand is the sum of the rows.
--   * Reserved vs available (every ERP): a job's pick lines reserve stock
--     until they are on the pallet; available = on hand - reserved.
--   * Fixed, labeled homes (Toyota 5S / shadow boards): each item has one
--     shelf location (A1-2 style). Blank until the shop shelves are labeled.
--   * One pick list per job behind the QR on its printed Schedule page, with
--     the same columns: materials Ordered / On shelf / Pallet / Returned,
--     tools Pallet / Returned, each stamped with the initials of whoever did it.
--
-- The pick page has no login (the job's random id is the key, like /crew), so
-- it reads and writes through the server with the service role. Office staff
-- read their own business's rows.

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- How it flows: material = bought for the job (Ordered / On shelf / Pallet /
  -- Returned leftovers); tool = kept in the shop, goes out and comes back
  -- (Pallet / Returned).
  kind text not null check (kind in ('material', 'tool')),
  -- Which list it prints under on the Schedule: Materials, Tools, Supplies,
  -- Protective gear ... Free text so a new list needs no migration.
  category text,
  name text not null,
  -- Shown in the item name on the Schedule, e.g. "2 cu ft / bag".
  size_label text,
  unit text,
  -- Tool group key, G1 hand cutting ... G4 cleanup and hauling.
  tool_group text,
  -- Shelf label like "A1-2". Null = not labeled yet (never guessed).
  shelf text,
  -- Reorder when available drops to this (two-bin / min). Null = not set.
  reorder_at numeric,
  -- Link to the priced materials list, when this is one of those.
  material_id uuid references public.materials(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists inventory_items_name_idx
  on public.inventory_items (organization_id, kind, lower(name), coalesce(size_label, ''));

-- One pick list per job.
create table if not exists public.job_picks (
  job_id uuid primary key references public.jobs(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- open: still to pick. picked: everything is on the pallet. returned: back at the shop.
  status text not null default 'open' check (status in ('open', 'picked', 'returned')),
  -- Where the picker goes, e.g. "Shop storage shelves". Never an address we don't have.
  pick_from text,
  work_date date,
  picked_at timestamptz,
  picked_by text,
  returned_at timestamptz,
  returned_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.job_pick_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.job_picks(job_id) on delete cascade,
  item_id uuid references public.inventory_items(id) on delete set null,
  -- The Schedule key (MU, T1 ...), so paper and screen match.
  line_key text not null,
  kind text not null check (kind in ('material', 'tool')),
  -- The Schedule list it sits under (Materials, Tools, Supplies, Protective gear ...).
  category text,
  label text not null,
  qty numeric not null check (qty > 0),
  unit text,
  tool_group text,
  sort int not null default 0,
  -- Materials only: who ordered it (time/details live in the Addendum) and who put it on the shelf.
  ordered_by text,
  ordered_at timestamptz,
  on_shelf_by text,
  on_shelf_at timestamptz,
  pallet_by text,
  pallet_at timestamptz,
  returned_by text,
  returned_at timestamptz,
  -- How many came back (tools: all of them; materials: leftover bags). Null = not returned yet.
  returned_qty numeric,
  -- Problem button: missing, damaged, wrong count. Cleared by the office.
  problem text,
  problem_at timestamptz,
  unique (job_id, line_key)
);

create index if not exists job_pick_lines_item_idx on public.job_pick_lines (item_id);

-- The ledger. Never updated or deleted: a mistake is fixed by a new row.
create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  kind text not null check (kind in ('receive', 'pick', 'return', 'adjust', 'count')),
  -- Signed change to on hand (pick is negative, return positive). For a
  -- count, the difference between what was counted and what the ledger said.
  qty numeric not null,
  initials text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists inventory_movements_item_idx on public.inventory_movements (item_id, created_at);

-- On hand, reserved and available per item.
-- Tools leave on hand when picked and come back when returned, so a tool out
-- on a job shows as "out", not lost. Reserved = open job lines not yet on a pallet.
create or replace view public.inventory_levels with (security_invoker = true) as
select
  i.id as item_id,
  i.organization_id,
  coalesce((select sum(m.qty) from public.inventory_movements m where m.item_id = i.id), 0) as on_hand,
  exists (select 1 from public.inventory_movements m where m.item_id = i.id and m.kind in ('count', 'receive')) as counted,
  coalesce((
    select sum(l.qty) from public.job_pick_lines l join public.job_picks p on p.job_id = l.job_id
    where l.item_id = i.id and l.pallet_at is null and p.status = 'open'
  ), 0) as reserved,
  coalesce((
    select sum(l.qty - coalesce(l.returned_qty, 0)) from public.job_pick_lines l
    where l.item_id = i.id and l.kind = 'tool' and l.pallet_at is not null and l.returned_at is null
  ), 0) as out_on_jobs
from public.inventory_items i;

alter table public.inventory_items enable row level security;
alter table public.job_picks enable row level security;
alter table public.job_pick_lines enable row level security;
alter table public.inventory_movements enable row level security;

drop policy if exists inventory_items_read on public.inventory_items;
create policy inventory_items_read on public.inventory_items for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));
drop policy if exists job_picks_read on public.job_picks;
create policy job_picks_read on public.job_picks for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));
drop policy if exists job_pick_lines_read on public.job_pick_lines;
create policy job_pick_lines_read on public.job_pick_lines for select to authenticated
  using (job_id in (select job_id from public.job_picks where organization_id in (select organization_id from public.profiles where id = auth.uid())));
drop policy if exists inventory_movements_read on public.inventory_movements;
create policy inventory_movements_read on public.inventory_movements for select to authenticated
  using (organization_id in (select organization_id from public.profiles where id = auth.uid()));
