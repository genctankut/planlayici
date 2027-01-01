-- Charmie maaşı 1.000 $ (1 Oca 2027, Tankut): dolarla ödenen sabit giderin TL karşılığı her ayın 25'inde güncellenir.
-- budgetCategoryHistory kaydında usd alanı olan her kategori için geçerlidir. Yalnızca ekleme/güncelleme yapar.
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

create or replace function public.budget_usd_fixed_update()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  today date := (now() at time zone 'Europe/Istanbul')::date;
  eff text := to_char(date_trunc('month', today) + interval '1 month', 'YYYY-MM'); -- 25'inde ödenen, sonraki bütçe ayına düşer
  due text := to_char(today, 'YYYY-MM') || '-25';
  resp jsonb;
  rate numeric;
  hs record;
  c record;
  hist jsonb;
  changed int := 0;
begin
  for hs in select household_id, settings->'budgetCategoryHistory' h from household_settings
    where jsonb_path_exists(settings, '$.budgetCategoryHistory[*].usd') for update loop
    hist := hs.h;
    for c in
      select distinct on (x->>'key') x->>'key' as key, x as state,
        (select (y->>'usd')::numeric from jsonb_array_elements(hs.h) y where y->>'key' = x->>'key' and y ? 'usd' and (y->>'effective') <= eff order by y->>'effective' desc limit 1) as usd
      from jsonb_array_elements(hs.h) x
      where (x->>'effective') <= eff and exists (select 1 from jsonb_array_elements(hs.h) y where y->>'key' = x->>'key' and y ? 'usd')
      order by x->>'key', x->>'effective' desc
    loop
      -- bu ayın 25'i işlendiyse tekrar çalışma (26-27'si yalnızca yedek deneme)
      continue when coalesce(c.usd, 0) <= 0 or (c.state->>'active') = 'false'
        or (c.state->>'effective' = eff and coalesce(c.state->>'fxRun', '') >= due);
      if rate is null then
        select content::jsonb into resp from http_get('https://api.frankfurter.dev/v1/latest?base=USD&symbols=TRY') where status = 200;
        rate := (resp->'rates'->>'TRY')::numeric;
        if rate is null or rate <= 0 then raise exception 'Dolar kuru alınamadı'; end if;
      end if;
      select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into hist from jsonb_array_elements(hist) with ordinality e(x, o)
        where not (x->>'key' = c.key and x->>'effective' = eff);
      hist := hist || jsonb_build_array(c.state || jsonb_build_object('effective', eff, 'inflation', false, 'usd', c.usd,
        'amount', round(c.usd * rate), 'fxRate', rate, 'fxDate', resp->>'date', 'fxRun', today::text));
      changed := changed + 1;
    end loop;
    if hist is distinct from hs.h then
      update household_settings set settings = jsonb_set(settings, '{budgetCategoryHistory}', hist), updated_at = now() where household_id = hs.household_id;
    end if;
  end loop;
  return jsonb_build_object('changed', changed, 'rate', rate, 'effective', eff);
end $$;
revoke all on function public.budget_usd_fixed_update() from public, anon, authenticated;

select cron.schedule('butce-dolar-sabit-gider', '0 17 25-27 * *', 'select public.budget_usd_fixed_update()');
