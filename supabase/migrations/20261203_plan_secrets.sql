-- Claude anahtarı: yalnızca plan-claude edge function'ı (servis anahtarıyla) okur/yazar.
-- Bilerek hiç RLS politikası yok ve anon/authenticated yetkileri kaldırıldı: uygulama anahtarı asla geri okuyamaz.
create table if not exists public.plan_secrets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  anthropic_key text,
  updated_at timestamptz not null default now()
);
alter table public.plan_secrets enable row level security;
revoke all on public.plan_secrets from anon, authenticated;
