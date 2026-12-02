-- Bugün ekranı günlük not defteri (İş / Kişisel). Sadece ekleme.
create table if not exists public.plan_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null default current_date,
  kind text not null default 'is' check (kind in ('is','kisisel')),
  body text not null,
  sent_task_id uuid references public.plan_tasks(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists plan_notes_user_day on public.plan_notes (user_id, day);
alter table public.plan_notes enable row level security;
create policy "plan_notes own" on public.plan_notes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
