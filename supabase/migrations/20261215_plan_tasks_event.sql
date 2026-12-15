-- Planla: bir öğe görev ya da takvim etkinliği olabilir (15 Ara 2026).
-- Etkinlik: başlangıç (time_of_day) – bitiş (end_time) ya da tüm gün; Google Takvim'e gerçek süresiyle gider.
alter table public.plan_tasks add column if not exists kind text not null default 'task';
alter table public.plan_tasks add column if not exists end_time time;
alter table public.plan_tasks add column if not exists all_day boolean not null default false;
do $$ begin
  alter table public.plan_tasks add constraint plan_tasks_kind_chk check (kind in ('task','event'));
exception when duplicate_object then null; end $$;

-- Uygulamadan silinen ve Google'a aktarılmış öğe: Google'daki kopyası 2 saatlik aktarımda kaldırılsın diye sıraya yazılır.
-- Satır silinmez; aktarım işi handled_at doldurur.
create table if not exists public.plan_gcal_removals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  gcal_event_id text not null,
  title text,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
alter table public.plan_gcal_removals enable row level security;
do $$ begin
  create policy "plan_gcal_removals own" on public.plan_gcal_removals for select using (auth.uid() = user_id);
exception when duplicate_object then null; end $$;

create or replace function public.plan_tasks_gcal_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.gcal_event_id is not null then
    insert into public.plan_gcal_removals (user_id, gcal_event_id, title) values (old.user_id, old.gcal_event_id, old.title);
  end if;
  return old;
end $$;

do $$ begin
  create trigger plan_tasks_gcal_queue before delete on public.plan_tasks
    for each row execute function public.plan_tasks_gcal_queue();
exception when duplicate_object then null; end $$;
