-- Haftalık iş (gün belli değil) ve girilecek toplantı seçimi. Sadece ekleme.
alter table public.plan_tasks add column if not exists plan_week date; -- "bu hafta bir ara": haftanın pazartesisi
create table if not exists public.plan_event_picks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ev_key text not null, -- başlık|başlangıç (takvim her gün yeniden yazıldığı için kimlik değil anahtar)
  created_at timestamptz not null default now(),
  primary key (user_id, ev_key)
);
alter table public.plan_event_picks enable row level security;
create policy "plan_event_picks own" on public.plan_event_picks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
