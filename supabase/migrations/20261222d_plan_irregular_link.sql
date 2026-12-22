-- Düzensiz giderler (22 Ara 2026, Tankut): bütçede elle girilmiş düzensiz giderler planlayıcı listesine aktif olarak gelir.
-- plan_irregular_sync artık budgetId taşıyan kalemi o bütçe planına bağlar (aynı id, plannerIrrId eklenir). Yalnız güncelleme.
create or replace function public.plan_irregular_sync(p_items jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  hh uuid;
  plans jsonb;
  keep jsonb;
  linked text[];
  outp jsonb := '[]'::jsonb;
  it jsonb;
  old jsonb;
begin
  select household_id into hh from household_settings where is_household_admin(household_id) limit 1;
  if hh is null then raise exception 'Bütçede yönetici yetkisi yok'; end if;
  select coalesce(settings->'plans', '[]'::jsonb) into plans from household_settings where household_id = hh for update;
  select coalesce(array_agg(x->>'budgetId'), '{}') into linked from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x where x->>'budgetId' is not null;
  select coalesce(jsonb_agg(p order by o), '[]'::jsonb) into keep from jsonb_array_elements(plans) with ordinality e(p, o)
    where p->>'plannerIrrId' is null and not ((p->>'id') = any(linked));
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    old := null;
    select p into old from jsonb_array_elements(plans) p
      where (p->>'plannerIrrId' = it->>'plannerIrrId') or (it->>'budgetId' is not null and p->>'id' = it->>'budgetId') limit 1;
    outp := outp || jsonb_build_array(
      coalesce(old, jsonb_build_object('id', gen_random_uuid()::text)) || (it - 'budgetId')
      || jsonb_build_object('type', 'big', 'items', jsonb_build_array(it->>'name')));
  end loop;
  update household_settings set settings = jsonb_set(settings, '{plans}', keep || outp), updated_at = now() where household_id = hh;
  return jsonb_array_length(outp);
end $$;

create or replace function public.plan_budget_irregular_list()
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p->>'id', 'name', p->>'name', 'plannerIrrId', p->>'plannerIrrId',
    'date', coalesce(p->'lineItems'->0->>'date', p->>'date'), 'budget', p->'budget', 'group', p->>'budgetGroup',
    'installments', p->'lineItems'->0->'installments', 'itemId', p->'lineItems'->0->>'id', 'note', p->'lineItems'->0->>'note',
    'planned', p->'lineItems'->0->'planned', 'currency', p->'lineItems'->0->>'currency')), '[]'::jsonb)
  from household_settings s, jsonb_array_elements(coalesce(s.settings->'plans', '[]'::jsonb)) p
  where is_household_admin(s.household_id) and p->>'type' = 'big';
$$;
