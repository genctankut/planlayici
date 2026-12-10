import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { Item, Page } from './Pages';
import { isLocked, lockItems, unlockItems } from '../notes';

// Bilgi kartı: "Ad: değer" satırları, her satırda Kopyala. İstenirse şifreyle kilitlenir
// (satırlar şifrelenip saklanır; şifre hiçbir yerde tutulmaz).
const open = new Map<string, { items: Item[]; pass: string }>(); // bu oturumda açılan kilitli kartlar

export function CardView({ page, where, onSave, onDelete, onClose }: {
  page: Page; where: string;
  onSave: (p: Page) => void; onDelete: (p: Page) => void; onClose: () => void;
}) {
  const locked = isLocked(page);
  const mem = open.get(page.id);
  const [title, setTitle] = useState(page.title);
  const [items, setItems] = useState<Item[]>(locked ? mem?.items || [] : page.items?.length ? page.items : [{ t: '', v: '' }]);
  const [pass, setPass] = useState<string | null>(locked ? mem?.pass ?? null : null); // kilitliyse şifre
  const [shut, setShut] = useState(locked && !mem);
  const [pinned, setPinned] = useState(page.pinned);
  const [try1, setTry1] = useState('');
  const [err, setErr] = useState('');
  const [setting, setSetting] = useState(false);
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [copied, setCopied] = useState<number | null>(null);
  const [state, setState] = useState<'saved' | 'dirty'>('saved');
  const first = useRef(true);

  const build = async (): Promise<Page> => {
    const clean = items.filter((i) => i.t.trim() || (i.v || '').trim());
    if (pass) return { ...page, title, pinned, items: [], body: await lockItems(clean, pass), blocks: null };
    return { ...page, title, pinned, items: clean, body: clean.map((i) => `${i.t}: ${i.v || ''}`).join('\n') || null, blocks: null };
  };
  const latest = useRef(build);
  latest.current = build;

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (shut) return;
    setState('dirty');
    if (pass) open.set(page.id, { items, pass });
    const t = setTimeout(async () => { onSave(await latest.current()); setState('saved'); }, 700);
    return () => clearTimeout(t);
  }, [title, items, pinned, pass]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = async () => { if (state === 'dirty') onSave(await latest.current()); onClose(); };
  const put = (k: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  const copy = async (k: number) => {
    try { await navigator.clipboard.writeText(items[k].v || ''); setCopied(k); setTimeout(() => setCopied(null), 1200); } catch { /* izin yok */ }
  };

  const tryOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    const got = await unlockItems(page.body || '', try1);
    if (!got) { setErr('Şifre yanlış'); return; }
    open.set(page.id, { items: got, pass: try1 });
    setItems(got.length ? got : [{ t: '', v: '' }]);
    setPass(try1);
    setShut(false);
    setTry1('');
    setErr('');
  };
  const doLock = (e: React.FormEvent) => {
    e.preventDefault();
    if (p1.length < 4) { setErr('En az 4 karakter'); return; }
    if (p1 !== p2) { setErr('İki şifre aynı değil'); return; }
    setPass(p1); setSetting(false); setP1(''); setP2(''); setErr('');
  };
  const unlockForGood = () => {
    if (!window.confirm('Kilit kaldırılsın mı? Bilgiler şifresiz saklanır.')) return;
    open.delete(page.id);
    setPass(null);
  };
  const closeNow = () => { open.delete(page.id); setShut(true); setItems([]); };

  return (
    <main className="wmain pv">
      <div className="pv-bar">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={back}><Icon name="left" size={16} /> Geri</button>
        <span className="pv-where ellipsis">{where}</span>
        {!shut && <small className="muted pv-state">{state === 'dirty' ? 'Kaydediliyor…' : 'Kaydedildi'}</small>}
        <button type="button" className={'icon-btn' + (pinned ? ' is-on' : '')} aria-pressed={pinned} aria-label="Sabitle" title="Sabitle" onClick={() => setPinned(!pinned)} disabled={shut}><Icon name="pin" size={17} /></button>
        {!shut && (pass
          ? <button type="button" className="btn btn-ghost bbtn-sm" onClick={closeNow} title="Kartı kapat (şifre ister)"><Icon name="lock" size={15} /> Kapat</button>
          : <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => { setSetting(true); setErr(''); }}><Icon name="lock" size={15} /> Kilitle</button>)}
        <button type="button" className="icon-btn" aria-label="Kartı sil" title="Sil" onClick={() => window.confirm('Bu kart silinsin mi?') && onDelete(page)}><Icon name="trash" size={17} /></button>
      </div>

      <div className="pv-paper">
        <input className="pv-title nt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kart adı (ör. Pasaport)" aria-label="Kart adı" autoFocus={!page.title} disabled={shut} />

        {shut ? (
          <form className="nt-lock" onSubmit={tryOpen}>
            <Icon name="lock" size={30} />
            <b>Bu kart kilitli</b>
            <input className="field" type="password" autoFocus value={try1} onChange={(e) => setTry1(e.target.value)} placeholder="Şifre" aria-label="Şifre" />
            {err && <p className="error">{err}</p>}
            <button className="btn btn-primary" disabled={!try1}>Aç</button>
          </form>
        ) : (
          <>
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
            {pass && <p className="muted small nt-lockon"><Icon name="lock" size={13} /> Kilitli kart, şu an açık. <button type="button" className="text-btn" onClick={unlockForGood}>Kilidi kaldır</button></p>}
            <div className="nt-kv">
              {items.map((it, k) => (
                <div key={k} className="nt-kv-r">
                  <input className="nt-k" value={it.t} onChange={(e) => put(k, { t: e.target.value })} placeholder="Alan" aria-label={`Satır ${k + 1} alan`} />
                  <input className="nt-v" value={it.v || ''} onChange={(e) => put(k, { v: e.target.value })} placeholder="Değer" aria-label={`Satır ${k + 1} değer`}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setItems((xs) => [...xs.slice(0, k + 1), { t: '', v: '' }, ...xs.slice(k + 1)]); } }} />
                  <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => copy(k)} disabled={!it.v}>{copied === k ? 'Kopyalandı' : <><Icon name="copy" size={13} /> Kopyala</>}</button>
                  <button type="button" className="icon-btn" aria-label={`Satır ${k + 1} sil`} onClick={() => setItems((xs) => (xs.length > 1 ? xs.filter((_, j) => j !== k) : [{ t: '', v: '' }]))}><Icon name="close" size={14} /></button>
                </div>
              ))}
            </div>
            <button type="button" className="pv-plus" onClick={() => setItems((xs) => [...xs, { t: '', v: '' }])}><Icon name="plus" size={15} /> Satır ekle</button>
          </>
        )}
      </div>
    </main>
  );
}
