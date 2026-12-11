-- Notlar: iç içe klasörler (alt klasör). Üst klasör silinirse alt klasör üst seviyeye çıkar; uygulama silmeden önce zaten bir üste taşır.
alter table public.plan_folders add column if not exists parent_id uuid references public.plan_folders(id) on delete set null;
create index if not exists plan_folders_parent on public.plan_folders (parent_id);
