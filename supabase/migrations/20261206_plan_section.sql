-- Sol menüde Görevler / Plan başlıkları için
alter table plan_pages add column if not exists section text;
alter table plan_folders add column if not exists section text;
