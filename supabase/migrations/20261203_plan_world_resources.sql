-- Dünya ekranı Kaynak: klasörler ve sayfalar (not, checklist, tablo, link). Sadece ekleme.
create table if not exists public.plan_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  world_id uuid not null references public.plan_worlds(id) on delete cascade,
  name text not null,
  is_archive boolean not null default false,
  sort_order double precision not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists plan_folders_world on public.plan_folders (world_id);
alter table public.plan_folders enable row level security;
create policy "plan_folders own" on public.plan_folders for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.plan_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  world_id uuid not null references public.plan_worlds(id) on delete cascade,
  folder_id uuid references public.plan_folders(id) on delete set null,
  title text not null,
  kind text not null default 'note' check (kind in ('note','checklist','table','link')),
  body text,
  url text,
  items jsonb not null default '[]'::jsonb,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists plan_pages_world on public.plan_pages (world_id);
alter table public.plan_pages enable row level security;
create policy "plan_pages own" on public.plan_pages for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
