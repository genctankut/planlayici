import { useState } from 'react';
import { Icon } from './Icon';
import { claude } from '../claude';

// Link listeleri: linki yapıştır; ad, tür ve üçüncü sütun (konum / fiyat / site) dolar (Claude). Yanına not, tik.
// Aynı bileşen: Yerler (Maps), Kıyafet, Teknoloji, genel Link listesi.
export interface Place { id: string; url: string; name: string; kind: string; loc: string; note: string; done?: boolean; busy?: boolean; x?: Record<string, string> }
export type ListMode = 'place' | 'clothes' | 'tech' | 'link';

export const LISTS: Record<ListMode, { title: string; desc: string; ph: string; col3: string; done: string; todo: string; kinds: string[] }> = {
  place: { title: 'Yerler (Maps)', desc: 'Maps linki: ad, tür, konum, gidildi', ph: 'Google Maps linkini yapıştır (yanına not yazabilirsin)', col3: 'Konum', done: 'Gidildi', todo: 'Gidilmedi',
    kinds: ['Kahvaltı', 'Kahve', 'Restoran', 'Restoran · Pizza', 'Restoran · Burger', 'Restoran · Kebap', 'Restoran · Sushi', 'Restoran · Ev yemeği', 'Meyhane', 'Balık', 'Tatlı', 'Bar', 'Fırın', 'Müze', 'Park', 'Plaj', 'Alışveriş', 'Otel', 'Manzara', 'Diğer'] },
  clothes: { title: 'Kıyafet listesi', desc: 'Ürün linki: ad, tür, fiyat, alındı', ph: 'Ürün linkini yapıştır (yanına beden, renk notu yazabilirsin)', col3: 'Fiyat', done: 'Alındı', todo: 'Alınmadı',
    kinds: ['Mont', 'Ceket', 'Gömlek', 'Tişört', 'Kazak', 'Sweatshirt', 'Pantolon', 'Şort', 'Takım elbise', 'Ayakkabı', 'Spor ayakkabı', 'Çanta', 'Saat', 'Gözlük', 'Aksesuar', 'Spor giyim'] },
  tech: { title: 'Teknoloji listesi', desc: 'Ürün linki: ad, tür, fiyat, alındı', ph: 'Ürün linkini yapıştır (yanına not yazabilirsin)', col3: 'Fiyat', done: 'Alındı', todo: 'Alınmadı',
    kinds: ['Telefon', 'Bilgisayar', 'Tablet', 'Kulaklık', 'Akıllı saat', 'Kamera', 'Monitör', 'Klavye / mouse', 'Ev aleti', 'Akıllı ev', 'Oyun', 'Aksesuar', 'Yazılım'] },
  link: { title: 'Link listesi', desc: 'Linki at, başlığı gelsin; yanında not', ph: 'Linki yapıştır (yanına not yazabilirsin)', col3: 'Site', done: 'Bakıldı', todo: 'Bakılmadı',
    kinds: ['Makale', 'Video', 'Ürün', 'Tarif', 'Mekan', 'Fikir', 'Araç', 'Kurs', 'Diğer'] }
};
const uid = () => Math.random().toString(36).slice(2, 10);
const urlIn = (s: string) => s.match(/https?:\/\/\S+/)?.[0] ?? '';
// Uzun Maps linkinde ad zaten yazar; Claude cevap verene kadar onu gösterir.
const quickName = (u: string) => {
  try { const m = new URL(u).pathname.match(/\/maps\/place\/([^/]+)/)?.[1]; return m ? decodeURIComponent(m.replace(/\+/g, ' ')) : ''; } catch { return ''; }
};

