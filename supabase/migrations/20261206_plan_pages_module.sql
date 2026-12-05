-- Sayfanın hangi modülden açıldığı (Kişiler, Gezi planı …). Boşsa temel sayfa.
-- Hazır klasörler artık açılmıyor (uygulama kodu); eskileri kullanıcı "Klasörü kaldır" ile kaldırır, sayfalar klasörsüz olur.
alter table public.plan_pages add column if not exists module text;
