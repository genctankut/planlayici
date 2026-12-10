-- Notlar: dünyası seçilmeden kaydedilen hızlı notlar (world_id boş = "Hızlı notlar"). Sadece kısıt gevşetme, veri değişmez.
alter table public.plan_pages alter column world_id drop not null;
