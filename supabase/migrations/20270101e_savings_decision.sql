-- Birikim: her varlık için karar (sat = satılacak, tut = kalacak, boş = karar yok) ve kısa not. Yalnızca ekleme.
-- Mevcut satır güvenliği geçerli: yalnızca hane yöneticisi görür ve değiştirir.
alter table public.savings_assets
  add column if not exists decision text check (decision in ('sat','tut')),
  add column if not exists decision_note text check (length(decision_note) <= 200);
