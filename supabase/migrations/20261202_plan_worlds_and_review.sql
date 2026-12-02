-- Dünyalar (alanlar) ve Claude onay alanları. Sadece ekleme; finans tablolarına dokunmaz.
create table if not exists public.plan_worlds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  sort_order double precision not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.plan_worlds enable row level security;
create policy "plan_worlds own" on public.plan_worlds for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.plan_tasks
  add column if not exists needs_review boolean not null default false,
  add column if not exists claude_title text;
