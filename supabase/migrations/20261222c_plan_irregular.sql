-- Düzensiz giderler planı (22 Ara 2026, Tankut). Yalnız ekleme.
-- Planlayıcıda plan_projects.irregular jsonb; onaylanan giderler bütçenin settings.plans listesine
-- type='big' plan olarak yazılır (her gider bir plan, plannerIrrId ile bağlı). Elle girilmiş planlara dokunulmaz.
alter table public.plan_projects add column if not exists irregular jsonb;

create or replace function public.plan_budget_irregular_list()
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p->>'id', 'name', p->>'name', 'plannerIrrId', p->>'plannerIrrId',
    'date', coalesce(p->'lineItems'->0->>'date', p->>'date'), 'budget', p->'budget', 'group', p->>'budgetGroup',
    'installments', p->'lineItems'->0->'installments')), '[]'::jsonb)
  from household_settings s, jsonb_array_elements(coalesce(s.settings->'plans', '[]'::jsonb)) p
  where is_household_admin(s.household_id) and p->>'type' = 'big';
$$;

-- p_items: [{plannerIrrId, name, budgetGroup, budget, date, lineItems:[...]}]. Planlayıcıdan gelen ve listede
-- olmayan eski planlar listeden çıkar; olanlar aynı bütçe id'siyle güncellenir; yeniler eklenir.
create or replace function public.plan_irregular_sync(p_items jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  hh uuid;
  plans jsonb;
  keep jsonb;
  mine jsonb;
  outp jsonb := '[]'::jsonb;
  it jsonb;
  old jsonb;
begin
  select household_id into hh from household_settings where is_household_admin(household_id) limit 1;
  if hh is null then raise exception 'Bütçede yönetici yetkisi yok'; end if;
  select coalesce(settings->'plans', '[]'::jsonb) into plans from household_settings where household_id = hh for update;
  select coalesce(jsonb_agg(p order by o), '[]'::jsonb) into keep from jsonb_array_elements(plans) with ordinality e(p, o) where p->>'plannerIrrId' is null;
  select coalesce(jsonb_agg(p), '[]'::jsonb) into mine from jsonb_array_elements(plans) p where p->>'plannerIrrId' is not null;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select p into old from jsonb_array_elements(mine) p where p->>'plannerIrrId' = it->>'plannerIrrId' limit 1;
    outp := outp || jsonb_build_array(
      coalesce(old, jsonb_build_object('id', gen_random_uuid()::text)) || it
      || jsonb_build_object('type', 'big', 'items', jsonb_build_array(it->>'name')));
    old := null;
  end loop;
  update household_settings set settings = jsonb_set(settings, '{plans}', keep || outp), updated_at = now() where household_id = hh;
  return jsonb_array_length(outp);
end $$;

grant execute on function public.plan_budget_irregular_list() to authenticated;
grant execute on function public.plan_irregular_sync(jsonb) to authenticated;
