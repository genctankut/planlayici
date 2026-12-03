-- Claude özellikleri: sınıflandırma izi, Claude'un ürettiği özet/öneriler, kullanım sayacı. Sadece ekleme.
alter table public.plan_tasks
  add column if not exists claude_at timestamptz,      -- Claude bu kaydı ne zaman işledi (tekrar işlenmesin)
  add column if not exists claude_note text,           -- kısa gerekçe ya da link özeti
  add column if not exists gcal_event_id text;         -- Google Takvim'e aktarıldıysa etkinlik kimliği

alter table public.plan_pages
  add column if not exists claude_new boolean not null default false; -- Claude yerleştirdi, Tankut henüz bakmadı

-- Claude'un ürettikleri: hafta özeti + öneriler (kind 'week', key = pazartesi), dünya özeti (kind 'world', key = dünya adı),
-- Strava haftalık koşu özeti (kind 'strava', key = pazartesi).
create table if not exists public.plan_claude (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null,
  key text not null,
  body jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, kind, key)
);
alter table public.plan_claude enable row level security;
create policy "plan_claude own" on public.plan_claude for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Aylık kullanım ve harcama tavanı (yalnızca sunucu yazar, kullanıcı okur).
create table if not exists public.plan_claude_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month text not null,
  calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric not null default 0,
  primary key (user_id, month)
);
alter table public.plan_claude_usage enable row level security;
create policy "plan_claude_usage read own" on public.plan_claude_usage for select using (auth.uid() = user_id);
