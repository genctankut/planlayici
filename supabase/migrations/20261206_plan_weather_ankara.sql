-- Hava durumu varsayılan konumu Ankara (Tankut Ankara'da yaşıyor).
alter table plan_settings
  alter column weather_lat set default 39.9334,
  alter column weather_lon set default 32.8597,
  alter column weather_place set default 'Ankara';
update plan_settings set weather_lat = 39.9334, weather_lon = 32.8597, weather_place = 'Ankara' where weather_place = 'İstanbul';
