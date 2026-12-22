import { useEffect, useMemo, useState } from 'react';
import { MONTHS, today } from '../dates';
import { claude, ClaudeError } from '../claude';
import { supabase } from '../supabase';
import {
  dkey, fixedLeave, leaveOf, dow, fillSuggestion, holidays, itemTotal, KIND_LABEL, longBreaks, nights, numTr, suggestions, tl, TRIP_COLORS,
  tripCost, tripDays, uid, workOf, yearDays, HARC, eur, fetchEurRate, flatItems, toTL, payRows, budgetPlanOf, budgetMonth, type Cur, type Travel, type Trip, type TripAi
} from '../travel';

// Yıllık seyahat planı (12 Ara, Tankut): Takvim · Tatiller · Bütçe. Taslak: artifact HLAJZX1rjAoh4kwcBPYjDK.

export type TravelView = 'takvim' | 'tatiller' | 'tbutce';
const DOW = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const DOWF = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const short = (k: string) => { const [, m, d] = k.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)}`; };
const nice = (k: string) => { const [, m, d] = k.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${DOWF[dow(k)]}`; };
const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;

export function TravelPlan({ travel, view, onSave }: { travel: Travel; view: TravelView; onSave: (t: Travel) => void }) {
  const Y = travel.year;
  const hol = useMemo(() => holidays(Y), [Y]);
  const all = useMemo(() => yearDays(Y), [Y]);
  const work = useMemo(() => workOf(hol), [hol]);
  const lday = useMemo(() => leaveOf(hol), [hol]);
  const fixed = useMemo(() => fixedLeave(Y), [Y]);
  const [edit, setEdit] = useState<{ t: Trip; isNew: boolean } | null>(null);
  const [day, setDay] = useState<string | null>(null);

  // Kur hem yerelde tutulur hem kaydedilir (proje listesi yeniden yüklenince kaybolmasın).
  const [eurLocal, setEurLocal] = useState<Travel['eur']>(travel.eur ?? null);
  const curEur = eurLocal && (!travel.eur || eurLocal.date >= travel.eur.date) ? eurLocal : travel.eur ?? null;
  const rate = curEur?.rate || 0;
  useEffect(() => {
    if (travel.eur?.manual || (travel.eur?.date && travel.eur.date >= today())) return;
    let live = true;
    fetchEurRate().then((r) => { if (live && r) { const e = { rate: r.rate, date: today() }; setEurLocal(e); onSave({ ...travel, eur: e }); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cost = (t: Trip) => tripCost(t, rate);
  const trips = [...travel.trips].sort((a, b) => a.start.localeCompare(b.start));
  const on = trips.filter((t) => t.on);
  const leave = (t: Trip) => tripDays(t).filter((k) => k.startsWith(String(Y))).reduce((s, k) => s + lday(k), 0);
  const total = on.reduce((s, t) => s + cost(t), 0);
  const usedLeave = fixed.total + on.reduce((s, t) => s + leave(t), 0);
  const left = travel.limit - total;
  const save = (patch: Partial<Travel>) => { if (patch.eur) setEurLocal(patch.eur); onSave({ ...travel, eur: curEur, ...patch }); };
  const putTrip = (t: Trip) => save({ trips: travel.trips.some((x) => x.id === t.id) ? travel.trips.map((x) => (x.id === t.id ? t : x)) : [...travel.trips, t] });
  const toggle = (t: Trip) => putTrip({ ...t, on: !t.on });
  const newTrip = (s: string, e: string) => {
    setDay(null);
    setEdit({ isNew: true, t: { id: uid(), title: '', start: s, end: e, abroad: true, people: 3, on: true, mode: 'genel', est: 0, items: [], color: TRIP_COLORS[travel.trips.length % TRIP_COLORS.length] } });
  };
  const byDay = useMemo(() => {
    const m: Record<string, Trip[]> = {};
    for (const t of travel.trips) for (const k of tripDays(t)) (m[k] = m[k] || []).push(t);
    return m;
  }, [travel.trips]);

  const kpis = (
    <div className="tv-top">
      <div className="tv-kpi"><small>Toplam bütçe ({on.length} tatil)</small><b>{tl(total)}</b>
        <div className="tv-bar"><i className={travel.limit && total > travel.limit ? 'is-over' : ''} style={{ width: (travel.limit ? Math.min(100, (total / travel.limit) * 100) : 0) + '%' }} /></div></div>
      <label className="tv-kpi"><small>Yıllık seyahat bütçem</small>
        <input className="tv-in tv-in-b" inputMode="numeric" defaultValue={travel.limit ? travel.limit.toLocaleString('tr-TR') : ''} placeholder="ör. 250.000" key={'l' + travel.limit}
          onBlur={(e) => { const v = digits(e.target.value); if (v !== travel.limit) save({ limit: v }); }} /></label>
      <div className="tv-kpi"><small>{left < 0 ? 'Bütçeyi aşan' : 'Kalan'}</small><b className={left < 0 ? 'tv-red' : 'tv-ok'}>{travel.limit ? tl(Math.abs(left)) : '—'}</b>
        <small className="tv-fix">1 € = <input className="tv-in tv-in-r" inputMode="decimal" key={'r' + rate} defaultValue={rate ? rate.toFixed(2).replace('.', ',') : ''} placeholder="kur" aria-label="Euro kuru"
          onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (v > 0 && Math.abs(v - rate) > 0.001) save({ eur: { rate: v, date: today(), manual: true } }); }} /> TL
          {curEur?.manual ? <button type="button" className="tv-mini" onClick={() => fetchEurRate().then((r) => r && save({ eur: { rate: r.rate, date: today() } }))}>güncel kur</button> : curEur?.date ? ` · ${short(curEur.date)} kuru` : ''}</small></div>
      <div className="tv-kpi"><small>Yıllık izin (şirketin düştüğü {numTr(fixed.total)} gün dahil)</small>
        <b>{numTr(usedLeave)} / <input className="tv-in tv-in-s" inputMode="numeric" defaultValue={travel.ent} key={'e' + travel.ent} aria-label="Yıllık izin hakkı"
          onBlur={(e) => { const v = digits(e.target.value); if (v !== travel.ent) save({ ent: v }); }} /> gün</b>
        <small className="tv-fix">Köprü {numTr(fixed.bridge)} · arife {numTr(fixed.half)} · kapanma {numTr(fixed.closed)} · tatillerin {numTr(usedLeave - fixed.total)}</small>
        <div className="tv-bar"><i className={usedLeave > travel.ent ? 'is-over' : ''} style={{ width: (travel.ent ? Math.min(100, (usedLeave / travel.ent) * 100) : 0) + '%' }} /></div></div>
    </div>
  );

  const calendar = () => {
    const t0 = today();
    return (<>
      <div className="tv-legend">
        <span><i className="tv-k-official" />Resmi tatil</span><span><i className="tv-k-bridge" />Bağlanan tatil</span>
        <span><i className="tv-k-half" />Arife, yarım gün</span><span><i className="tv-k-closed" />Şirket kapanması</span><span><i className="tv-k-leave" />Tatilin, izin günü</span><span><i className="tv-k-free" />Tatilin, hafta sonu</span><span><i className="tv-k-hol" />Tatilin, resmi tatile denk</span>
      </div>
      <div className="tv-months">
        {MONTHS.map((mn, mi) => {
          const m = mi + 1, first = dow(dkey(Y, m, 1)), n = new Date(Y, m, 0).getDate();
          const mdays = all.filter((k) => Number(k.slice(5, 7)) === m);
          const mt = trips.filter((t) => tripDays(t).some((k) => k.startsWith(`${Y}-${String(m).padStart(2, '0')}`)));
          return (
            <div key={m} className="tv-month">
              <h3>{mn}<small>{numTr(mdays.reduce((s, k) => s + work(k), 0))} iş günü</small></h3>
              <div className="tv-grid">
                {DOW.map((d) => <div key={d} className="tv-dow">{d}</div>)}
                {Array.from({ length: first }, (_, i) => <span key={'b' + i} />)}
                {Array.from({ length: n }, (_, i) => {
                  const k = dkey(Y, m, i + 1), h = hol[k], t = (byDay[k] || [])[0];
                  // Tatil günü (12 Ara, Tankut): tatil kutusu gibi dolu, tatilin renginde. İzinden düşen gün koyu;
                  // hafta sonu soluk; resmi tatil/köprü/kapanmaya denk gelen gün kırmızı çerçeveli.
                  const leaveDay = !!t && lday(k) > 0;
                  const cls = ['tv-day', t ? 'tv-tday' + (leaveDay ? ' is-leave' : ' is-free') + (h ? ' is-hol' : '') + (t.on ? '' : ' is-off') : h ? 'tv-' + h.kind : dow(k) >= 5 ? 'tv-we' : '', k === t0 ? 'is-today' : ''].join(' ');
                  return (
                    <button key={k} type="button" className={cls} onClick={() => setDay(k)} aria-label={nice(k) + (h ? ', ' + h.label : '') + (t ? ', ' + t.title + (leaveDay ? ', izin günü' : '') : '')}>
                      <span className="tv-n" style={t ? ({ '--tc': t.color } as React.CSSProperties) : undefined}>{i + 1}</span>
                    </button>
                  );
                })}
              </div>
              {mt.length > 0 && <div className="tv-mtrips">{mt.map((t) => (
                <button key={t.id} type="button" onClick={() => setEdit({ t, isNew: false })}><i style={{ background: t.color }} />{t.title} · {short(t.start)}–{short(t.end)}</button>
              ))}</div>}
            </div>
          );
        })}
      </div>
    </>);
  };

  const list = () => (
    <div className="tv-list">
      {!trips.length && <p className="muted">Henüz tatil yok. “+ Tatil ekle” ile ya da takvimde bir güne dokunarak başla.</p>}
      {trips.map((t) => (
        <div key={t.id} className={'tv-tc' + (t.on ? '' : ' is-off')}>
          <span className="tv-sw" style={{ background: t.color }} />
          <button type="button" className="tv-open" onClick={() => setEdit({ t, isNew: false })}>
            <b>{t.title}</b>
            <small>{short(t.start)} – {short(t.end)} · {nights(t)} gece · {t.people} kişi · {t.abroad ? 'yurt dışı' : 'yurt içi'}</small>
            <small>{numTr(leave(t))} gün yıllık izin</small>
          </button>
          <div className="tv-amt">{tl(cost(t))}<small>{t.mode === 'detay' && t.items.length ? t.items.length + ' kalem' : 'genel tahmin'}</small>
            <label className="tv-tog"><input type="checkbox" checked={t.on} onChange={() => toggle(t)} />Toplamda</label></div>
        </div>
      ))}
      <h4 className="tv-h4">Uzun tatil fırsatları (hafta sonu dahil)</h4>
      {longBreaks(Y).map((b) => {
        const taken = travel.trips.some((t) => t.start <= b.e && t.end >= b.s);
        return (
          <div key={b.s} className="tv-opp">
            <div><b>{short(b.s)} – {short(b.e)} · {b.len} gün</b><small>{[...new Set(b.hol)].join(', ')}</small></div>
            {taken ? <small>Planlandı</small> : <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => newTrip(b.s, b.e)}>Buraya tatil ekle</button>}
          </div>
        );
      })}
    </div>
  );

  const budget = () => {
    const max = Math.max(1, ...trips.map(cost));
    const cats: Record<string, number> = {};
    for (const t of on) {
      if (t.mode === 'detay' && t.items.length) for (const i of t.items) cats[i.name || 'Adsız'] = (cats[i.name || 'Adsız'] || 0) + itemTotal(t, i, rate);
      else cats['Genel tahmin (henüz açılmadı)'] = (cats['Genel tahmin (henüz açılmadı)'] || 0) + cost(t);
    }
    const cm = Math.max(1, ...Object.values(cats));
    return (<>
      <div className="jtbl-wrap">
        <table className="jtbl tv-bt">
          <thead><tr><th>Tatil</th><th className="tv-hide">Tarih</th><th>Pay</th><th className="n">Tutar</th></tr></thead>
          <tbody>
            {trips.map((t) => (
              <tr key={t.id} className={t.on ? '' : 'is-off'}>
                <td><label className="tv-tog tv-tog-row"><input type="checkbox" checked={t.on} onChange={() => toggle(t)} aria-label="Toplamda" />
                  <button type="button" className="tv-link" onClick={() => setEdit({ t, isNew: false })}>{t.title}</button></label></td>
                <td className="tv-hide">{short(t.start)} – {short(t.end)}</td>
                <td><div className="tv-hbar"><i style={{ width: (cost(t) / max) * 100 + '%', background: t.color }} /></div></td>
                <td className="n">{tl(cost(t))}{!t.on && <small className="tv-out">dışarıda</small>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td>Toplam</td><td className="tv-hide" /><td /><td className="n">{tl(total)}</td></tr>
            {travel.limit > 0 && <tr className="tv-muted"><td>Bütçem</td><td className="tv-hide" /><td /><td className="n">{tl(travel.limit)}</td></tr>}
          </tfoot>
        </table>
      </div>
      {Object.keys(cats).length > 0 && <>
        <h4 className="tv-h4">Kaleme göre (toplamdakiler)</h4>
        <div className="tv-cats">{Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([n, v]) => (
          <div key={n} className="tv-cat"><span>{n}</span><div className="tv-hbar"><i style={{ width: (v / cm) * 100 + '%' }} /></div><b>{tl(v)}</b></div>
        ))}</div>
      </>}
      <p className="muted small">Bütçeyi aşarsan bir tatilin “Toplamda” işaretini kaldır; tatil takvimde soluk kalır, silinmez.</p>
    </>);
  };

  return (
    <section className="tv">
      {kpis}
      <div className="tv-actions"><button type="button" className="btn btn-primary bbtn-sm" onClick={() => newTrip(`${Y}-06-01`, `${Y}-06-07`)}>+ Tatil ekle</button></div>
      {view === 'takvim' && calendar()}
      {view === 'tatiller' && list()}
      {view === 'tbutce' && budget()}

      {day && (
        <div className="jscrim" onClick={() => setDay(null)}>
          <div className="jmodal" role="dialog" aria-modal="true" aria-label={nice(day)} onClick={(e) => e.stopPropagation()}>
            <h3 className="wbox-h">{nice(day)}</h3>
            {hol[day] ? <p><span className={'tv-pill tv-' + hol[day].kind}>{KIND_LABEL[hol[day].kind]}</span> <span className="muted small">{hol[day].label}</span></p>
              : <p className="muted small">{dow(day) >= 5 ? 'Hafta sonu' : 'Çalışma günü'}</p>}
            {(byDay[day] || []).map((t) => <button key={t.id} type="button" className="btn btn-ghost tv-wide" onClick={() => { setDay(null); setEdit({ t, isNew: false }); }}>{t.title} · {tl(cost(t))}</button>)}
            <div className="jacts">
              <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setDay(null)}>Kapat</button>
              <button type="button" className="btn btn-primary bbtn-sm" onClick={() => newTrip(day, day)}>Bu günden tatil ekle</button>
            </div>
          </div>
        </div>
      )}
      {edit && <TripSheet trip={edit.t} isNew={edit.isNew} year={Y} rate={rate} leave={leave} onClose={() => setEdit(null)}
        onSave={(t) => { putTrip(t); setEdit(null); }}
        onDelete={(t) => { save({ trips: travel.trips.filter((x) => x.id !== t.id) }); setEdit(null); }} />}
    </section>
  );
}

function TripSheet({ trip, isNew, year, rate, leave, onClose, onSave, onDelete }: {
  trip: Trip; isNew: boolean; year: number; rate: number; leave: (t: Trip) => number; onClose: () => void; onSave: (t: Trip) => void; onDelete: (t: Trip) => void;
}) {
  const [t, setT] = useState<Trip>({ ...trip, items: flatItems(trip) });
  const set = (p: Partial<Trip>) => setT((x) => ({ ...x, ...p }));
  const sg = suggestions(t, year);
  const have = new Set(t.items.map((i) => i.name));
  const missing = sg.filter((s) => !have.has(s[0]));
  const sum = t.items.reduce((s, i) => s + itemTotal(t, i, rate), 0);
  const money = (n: number, c?: Cur) => (c === 'EUR' ? eur(n) : tl(n));
  const curBtn = (c: Cur | undefined, on: (c: Cur) => void) => (
    <button type="button" className="tv-cur" aria-label={c === 'EUR' ? 'Euro, TL yap' : 'TL, Euro yap'} onClick={() => on(c === 'EUR' ? 'TRY' : 'EUR')}>{c === 'EUR' ? '€' : 'TL'}</button>
  );
  const [busy, setBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const ask = async () => {
    if (!t.title.trim()) { setAiErr('Önce tatilin adını yaz (ör. Kurban Bayramı, Madrid).'); return; }
    setBusy(true); setAiErr(null);
    try {
      const r = await claude<Omit<TripAi, 'at'>>('trip', {
        mode: 'trip', harc: HARC[year] || 1590,
        trip: { title: t.title, abroad: t.abroad, start: t.start, end: t.end, nights: nights(t), people: t.people, items: t.items.map((i) => i.name) }
      }, 'plan-project');
      set({ ai: { ...r, at: new Date().toISOString() } });
    } catch (e) {
      setAiErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.');
    } finally { setBusy(false); }
  };
  const aiAmt = (x: TripAi['items'][number]) => (x.per ? x.amt * Math.max(1, t.people) : x.amt);
  const aiItem = (x: TripAi['items'][number]) => ({ id: uid(), name: x.name, note: x.per ? `${t.people} kişi × ${x.amt.toLocaleString('tr-TR')} TL${x.note ? ' · ' + x.note : ''}` : x.note, per: false, amt: aiAmt(x) });
  const aiLeft = (t.ai?.items || []).filter((x) => !have.has(x.name));
  const aiBox = (
    <div className="tv-claude">
      {!t.ai && <p><b>Claude</b> gideceğin yere, tarihe ve kişi sayısına göre kalemleri ve tutarları önersin.</p>}
      {t.ai && <>
        <p><b>Claude tahmini: {tl(t.ai.total)}</b>{t.ai.note ? ` · ${t.ai.note}` : ''}</p>
        {t.mode === 'genel' && <div className="tv-chips"><button type="button" className="tv-chip" onClick={() => set({ est: t.ai!.total, estCur: 'TRY' })}>Bu tutarı kullan</button>
          <button type="button" className="tv-chip" onClick={() => set({ mode: 'detay', items: [...t.items, ...aiLeft.map(aiItem)] })}><b>Kalem kalem aç</b></button></div>}
        {t.mode === 'detay' && <div className="tv-chips">
          {t.ai.items.map((x) => <button key={x.name} type="button" className="tv-chip" disabled={have.has(x.name)} title={x.note} onClick={() => set({ items: [...t.items, aiItem(x)] })}>+ {x.name} · {tl(aiAmt(x))}</button>)}
          {aiLeft.length > 1 && <button type="button" className="tv-chip" onClick={() => set({ items: [...t.items, ...aiLeft.map(aiItem)] })}><b>Hepsini ekle</b></button>}
        </div>}
      </>}
      {aiErr && <p className="tv-red">{aiErr}</p>}
      <button type="button" className="btn btn-ghost bbtn-sm tv-self" disabled={busy} onClick={ask}>{busy ? 'Claude düşünüyor…' : t.ai ? 'Yeniden öner' : 'Claude önersin'}</button>
    </div>
  );
  const setItem = (id: string, p: Partial<Trip['items'][number]>) => set({ items: t.items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  return (
    <div className="jscrim">
      <div className="jmodal tv-sheet" role="dialog" aria-modal="true" aria-label={isNew ? 'Yeni tatil' : t.title} onClick={(e) => e.stopPropagation()}>
        <div className="tv-shead"><h3 className="wbox-h">{isNew ? 'Yeni tatil' : t.title || 'Tatil'}</h3>
          <button type="button" className="icon-btn" aria-label="Kapat (kaydetmeden)" title="Kaydetmeden kapat" onClick={onClose}>✕</button></div>
        <p className="muted small">{short(t.start)} – {short(t.end)} · {nights(t)} gece · {numTr(leave(t))} gün izin</p>
        <div className="tv-f">
          <label><small>Ad</small><input className="field" value={t.title} onChange={(e) => set({ title: e.target.value })} placeholder="ör. Kurban Bayramı, Madrid" maxLength={60} autoFocus={isNew} /></label>
          <div className="tv-two">
            <label><small>Başlangıç</small><input type="date" className="field" value={t.start} onChange={(e) => e.target.value && set({ start: e.target.value, end: t.end < e.target.value ? e.target.value : t.end })} /></label>
            <label><small>Bitiş</small><input type="date" className="field" value={t.end} min={t.start} onChange={(e) => e.target.value && set({ end: e.target.value < t.start ? t.start : e.target.value })} /></label>
          </div>
          <div className="tv-two">
            <label><small>Nereye</small><select className="field" value={t.abroad ? '1' : '0'} onChange={(e) => set({ abroad: e.target.value === '1' })}><option value="1">Yurt dışı</option><option value="0">Yurt içi</option></select></label>
            <label><small>Kaç kişi</small><input type="number" className="field" min={1} max={12} value={t.people} onChange={(e) => set({ people: Math.max(1, Number(e.target.value) || 1) })} /></label>
          </div>
          <div className="tv-seg" role="tablist">
            <button type="button" className={t.mode === 'genel' ? 'is-on' : ''} onClick={() => set({ mode: 'genel', est: t.items.length ? sum : t.est })}>Genel bütçe</button>
            <button type="button" className={t.mode === 'detay' ? 'is-on' : ''} onClick={() => set({ mode: 'detay' })}>Kalem kalem</button>
          </div>
          {t.mode === 'genel' ? (<>
            <label><small>Bu tatil için tahmini toplam</small>
              <span className="tv-estrow"><input className="field" inputMode="numeric" value={t.est ? t.est.toLocaleString('tr-TR') : ''} placeholder="ör. 120.000" onChange={(e) => set({ est: digits(e.target.value) })} />{curBtn(t.estCur, (c) => set({ estCur: c }))}</span>
              {t.estCur === 'EUR' && <small>≈ {rate ? tl(toTL(t.est, 'EUR', rate)) : 'kur yok'}</small>}</label>
            {aiBox}
            <p className="muted small">Sonra “Kalem kalem”e geçip detaylandırırsın. Kalem girilince toplam kalemlerden hesaplanır.</p>
          </>) : (<>
            {aiBox}
            {!t.ai && <div className="tv-claude tv-basic">
              <p><b>Temel kalemler:</b> {t.abroad ? 'yurt dışı' : 'yurt içi'} {tripDays(t).length} gün, {t.people} kişi. Tutarlar kaba tahmin, değiştir.</p>
              <div className="tv-chips">
                {sg.map((s) => <button key={s[0]} type="button" className="tv-chip" disabled={have.has(s[0])} onClick={() => set({ items: [...t.items, fillSuggestion(t, s)] })}>+ {s[0]}</button>)}
                {missing.length > 0 && <button type="button" className="tv-chip" onClick={() => set({ items: [...t.items, ...missing.map((s) => fillSuggestion(t, s))] })}><b>Hepsini ekle</b></button>}
              </div>
            </div>}
            {t.items.map((i) => (
              <div key={i.id} className="tv-it">
                <input className="field" value={i.name} onChange={(e) => setItem(i.id, { name: e.target.value })} placeholder="Kalem" aria-label="Kalem" />
                <input className="field" inputMode="numeric" value={i.amt ? i.amt.toLocaleString('tr-TR') : ''} placeholder="0" onChange={(e) => setItem(i.id, { amt: digits(e.target.value) })} aria-label="Tutar" />
                {curBtn(i.cur, (c) => setItem(i.id, { cur: c }))}
                <button type="button" className="icon-btn" aria-label="Kalemi sil" onClick={() => set({ items: t.items.filter((x) => x.id !== i.id) })}>×</button>
                <small>{i.note}{i.cur === 'EUR' ? ` ≈ ${rate ? tl(itemTotal(t, i, rate)) : 'kur yok'}` : ''}</small>
              </div>
            ))}
            <button type="button" className="btn btn-ghost bbtn-sm tv-self" onClick={() => set({ items: [...t.items, { id: uid(), name: '', note: '', per: false, amt: 0 }] })}>+ Kendi kalemini ekle</button>
            <div className="tv-tot"><span>Toplam</span><span>{tl(sum)}</span></div>
          </>)}
          <label className="tv-tog"><input type="checkbox" checked={t.on} onChange={() => set({ on: !t.on })} /> Yıllık toplama dahil</label>
          {!isNew && <PayPlan t={t} set={set} onSent={(p) => onSave({ ...t, ...p })} />}
          <button type="button" className="btn btn-primary" onClick={() => onSave({ ...t, title: t.title.trim() || 'Tatil' })}>{isNew ? 'Tatili ekle' : 'Kaydet'}</button>
          <div className="jacts">
            <button type="button" className="btn btn-ghost bbtn-sm" onClick={onClose}>Vazgeç</button>
            {!isNew && <button type="button" className="btn btn-ghost bbtn-sm tv-del" onClick={() => onDelete(t)}>Tatili sil</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

type BudgetTravel = { id: string; name: string; plannerTripId: string | null; startDate: string | null };
const ym = (s: string) => { const [y, m] = s.split('-').map(Number); return y && m ? `${MONTHS[m - 1]} ${y}` : '—'; };
const dmy = (s: string) => { const [y, m, d] = s.split('-').map(Number); return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : '—'; };

// Ödeme planı + Bütçeye gönder (22 Ara 2026, Tankut): her kalemin bütçe ayı ve taksiti; Claude önerir, Tankut onaylar.
function PayPlan({ t, set, onSent }: { t: Trip; set: (p: Partial<Trip>) => void; onSent: (p: Partial<Trip>) => void }) {
  const rows = payRows(t);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [plans, setPlans] = useState<BudgetTravel[] | null>(null);
  const [target, setTarget] = useState<string>('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    supabase.rpc('plan_budget_travel_list').then(({ data, error }) => {
      if (error) return setPlans([]);
      const ps = (data || []) as BudgetTravel[];
      setPlans(ps);
      const mine = ps.find((p) => p.plannerTripId === t.id);
      const w = t.title.trim().split(/\s+/)[0]?.toLocaleLowerCase('tr');
      const same = !mine && w && w.length > 2 ? ps.find((p) => !p.plannerTripId && p.name.toLocaleLowerCase('tr').startsWith(w)) : undefined;
      setTarget((mine || same)?.id || '');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id]);
  const setRow = (id: string, p: { pay?: string; inst?: number; why?: string }) => {
    if (id === 'est') set({ ...(p.pay !== undefined ? { estPay: p.pay } : {}), ...(p.inst !== undefined ? { estInst: p.inst } : {}) });
    else set({ items: t.items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  };
  const ask = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await claude<{ items: { id: string; date?: string; month?: string; inst: number; why: string }[] }>('pay', {
        mode: 'pay', trip: { title: t.title, abroad: t.abroad, start: t.start, end: t.end, items: rows.map((x) => ({ id: x.id, name: x.name, amt: x.amt })) }
      }, 'plan-project');
      const by = new Map(r.items.map((x) => [x.id, x]));
      if (by.has('est')) { const x = by.get('est')!; set({ estPay: x.date || x.month, estInst: x.inst }); }
      set({ items: t.items.map((i) => { const x = by.get(i.id); return x ? { ...i, pay: x.date || x.month, inst: x.inst, why: x.why } : i; }) });
    } catch (e) {
      setErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.');
    } finally { setBusy(false); }
  };
  const send = async () => {
    setSending(true); setErr(null);
    const { data, error } = await supabase.rpc('plan_trip_to_budget', { p_trip_id: t.id, p_target: target || null, p_plan: budgetPlanOf(t) });
    setSending(false);
    if (error) return setErr('Bütçeye yazılamadı: ' + error.message);
    onSent({ budgetPlanId: String(data), sentAt: new Date().toISOString() });
  };
  const undo = async () => {
    setSending(true); setErr(null);
    const { error } = await supabase.rpc('plan_trip_from_budget', { p_trip_id: t.id });
    setSending(false);
    if (error) return setErr('Geri alınamadı: ' + error.message);
    onSent({ budgetPlanId: null, sentAt: null });
  };
  if (!rows.length) return null;
  const linked = plans?.find((p) => p.id === target);
  return (
    <div className="tv-pay">
      <div className="tv-pay-h"><b>Ödeme planı · Bütçe</b>{t.sentAt && <small>Bütçeye gönderildi: {new Date(t.sentAt).toLocaleDateString('tr-TR')}</small>}</div>
      <p className="muted small">Her kalemin harcama tarihini ve taksit sayısını seç. Hangi bütçe ayına düşeceğini sistem bulur (yanında yazar).</p>
      {rows.map((r) => (
        <div key={r.id} className="tv-payrow">
          <span className="tv-payn">{r.name}<small>{r.cur === 'EUR' ? eur(r.amt) : tl(r.amt)} · bütçede {ym(budgetMonth(r.pay))}{r.why ? ' · ' + r.why : ''}</small></span>
          <input type="date" className="field" value={r.pay} aria-label={r.name + ' harcama tarihi'} onChange={(e) => e.target.value && setRow(r.id, { pay: e.target.value, why: '' })} />
          <label className="tv-inst"><input type="number" className="field" min={1} max={12} value={r.inst} aria-label="Taksit" onChange={(e) => setRow(r.id, { inst: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} /><small>taksit</small></label>
        </div>
      ))}
      <button type="button" className="btn btn-ghost bbtn-sm tv-self" disabled={busy} onClick={ask}>{busy ? 'Claude düşünüyor…' : 'Claude harcama tarihlerini önersin'}</button>
      {plans && plans.length > 0 && (
        <label className="tv-target"><small>Bütçede</small>
          <select className="field" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Yeni seyahat planı: {t.title}</option>
            {plans.filter((p) => !p.plannerTripId || p.plannerTripId === t.id).map((p) => <option key={p.id} value={p.id}>Birleştir: {p.name}</option>)}
          </select>
        </label>
      )}
      <p className="muted small">İlk harcama: {dmy(rows.map((r) => r.pay).sort()[0] || '')} (bütçede {ym(budgetMonth(rows.map((r) => r.pay).sort()[0] || ''))}){linked ? ` · “${linked.name}” planına eklenir, oradaki eski kalemler kalır.` : ''}</p>
      {err && <p className="tv-red">{err}</p>}
      <button type="button" className="btn btn-primary" disabled={sending || !t.on} onClick={send} title={!t.on ? 'Yıllık toplama dahil değil' : undefined}>
        {sending ? 'Gönderiliyor…' : t.sentAt ? 'Onayla ve bütçeyi güncelle' : 'Onayla ve bütçeye gönder'}
      </button>
      {t.sentAt && <button type="button" className="btn btn-ghost bbtn-sm" disabled={sending} onClick={undo}>Onayı geri al (bütçeden çıkar)</button>}
    </div>
  );
}
