-- Birikim (1 Oca 2027, Tankut): borsa, altın, döviz varlıkları + güncel fiyat + grafik için günlük kayıt.
-- Yalnızca ekleme yapar. Yalnızca hane yöneticisi görür ve değiştirir.
create table if not exists public.savings_assets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id),
  kind text not null check (kind in ('borsa','altin','doviz')),
  name text not null check (length(name) between 1 and 60),
  symbol text not null check (symbol ~ '^[A-Z0-9]{2,20}$'),
  qty numeric not null check (qty > 0),
  avg_cost numeric not null check (avg_cost > 0),
  price numeric,
  price_at timestamptz,
  checked_at timestamptz,
  closed_on date, -- satılan varlık listeden çıkar, geçmişi kalır
  created_at timestamptz not null default now()
);
create unique index if not exists savings_assets_open on public.savings_assets (household_id, kind, symbol) where closed_on is null;

-- Her varlığın her günkü adedi, ortalaması ve fiyatı: "geçen ay şu kadar paramız vardı" ve grafik buradan.
create table if not exists public.savings_daily (
  asset_id uuid not null references public.savings_assets(id),
  day date not null,
  household_id uuid not null references public.households(id),
  qty numeric not null,
  avg_cost numeric not null,
  price numeric not null,
  primary key (asset_id, day)
);
create index if not exists savings_daily_household_day on public.savings_daily (household_id, day);

alter table public.savings_assets enable row level security;
alter table public.savings_daily enable row level security;
create policy savings_assets_select on public.savings_assets for select to authenticated using (is_household_admin(household_id));
create policy savings_assets_insert on public.savings_assets for insert to authenticated with check (is_household_admin(household_id));
create policy savings_assets_update on public.savings_assets for update to authenticated using (is_household_admin(household_id)) with check (is_household_admin(household_id));
create policy savings_daily_select on public.savings_daily for select to authenticated using (is_household_admin(household_id));

-- Fiyatları çeker. p_household null ise (zamanlanmış iş) bütün haneler. Bir kaynak çalışmazsa eski fiyat kalır.
create or replace function public.savings_fetch(p_household uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  a record; tr text; y jsonb; p numeric; t timestamptz; ok int := 0; bad text[] := '{}';
  today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '8000');
  for a in select id, kind, symbol, name from savings_assets
    where closed_on is null and (p_household is null or household_id = p_household)
      and (price is null or checked_at is null or checked_at < now() - interval '5 minutes') loop
    p := null; t := now();
    begin
      if a.kind = 'borsa' then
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
        p := (substring(tr from '"' || a.symbol || '":(\{[^}]*\})')::jsonb->>'Buying')::numeric; -- bugün bozdursan eline geçecek: alış fiyatı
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
    select id, today, household_id, qty, avg_cost, price from savings_assets
    where closed_on is null and price is not null and (p_household is null or household_id = p_household)
    on conflict (asset_id, day) do update set qty = excluded.qty, avg_cost = excluded.avg_cost, price = excluded.price;
  return jsonb_build_object('updated', ok, 'failed', to_jsonb(bad));
end $$;
revoke all on function public.savings_fetch(uuid) from public, anon, authenticated;

create or replace function public.savings_refresh(p_household uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_household_admin(p_household) then raise exception 'Yetki yok'; end if;
  return savings_fetch(p_household);
end $$;
revoke all on function public.savings_refresh(uuid) from public, anon;
grant execute on function public.savings_refresh(uuid) to authenticated;

-- 09:10-23:10 arası her saat; günün son fiyatı o günün kaydı olarak kalır.
select cron.schedule('birikim-fiyat', '10 6-20 * * *', 'select public.savings_fetch(null)');

-- Her ayın son kayıtlı günündeki toplam. Satılan varlık, satıldığı günden itibaren sayılmaz.
create or replace view public.savings_month_totals with (security_invoker = true) as
with d as (
  select s.household_id, s.day, sum(s.qty * s.price) as value, sum(s.qty * s.avg_cost) as cost
  from public.savings_daily s join public.savings_assets a on a.id = s.asset_id
  where a.closed_on is null or s.day < a.closed_on
  group by s.household_id, s.day
)
select distinct on (household_id, to_char(day, 'YYYY-MM')) household_id, to_char(day, 'YYYY-MM') as month, day, value, cost
from d order by household_id, to_char(day, 'YYYY-MM'), day desc;
revoke all on public.savings_month_totals from anon;
grant select on public.savings_month_totals to authenticated;
