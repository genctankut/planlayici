import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { Item } from './Pages';
import { lockItems, unlockItems } from '../notes';

// Notun içindeki Bilgi kartı bloğu (11 Ara): "Alan: değer" satırları, her satırda Kopyala.
// İstenirse şifreyle kilitlenir: satırlar AES-GCM ile şifrelenip blokta 'enc' olarak saklanır,
// açıkken bile kayda yalnız şifreli hali gider. Şifre hiçbir yerde tutulmaz.
const open = new Map<string, { rows: Item[]; pass: string }>(); // bu oturumda açılan kilitli kartlar
export const EMPTY_CARD: Item[] = [{ t: 'Ad soyad', v: '' }, { t: 'Numara', v: '' }, { t: 'Geçerlilik', v: '' }];

export function CardBlock({ id, rows, enc, onChange }: {
  id: string; rows: Item[]; enc?: string | null;
  onChange: (patch: { rows: Item[]; enc: string | null }) => void;
}) {
  const mem = enc ? open.get(id) : undefined;
  const [shown, setShown] = useState<Item[] | null>(enc ? mem?.rows ?? null : null); // kilitliyken açık satırlar
  const [pass, setPass] = useState<string | null>(enc ? mem?.pass ?? null : null);
  const [try1, setTry1] = useState('');
  const [err, setErr] = useState('');
  const [setting, setSetting] = useState(false);
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [copied, setCopied] = useState<number | null>(null);
  const first = useRef(true);

  const locked = !!enc;
  const list: Item[] = locked ? shown || [] : rows.length ? rows : [{ t: '', v: '' }];

  // Kilitli kart açıkken: değişiklik 0,4 sn sonra şifrelenip kaydedilir.
  useEffect(() => {
    if (!locked || !pass || !shown) return;
    if (first.current) { first.current = false; return; }
    open.set(id, { rows: shown, pass });
    const t = setTimeout(async () => onChange({ rows: [], enc: await lockItems(shown.filter((i) => i.t.trim() || (i.v || '').trim()), pass) }), 400);
    return () => clearTimeout(t);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (next: Item[]) => (locked ? setShown(next) : onChange({ rows: next, enc: null }));
  const put = (k: number, patch: Partial<Item>) => set(list.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  const copy = async (k: number) => {
    try { await navigator.clipboard.writeText(list[k].v || ''); setCopied(k); setTimeout(() => setCopied(null), 1200); } catch { /* izin yok */ }
  };
  const tryOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    const got = await unlockItems(enc || '', try1);
    if (!got) { setErr('Şifre yanlış'); return; }
    first.current = true;
    open.set(id, { rows: got, pass: try1 });
    setShown(got.length ? got : [{ t: '', v: '' }]);
    setPass(try1); setTry1(''); setErr('');
  };
  const doLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (p1.length < 4) { setErr('En az 4 karakter'); return; }
    if (p1 !== p2) { setErr('İki şifre aynı değil'); return; }
    const clean = list.filter((i) => i.t.trim() || (i.v || '').trim());
    first.current = true;
    open.set(id, { rows: list, pass: p1 });
    setShown(list); setPass(p1);
    setSetting(false); setP1(''); setP2(''); setErr('');
    onChange({ rows: [], enc: await lockItems(clean, p1) });
  };
  const unlockForGood = () => {
    if (!window.confirm('Kilit kaldırılsın mı? Bilgiler şifresiz saklanır.')) return;
    open.delete(id);
    const r = shown || [];
    setShown(null); setPass(null);
    onChange({ rows: r, enc: null });
  };
  const closeNow = () => { open.delete(id); setShown(null); setPass(null); };

  if (locked && !shown) {
    return (
      <form className="cb cb-shut" onSubmit={tryOpen}>
        <Icon name="lock" size={18} />
        <b>Kilitli bilgi kartı</b>
        <input className="field" type="password" value={try1} onChange={(e) => setTry1(e.target.value)} placeholder="Şifre" aria-label="Kart şifresi" />
        <button className="btn btn-primary bbtn-sm" disabled={!try1}>Aç</button>
        {err && <p className="error">{err}</p>}
      </form>
    );
  }
  return (
    <div className="cb">
      <div className="cb-h">
        <span className="cb-t"><Icon name="card" size={15} /> Bilgi kartı{locked && <> · <Icon name="lock" size={12} /> kilitli, şu an açık</>}</span>
        {locked
          ? <><button type="button" className="text-btn" onClick={closeNow}>Kapat</button><button type="button" className="text-btn" onClick={unlockForGood}>Kilidi kaldır</button></>
          : <button type="button" className="text-btn" onClick={() => { setSetting(!setting); setErr(''); }}><Icon name="lock" size={13} /> Kilitle</button>}
      </div>
      {setting && (
        <form className="nt-setlock" onSubmit={doLock}>
          <b>Kart için şifre belirle</b>
          <p className="muted small">Bilgiler bu şifreyle şifrelenir. Şifreyi unutursan kart açılamaz.</p>
          <input className="field" type="password" autoFocus value={p1} onChange={(e) => setP1(e.target.value)} placeholder="Şifre (en az 4)" aria-label="Şifre" />
          <input className="field" type="password" value={p2} onChange={(e) => setP2(e.target.value)} placeholder="Şifre tekrar" aria-label="Şifre tekrar" />
          {err && <p className="error">{err}</p>}
          <div className="row-gap"><button className="btn btn-primary bbtn-sm">Kilitle</button><button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setSetting(false)}>Vazgeç</button></div>
        </form>
      )}
      <div className="nt-kv">
        {list.map((it, k) => (
          <div key={k} className="nt-kv-r">
            <input className="nt-k" value={it.t} onChange={(e) => put(k, { t: e.target.value })} placeholder="Alan" aria-label={`Satır ${k + 1} alan`} />
            <input className="nt-v" value={it.v || ''} onChange={(e) => put(k, { v: e.target.value })} placeholder="Değer" aria-label={`Satır ${k + 1} değer`}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); set([...list.slice(0, k + 1), { t: '', v: '' }, ...list.slice(k + 1)]); } }} />
            <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => copy(k)} disabled={!it.v}>{copied === k ? 'Kopyalandı' : <><Icon name="copy" size={13} /> Kopyala</>}</button>
            <button type="button" className="icon-btn" aria-label={`Satır ${k + 1} sil`} onClick={() => set(list.length > 1 ? list.filter((_, j) => j !== k) : [{ t: '', v: '' }])}><Icon name="close" size={14} /></button>
          </div>
        ))}
      </div>
      <button type="button" className="text-btn pv-more" onClick={() => set([...list, { t: '', v: '' }])}><Icon name="plus" size={13} /> Satır</button>
    </div>
  );
}
