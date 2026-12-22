import { useEffect, useMemo, useState } from 'react';
import { MONTHS } from '../dates';
import { supabase } from '../supabase';
import { budgetMonth, tl, uid } from '../travel';
import { IRR_GROUPS, IRR_STATE_LABEL, canSend, irrBudgetPlan, irrSig, irrState, type IrrGroup, type IrrItem, type Irregular } from '../irregular';

// Düzensiz giderler (22 Ara 2026, Tankut): seyahat planı düzeninde. Her giderin harcama tarihi seçilir,
// bütçe ayını sistem bulur (26'sı kuralı). Claude önerir, Tankut onaylar, onaylananlar bütçeye gider.

const ym = (s: string) => { const [y, m] = s.split('-').map(Number); return y && m ? `${MONTHS[m - 1]} ${y}` : '—'; };
const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;
interface BudgetIrr { id: string; name: string; plannerIrrId: string | null; date: string | null; budget: number; group: string | null; installments: number | null; itemId: string | null; note: string | null }

export function IrregularPlan({ data, onSave }: { data: Irregular; onSave: (d: Irregular) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [inBudget, setInBudget] = useState<BudgetIrr[] | null>(null);
  // Bütçede elle girilmiş düzensiz giderler listeye AKTİF ve "Bütçede" olarak gelir (22 Ara, Tankut).
  // Her çizimde türetilir; ilk kayıtta kalıcı olur (proje listesinin yeniden yüklenmesiyle yarışmaz).
  const items = useMemo(() => {
    const have = new Set(data.items.map((i) => i.budgetId).filter(Boolean));
    const add: IrrItem[] = (inBudget || []).filter((b) => !b.plannerIrrId && !have.has(b.id)).map((b) => {
      const g = (['basic', 'personal', 'travel'].includes(b.group || '') ? b.group : 'personal') as IrrGroup;
      const it: IrrItem = { id: 'b' + b.id.replace(/-/g, '').slice(0, 10), budgetId: b.id, budgetItemId: b.itemId || undefined, name: b.name, amt: Math.round(Number(b.budget) || 0), date: b.date || '', inst: Number(b.installments) || 1, group: g, note: b.note || '', why: 'bütçede elle girilmiş', ok: true };
      return { ...it, sent: irrSig(it) };
    });
    return add.length ? [...data.items, ...add] : data.items;
  }, [data.items, inBudget]);
  const save = (patch: Partial<Irregular>) => onSave({ ...data, items, ...patch });
  const put = (id: string, p: Partial<IrrItem>) => save({ items: items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  const loadBudget = () => supabase.rpc('plan_budget_irregular_list').then(({ data: d, error }) => setInBudget(error ? [] : ((d || []) as BudgetIrr[])));
  useEffect(() => { loadBudget(); }, []);

  const okItems = items.filter((i) => i.ok);
  const total = okItems.reduce((s, i) => s + (i.amt || 0), 0);
  const states = items.map(irrState);
  const dirty = states.some((s) => s === 'pending' || s === 'changed' || s === 'leaving');
  const inB = states.filter((s) => s === 'budget').length;
  const noDate = items.filter((i) => i.ok && !i.date).length;
  const limit = data.limit || 0;
  const left = limit - total;
  const all = items.reduce((s, i) => s + (i.amt || 0), 0);

  const groups = useMemo(() => {
    const m = new Map<string, IrrItem[]>();
    for (const i of [...items].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name, 'tr'))) {
      const k = i.date ? budgetMonth(i.date) : '';
      m.set(k, [...(m.get(k) || []), i]);
    }
    return [...m.entries()];
  }, [items]);

  const send = async () => {
    setBusy('send'); setErr(null);
    const ok = items.filter(canSend);
    const { error } = await supabase.rpc('plan_irregular_sync', { p_items: ok.map(irrBudgetPlan) });
    setBusy(null);
    if (error) return setErr('Bütçeye yazılamadı: ' + error.message);
    const ids = new Set(ok.map((i) => i.id));
    save({ sentAt: new Date().toISOString(), items: items.map((i) => ({ ...i, sent: ids.has(i.id) ? irrSig(i) : null })) });
    loadBudget();
  };
  const undoAll = async () => {
    setBusy('undo'); setErr(null);
    const { error } = await supabase.rpc('plan_irregular_sync', { p_items: [] });
    setBusy(null);
    if (error) return setErr('Geri alınamadı: ' + error.message);
    save({ sentAt: null, items: items.map((i) => ({ ...i, sent: null })) });
    loadBudget();
  };
  const addNew = () => save({ items: [...items, { id: uid(), name: '', amt: 0, date: '', inst: 1, group: 'basic', ok: true }] });
  const remove = (i: IrrItem) => save({ items: items.filter((x) => x.id !== i.id) });

  return (
    <section className="tv dg">
      <div className="tv-top">
        <div className="tv-kpi"><small>Aktif toplam ({okItems.length} / {items.length} gider)</small><b>{tl(total)}</b>
          <div className="tv-bar"><i className={limit && total > limit ? 'is-over' : ''} style={{ width: (limit ? Math.min(100, (total / limit) * 100) : 0) + '%' }} /></div>
          <small>hepsi seçilirse {tl(all)}</small></div>
        <label className="tv-kpi"><small>Yıllık düzensiz gider bütçem</small>
          <input className="tv-in tv-in-b" inputMode="numeric" key={'l' + limit} defaultValue={limit ? limit.toLocaleString('tr-TR') : ''} placeholder="ör. 200.000"
            onBlur={(e) => { const v = digits(e.target.value); if (v !== limit) save({ limit: v }); }} />
          <small>{limit ? 'ayda ' + tl(limit / 12) : 'ne ayırabiliyorsan yaz'}</small></label>
        <div className="tv-kpi"><small>{left < 0 ? 'Bütçeyi aşan' : 'Kalan'}</small><b className={left < 0 ? 'tv-red' : 'tv-ok'}>{limit ? tl(Math.abs(left)) : '—'}</b>
          <small>Bütçede {inB} gider{data.sentAt ? ' · son gönderim ' + new Date(data.sentAt).toLocaleDateString('tr-TR') : ''}</small></div>
      </div>
      <p className="muted small">Bunlar kesin harcama değil, bütçe payı. Hepsi seçenek: toplama bakarak istediklerini “Aktif” yap ve tahmini tarihini seç; hangi bütçe ayına düşeceğini sistem bulur. Yalnız aktif ve tarihi olanlar bütçeye gider.</p>
      <div className="dg-acts">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={addNew}>+ Gider ekle</button>
      </div>

      {groups.map(([k, list]) => (
        <div key={k || 'none'} className="dg-grp">
          <h3 className="dg-h"><span>{k ? ym(k) + ' bütçesi' : 'Tarihi belli değil'}</span><small>{tl(list.filter((i) => i.ok).reduce((s, i) => s + i.amt, 0))}</small></h3>
          {list.map((i) => {
            const st = irrState(i);
            return (
              <div key={i.id} className={'dg-row' + (i.ok ? '' : ' is-sugg')}>
                <label className="dg-ok" title="Aktif"><small>Aktif</small><input type="checkbox" checked={i.ok} onChange={(e) => put(i.id, { ok: e.target.checked })} aria-label={(i.name || 'Gider') + ' aktif'} /></label>
                <div className="dg-main">
                  <input className="field dg-name" defaultValue={i.name} placeholder="Gider adı" onBlur={(e) => e.target.value.trim() !== i.name && put(i.id, { name: e.target.value.trim() })} />
                  <small className={'dg-st dg-st-' + st}>{IRR_STATE_LABEL[st]}{i.why ? ' · ' + i.why : ''}{i.ok && !i.date ? ' · tarih seç' : ''}</small>
                </div>
                <label className="dg-f"><small>Ayrılacak (TL)</small><input className="field" inputMode="numeric" defaultValue={i.amt ? i.amt.toLocaleString('tr-TR') : ''} onBlur={(e) => digits(e.target.value) !== i.amt && put(i.id, { amt: digits(e.target.value) })} /></label>
                <label className="dg-f"><small>Tahmini tarih</small><input type="date" className="field" value={i.date} onChange={(e) => put(i.id, { date: e.target.value })} /></label>
                <label className="dg-f dg-n"><small>Taksit</small><input type="number" className="field" min={1} max={12} value={i.inst} onChange={(e) => put(i.id, { inst: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} /></label>
                <label className="dg-f"><small>Grup</small><select className="field" value={i.group} onChange={(e) => put(i.id, { group: e.target.value as IrrGroup })}>{IRR_GROUPS.map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></label>
                {!i.sent && <button type="button" className="dg-x" aria-label="Kaldır" title="Kaldır" onClick={() => remove(i)}>×</button>}
              </div>
            );
          })}
        </div>
      ))}
      {!items.length && <p className="muted">Henüz gider yok. “+ Gider ekle” ile başla.</p>}

      {err && <p className="tv-red">{err}</p>}
      <div className="tv-pay">
        <div className="tv-pay-h"><b>Bütçeye gönder</b>{noDate > 0 && <small className="tv-red">{noDate} aktif giderin tarihi yok</small>}</div>
        <p className="muted small">{dirty ? 'Gönderilmemiş değişiklik var. Aktif giderler bütçede “Düzensiz giderler” altında ayrı ayrı görünür; aktifliğini kaldırdıkların bütçeden çıkar.' : 'Bütçe güncel.'}</p>
        <button type="button" className="btn btn-primary" disabled={!!busy || !dirty} onClick={send}>{busy === 'send' ? 'Gönderiliyor…' : 'Aktifleri bütçeye gönder'}</button>
        {items.some((i) => i.sent) && <button type="button" className="btn btn-ghost bbtn-sm" disabled={!!busy} onClick={undoAll}>Hepsini bütçeden geri al</button>}
      </div>

    </section>
  );
}
