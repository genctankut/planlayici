-- Seyahat planı → Bütçe uygulaması (22 Ara 2026, Tankut).
-- Planlayıcıdaki onaylı tatil, bütçenin household_settings.settings.plans listesine type='travel' plan olarak yazılır.
-- Yalnız ekleme/güncelleme: planlayıcıdan gelen kalemlerin id'si 'pl-' ile başlar; bütçede elle girilmiş kalemlere dokunulmaz.
-- security invoker: yazma, bütçenin kendi kuralıyla (yönetici) sınırlı.

create or replace function public.plan_budget_travel_list()
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p->>'id', 'name', p->>'name', 'plannerTripId', p->>'plannerTripId', 'startDate', p->>'startDate')), '[]'::jsonb)
  from household_settings s, jsonb_array_elements(coalesce(s.settings->'plans', '[]'::jsonb)) p
  where is_household_admin(s.household_id) and p->>'type' = 'travel';
$$;

create or replace function public.plan_trip_to_budget(p_trip_id text, p_target text, p_plan jsonb)
returns text language plpgsql security invoker set search_path = public as $$
declare
  hh uuid;
  plans jsonb;
  idx int;
  cur jsonb;
  kept jsonb;
  pid text;
begin
  select household_id into hh from household_settings where is_household_admin(household_id) limit 1;
  if hh is null then raise exception 'Bütçede yönetici yetkisi yok'; end if;
  select coalesce(settings->'plans', '[]'::jsonb) into plans from household_settings where household_id = hh for update;

  select (o - 1)::int into idx from jsonb_array_elements(plans) with ordinality as e(p, o)
    where p->>'plannerTripId' = p_trip_id or (p_target is not null and p->>'id' = p_target)
    order by (p->>'plannerTripId' = p_trip_id) desc nulls last limit 1;

  if idx is null then
    pid := gen_random_uuid()::text;
    cur := jsonb_build_object('id', pid, 'type', 'travel', 'budget', 0, 'items', '[]'::jsonb, 'destination', '', 'tripStatus', 'Planlanıyor', 'tripNotes', 'Planlayıcıdan')
      || (p_plan - 'lineItems') || jsonb_build_object('plannerTripId', p_trip_id, 'lineItems', coalesce(p_plan->'lineItems', '[]'::jsonb));
    plans := plans || jsonb_build_array(cur);
  else
    cur := plans->idx;
    pid := cur->>'id';
    select coalesce(jsonb_agg(i), '[]'::jsonb) into kept from jsonb_array_elements(coalesce(cur->'lineItems', '[]'::jsonb)) i where coalesce(i->>'id', '') not like 'pl-%';
    cur := cur || jsonb_build_object('plannerTripId', p_trip_id, 'lineItems', kept || coalesce(p_plan->'lineItems', '[]'::jsonb));
    if coalesce(cur->>'startDate', '') = '' then cur := cur || jsonb_build_object('startDate', p_plan->>'startDate'); end if;
    if coalesce(cur->>'endDate', '') = '' then cur := cur || jsonb_build_object('endDate', p_plan->>'endDate'); end if;
    plans := jsonb_set(plans, array[idx::text], cur);
  end if;

  update household_settings set settings = jsonb_set(settings, '{plans}', plans), updated_at = now() where household_id = hh;
  return pid;
end $$;

grant execute on function public.plan_budget_travel_list() to authenticated;
grant execute on function public.plan_trip_to_budget(text, text, jsonb) to authenticated;
