-- Notion gibi serbest sayfa: içerik blok listesi (metin, başlık, yapılacaklar, tablo, link).
-- body yine düz metin özetiyle doldurulur (Claude'a sor bunu okur).
alter table plan_pages add column if not exists blocks jsonb;
