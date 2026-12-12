-- Adım ve görevlere isteğe bağlı bütçe (12 Ara): yalnızca EKLEME, boş sütunlar.
alter table public.plan_project_steps
  add column if not exists budget_target numeric,
  add column if not exists budget_spent numeric;
alter table public.plan_tasks
  add column if not exists budget_target numeric,
  add column if not exists budget_spent numeric;
