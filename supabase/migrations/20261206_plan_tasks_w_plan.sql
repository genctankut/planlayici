-- Dünya: Plan'a atılan, güne yerleşmeyi bekleyen görevler
alter table plan_tasks add column if not exists w_plan boolean not null default false;
