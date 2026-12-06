-- Planla: hafta içi gün bölümü (sabah 06-08 / iş 08-17 / 17 sonrası) ve gün içi elle sıra
alter table plan_tasks add column if not exists day_part text check (day_part in ('morning','work','evening'));
alter table plan_tasks add column if not exists day_order double precision;
