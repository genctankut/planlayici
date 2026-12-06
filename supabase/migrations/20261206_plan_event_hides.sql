-- Çöpe atılan (gizlenen) iş toplantıları. Takvim verisi silinmez; geri alınabilir.
create table if not exists public.plan_event_hides (
  user_id uuid not null default auth.uid(),
  ev_key text not null,
  title text,
  starts_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, ev_key)
);
alter table public.plan_event_hides enable row level security;
create policy "plan_event_hides own" on public.plan_event_hides for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
