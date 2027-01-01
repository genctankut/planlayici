-- Birikim: her varlık için karar (sat = satılacak, tut = kalacak, boş = karar yok), kısa not ve sıradaki kontrol tarihi. Yalnızca ekleme.
-- review_sure = false ise tarih tahminidir.
-- Mevcut satır güvenliği geçerli: yalnızca hane yöneticisi görür ve değiştirir.
alter table public.savings_assets
  add column if not exists decision text check (decision in ('sat','tut')),
  add column if not exists decision_note text check (length(decision_note) <= 200),
  add column if not exists review_on date,
  add column if not exists review_what text check (length(review_what) <= 80),
  add column if not exists review_sure boolean not null default false;
