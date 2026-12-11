-- Projeler bölümü (12 Ara): yalnızca EKLEME. Var olan hiçbir satır, tablo ya da kural değişmez/silinmez.
-- Projelere amaç, bitti ölçüsü, grup, kararlar, kaynaklar alanları; yeni "ana adımlar" tablosu;
-- görevlere adım, önceki görev ve doğduğu not bağlantısı.
alter table public.plan_projects
  add column if not exists goal text,
  add column if not exists done_crit text,
  add column if not exists status text not null default 'devam',
  add column if not exists wait_reason text,
  add column if not exists done_on date,
  add column if not exists decisions jsonb not null default '[]'::jsonb,
  add column if not exists resources jsonb not null default '[]'::jsonb;

create table if not exists public.plan_project_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  project_id uuid not null,
  title text not null,
  status text not null default 'Planlandı',
  due_date date,
  done_crit text,
  sort_order double precision not null default 0,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists plan_project_steps_project on public.plan_project_steps (project_id);
alter table public.plan_project_steps enable row level security;
create policy "plan_project_steps own" on public.plan_project_steps for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.plan_tasks
  add column if not exists step_id uuid,
  add column if not exists depends_on uuid,
  add column if not exists from_page_id uuid;
