-- Birikim: fiziki altın (simge FIZ + Truncgil kodu, ör. FIZGRA) ve alış fiyatı bilinmeyen varlık. Yalnızca ekleme.
-- cost_known = false ise avg_cost anlamsızdır; kâr/zarar hesaplanmaz.
alter table public.savings_assets add column if not exists cost_known boolean not null default true;

create or replace function public.savings_fetch(p_household uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  a record; tr text; y jsonb; p numeric; t timestamptz; ok int := 0; bad text[] := '{}';
  today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '8000');
  for a in select id, kind, symbol, name, is_fund from savings_assets
    where closed_on is null and (p_household is null or household_id = p_household)
      and (price is null or checked_at is null or checked_at < now() - interval '5 minutes') loop
    p := null; t := now();
    begin
      if a.is_fund then
        -- TEFAS son bir ayın günlük fiyatlarını döner; en yenisi alınır.
        select (r->>'fiyat')::numeric, (r->>'tarih')::timestamp at time zone 'Europe/Istanbul' into p, t
          from http(('POST', 'https://www.tefas.gov.tr/api/funds/fonFiyatBilgiGetir',
            array[http_header('User-Agent', 'Mozilla/5.0'), http_header('Accept', 'application/json')], 'application/json',
            jsonb_build_object('fonKodu', a.symbol, 'dil', 'TR', 'periyod', 1)::text)::http_request) h,
          lateral jsonb_array_elements(case when h.status = 200 then h.content::jsonb->'resultList' end) r
          order by r->>'tarih' desc limit 1;
      elsif a.kind = 'borsa' then
        select content::jsonb->'chart'->'result'->0->'meta' into y
          from http(('GET', 'https://query1.finance.yahoo.com/v8/finance/chart/' || a.symbol || '.IS?range=1d&interval=1d',
            array[http_header('User-Agent', 'Mozilla/5.0')], null, null)::http_request) where status = 200;
        if y->>'currency' = 'TRY' then
          p := (y->>'regularMarketPrice')::numeric; t := to_timestamp((y->>'regularMarketTime')::bigint);
        end if;
      else
        if tr is null then
          select content into tr from http(('GET', 'https://finans.truncgil.com/v4/today.json',
            array[http_header('User-Agent', 'Mozilla/5.0')], null, null)::http_request) where status = 200;
        end if;
        -- Kaynak bazen JSON'un sonunu kesik gönderiyor; yalnızca gereken kayıt okunur.
        p := (substring(tr from '"' || regexp_replace(a.symbol, '^FIZ', '') || '":(\{[^}]*\})')::jsonb->>'Buying')::numeric; -- bugün bozdursan eline geçecek: alış fiyatı
        t := substring(tr from '"Update_Date":"([^"]+)"')::timestamp at time zone 'Europe/Istanbul';
      end if;
    exception when others then p := null;
    end;
    if p > 0 then
      update savings_assets set price = p, price_at = t, checked_at = now() where id = a.id; ok := ok + 1;
    else
      bad := bad || a.name;
    end if;
  end loop;
  insert into savings_daily (asset_id, day, household_id, qty, avg_cost, price)
    select id, today, household_id, qty, case when cost_known then avg_cost else price end, price from savings_assets
    where closed_on is null and price is not null and (p_household is null or household_id = p_household)
    on conflict (asset_id, day) do update set qty = excluded.qty, avg_cost = excluded.avg_cost, price = excluded.price;
  return jsonb_build_object('updated', ok, 'failed', to_jsonb(bad));
end $$;
