-- Proje ekranı: projeler, gün gün plan, bütçe; görev ve sayfaların projeye bağlanması. Sadece ekleme
-- (plan_tasks.bucket kısıtına 'project' eklendi; mevcut satırlar etkilenmez).
create table if not exists public.plan_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  world_id uuid not null references public.plan_worlds(id) on delete cascade,
  name text not null,
  start_date date,
  end_date date,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists plan_projects_world on public.plan_projects (world_id);
alter table public.plan_projects enable row level security;
create policy "plan_projects own" on public.plan_projects for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.plan_project_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.plan_projects(id) on delete cascade,
  day date not null,
  city text,
  stay text,
  items jsonb not null default '[]'::jsonb,
  unique (project_id, day)
);
alter table public.plan_project_days enable row level security;
create policy "plan_project_days own" on public.plan_project_days for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.plan_project_budget (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.plan_projects(id) on delete cascade,
  name text not null,
  planned numeric not null default 0,
  spent numeric not null default 0,
  sort_order double precision not null default 0
);
alter table public.plan_project_budget enable row level security;
create policy "plan_project_budget own" on public.plan_project_budget for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.plan_tasks
  add column if not exists project_id uuid references public.plan_projects(id) on delete cascade,
  add column if not exists project_stage text not null default 'todo',
  add column if not exists due_date date;
alter table public.plan_tasks drop constraint if exists plan_tasks_bucket_check;
alter table public.plan_tasks add constraint plan_tasks_bucket_check
  check (bucket = any (array['inbox','plan','waiting','someday','project']));

alter table public.plan_pages
  add column if not exists project_id uuid references public.plan_projects(id) on delete cascade;
