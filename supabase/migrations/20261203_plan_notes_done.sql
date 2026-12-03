-- Günlük not tamamlandı işareti. Sadece ekleme.
alter table public.plan_notes add column if not exists done_at timestamptz;
