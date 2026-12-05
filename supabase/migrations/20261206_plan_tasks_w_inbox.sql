-- Dünya gelen kutusu: Claude bir notu dünyaya atınca w_inbox=true; Tankut yönlendirince false olur.
alter table public.plan_tasks add column if not exists w_inbox boolean not null default false;
