-- Seyahat → Bütçe geri alma (22 Ara 2026, Tankut "onayladığımı geri alabilmeliyim").
-- Bütçedeki plandan yalnız planlayıcı kalemleri ('pl-' ile başlayan) çıkarılır; elle girilen kalemler kalır.
-- Plan planlayıcının açtığı bir plansa ve içinde başka kalem kalmadıysa listeden çıkarılır; yoksa yalnız bağ kalkar.
create or replace function public.plan_trip_from_budget(p_trip_id text)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  hh uuid;
  plans jsonb;
  idx int;
  cur jsonb;
  kept jsonb;
begin
  select household_id into hh from household_settings where is_household_admin(household_id) limit 1;
  if hh is null then raise exception 'Bütçede yönetici yetkisi yok'; end if;
  select coalesce(settings->'plans', '[]'::jsonb) into plans from household_settings where household_id = hh for update;
  select (o - 1)::int into idx from jsonb_array_elements(plans) with ordinality as e(p, o) where p->>'plannerTripId' = p_trip_id limit 1;
  if idx is null then return false; end if;
  cur := plans->idx;
  select coalesce(jsonb_agg(i), '[]'::jsonb) into kept from jsonb_array_elements(coalesce(cur->'lineItems', '[]'::jsonb)) i where coalesce(i->>'id', '') not like 'pl-%';
  if jsonb_array_length(kept) = 0 and cur->>'tripNotes' = 'Planlayıcıdan' then
    plans := plans - idx;
  else
    plans := jsonb_set(plans, array[idx::text], (cur - 'plannerTripId') || jsonb_build_object('lineItems', kept));
  end if;
  update household_settings set settings = jsonb_set(settings, '{plans}', plans), updated_at = now() where household_id = hh;
  return true;
end $$;
grant execute on function public.plan_trip_from_budget(text) to authenticated;