export function Places({ items, onChange, mode = 'place', cols = [], onCols }: { items: Place[]; onChange: (fn: (items: Place[]) => Place[]) => void; mode?: ListMode; cols?: string[]; onCols?: (c: string[]) => void }) {
  const L = LISTS[mode];
  const dl = 'pl-kinds-' + mode;
  const [v, setV] = useState('');
  const [show, setShow] = useState<'all' | 'todo' | 'done'>('all');
  const [err, setErr] = useState('');

  const set = (id: string, patch: Partial<Place>) => onChange((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const addOne = async (raw: string) => {
    const url = urlIn(raw);
    setErr('');
    if (!url) { setErr(mode === 'place' ? 'Google Maps linkini yapıştır.' : 'Linki yapıştır.'); return; }
    const note = raw.replace(url, '').trim();
    const id = uid();
    onChange((xs) => [...xs, { id, url, name: quickName(url), kind: '', loc: '', note, busy: true }]);
    setV('');
    try {
      const r = await claude<{ name: string; kind: string; location: string; extra?: string }>('place', { url, mode }, 'plan-place');
      onChange((xs) => xs.map((x) => (x.id === id ? { ...x, name: x.name && !r.name ? x.name : r.name || x.name, kind: x.kind || r.kind, loc: x.loc || r.extra || r.location, busy: false } : x)));
    } catch {
      set(id, { busy: false });
    }
  };

  const list = items.filter((x) => (show === 'all' ? true : show === 'done' ? x.done : !x.done));
  const done = items.filter((x) => x.done).length;

  if (mode === 'link') {
    // Standart link listesi: Başlık + Not, istenirse ek sütunlar. Tik, tür, site yok.
    const grid = { gridTemplateColumns: `minmax(0, 1.6fr) minmax(0, 1.4fr)${cols.map(() => ' minmax(0, 1fr)').join('')} 32px` };
    const addCol = () => { const n = window.prompt('Yeni sütunun adı', ''); if (n?.trim()) onCols?.([...cols, n.trim()]); };
    const editCol = (i: number) => {
      const n = window.prompt('Sütun adı (silmek için boş bırak)', cols[i]);
      if (n === null) return;
      if (!n.trim()) { if (window.confirm(`"${cols[i]}" sütunu silinsin mi?`)) onCols?.(cols.filter((_, j) => j !== i)); return; }
      onCols?.(cols.map((c, j) => (j === i ? n.trim() : c)));
      if (n.trim() !== cols[i]) onChange((xs) => xs.map((x) => (x.x?.[cols[i]] ? { ...x, x: { ...x.x, [n.trim()]: x.x[cols[i]] } } : x)));
    };
    return (
      <div className="pl pl-simple">
        <form className="pl-add" onSubmit={(e) => { e.preventDefault(); addOne(v); }}>
          <Icon name="link" size={15} />
          <input value={v} onChange={(e) => setV(e.target.value)} inputMode="url" placeholder={L.ph} aria-label="Link"
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (urlIn(t) && !v) { e.preventDefault(); addOne(t); } }} />
          <button className="btn btn-primary bbtn-sm" disabled={!v.trim()}>Ekle</button>
        </form>
        {err && <small className="error">{err}</small>}
        {items.length > 0 && (
          <div className="pl-t" role="table" aria-label={L.title}>
            <div className="pl-h" role="row" style={grid}>
              <span role="columnheader">Başlık</span>
              <span role="columnheader">Not</span>
              {cols.map((c, i) => <button key={c + i} type="button" role="columnheader" className="pl-colh" title="Adını değiştir ya da sil" onClick={() => editCol(i)}>{c}</button>)}
              <span />
            </div>
            {items.map((x) => (
              <div key={x.id} className="pl-r" role="row" style={grid}>
                <span className="pl-name">
                  <input value={x.name} placeholder={x.busy ? 'Başlık alınıyor…' : 'Başlık'} aria-label="Başlık" onChange={(e) => set(x.id, { name: e.target.value })} />
                  <a href={x.url} target="_blank" rel="noreferrer" className="icon-btn" aria-label="Linki aç" title="Linki aç"><Icon name="link" size={14} /></a>
                </span>
                <input className="pl-note" value={x.note} placeholder="Not" aria-label="Not" onChange={(e) => set(x.id, { note: e.target.value })} />
                {cols.map((c) => <input key={c} className="pl-x" value={x.x?.[c] ?? ''} placeholder={c} aria-label={c} onChange={(e) => set(x.id, { x: { ...x.x, [c]: e.target.value } })} />)}
                <button type="button" className="icon-btn pl-del" aria-label="Satırı sil" onClick={() => { if (window.confirm(`"${x.name || 'Bu link'}" listeden silinsin mi?`)) onChange((xs) => xs.filter((y) => y.id !== x.id)); }}><Icon name="close" size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {onCols && <button type="button" className="text-btn pl-addcol" onClick={addCol}>+ Sütun ekle</button>}
      </div>
    );
  }

  return (
    <div className="pl">
      <form className="pl-add" onSubmit={(e) => { e.preventDefault(); addOne(v); }}>
        <Icon name="link" size={15} />
        <input value={v} onChange={(e) => setV(e.target.value)} inputMode="url" placeholder={L.ph} aria-label="Link"
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (urlIn(t) && !v) { e.preventDefault(); addOne(t); } }} />
        <button className="btn btn-primary bbtn-sm" disabled={!v.trim()}>Ekle</button>
      </form>
      {err && <small className="error">{err}</small>}

      {items.length > 0 && (
        <div className="pl-filter">
          {([['all', `Hepsi ${items.length}`], ['todo', `${L.todo} ${items.length - done}`], ['done', `${L.done} ${done}`]] as const).map(([k, l]) => (
            <button key={k} type="button" className={'pill pill-sm' + (show === k ? ' is-on' : '')} onClick={() => setShow(k)}>{l}</button>
          ))}
        </div>
      )}

      {list.length > 0 && (
        <div className="pl-t" role="table" aria-label={L.title}>
          <div className="pl-h" role="row">
            <span />
            <span role="columnheader">Ad</span>
            <span role="columnheader">Tür</span>
            <span role="columnheader">{L.col3}</span>
            <span role="columnheader">Not</span>
            <span />
          </div>
          {list.map((x) => (
            <div key={x.id} className={'pl-r' + (x.done ? ' is-done' : '')} role="row">
              <button type="button" className="checkbox" aria-pressed={!!x.done} aria-label={x.done ? L.todo + ' yap' : L.done} onClick={() => set(x.id, { done: !x.done })}>{x.done && <Icon name="check" size={13} />}</button>
              <span className="pl-name">
                <input value={x.name} placeholder={x.busy ? 'Bakılıyor…' : 'Ad'} aria-label="Ad" onChange={(e) => set(x.id, { name: e.target.value })} />
                <a href={x.url} target="_blank" rel="noreferrer" className="icon-btn" aria-label="Linki aç" title={mode === 'place' ? 'Haritada aç' : 'Linki aç'}><Icon name="link" size={14} /></a>
              </span>
              <input className="pl-kind" list={dl} value={x.kind} placeholder={x.busy ? '…' : 'Tür'} aria-label="Tür" onChange={(e) => set(x.id, { kind: e.target.value })} />
              <input className="pl-loc" value={x.loc} placeholder={x.busy ? '…' : L.col3} aria-label={L.col3} onChange={(e) => set(x.id, { loc: e.target.value })} />
              <input className="pl-note" value={x.note} placeholder="Not" aria-label="Not" onChange={(e) => set(x.id, { note: e.target.value })} />
              <button type="button" className="icon-btn pl-del" aria-label="Satırı sil" onClick={() => { if (window.confirm(`"${x.name || 'Bu satır'}" listeden silinsin mi?`)) onChange((xs) => xs.filter((y) => y.id !== x.id)); }}><Icon name="close" size={14} /></button>
            </div>
          ))}
        </div>
      )}
      <datalist id={dl}>{L.kinds.map((k) => <option key={k} value={k} />)}</datalist>
    </div>
  );
}
