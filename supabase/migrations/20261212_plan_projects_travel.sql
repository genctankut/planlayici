-- 12 Ara 2026: yıllık seyahat planı verisi (yalnızca ekleme)
alter table public.plan_projects add column if not exists travel jsonb;
