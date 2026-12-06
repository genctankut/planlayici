-- Dünya sol menü sırası (gorev, plan, f:id, p:id, pr:id)
alter table plan_worlds add column if not exists side_order text[];
