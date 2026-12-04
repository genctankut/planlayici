-- Google Takvim aktarımı: görev en son ne zaman takvime yazıldı.
-- Saatlik aktarım yalnızca gcal_event_id boş olan ya da updated_at > gcal_synced_at olan görevlere dokunur.
alter table public.plan_tasks add column if not exists gcal_synced_at timestamptz;
