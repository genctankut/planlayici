import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { useSide } from '../side';
import { Icon } from '../components/Icon';
import { PageView } from '../components/PageView';
import { CardView } from '../components/CardView';
import type { Folder, Page } from '../components/Pages';
import { ago, isLocked, newNoteRow, noteType, preview, TYPE_DESC, TYPE_ICON, TYPE_LABEL, type NoteType } from '../notes';

// Notlar (10 Ara, Tankut): Apple Notlar gibi. Solda klasörler (her dünya bir klasör, içinde alt klasörler),
// ortada notlar, sağda açık not. Telefonda: klasörler → notlar → not. Notlar Dünya > Notlar ile aynı kayıtlar.
type Sel = 'all' | 'pin' | 'lock' | 'quick' | `w:${string}` | `f:${string}`;
export const WCOLORS = ['#5E7A4E', '#B0663E', '#4F6D7A', '#8A5A3B', '#7B5EA0', '#A8482A', '#6B7F3A', '#9C6B8E', '#3F7F7A', '#B08A3E'];

export function Notlar() {
  const { worlds } = useStore();
  const { wide } = useSide();
  const [pages, setPages] = useState<Page[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Sel>('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [stage, setStage] = useState<'home' | 'list'>('home'); // telefon
  const [adding, setAdding] = useState<false | 'type' | 'links'>(false);
  const [newFolder, setNewFolder] = useState<{ w: string; name: string } | null>(null);
  const [shut, setShut] = useState<Set<string>>(new Set());

  const live = worlds.filter((w) => !w.archived);
  const color = (id: string) => WCOLORS[Math.max(0, live.findIndex((w) => w.id === id)) % WCOLORS.length];
  const wname = (id: string | null) => (id ? worlds.find((w) => w.id === id)?.name || 'Dünya' : 'Hızlı notlar');

  const load = useCallback(async () => {
    const [p, f] = await Promise.all([
      supabase.from('plan_pages').select('*').is('project_id', null).order('updated_at', { ascending: false }),
      supabase.from('plan_folders').select('*').order('sort_order')
    ]);
    if (p.error || f.error) setErr((p.error || f.error)!.message);
    setPages((p.data as Page[]) || []);
    setFolders((f.data as Folder[]) || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!adding) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setAdding(false); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [adding]);

  const selWorld: string | null = sel.startsWith('w:') ? sel.slice(2) : sel.startsWith('f:') ? folders.find((f) => f.id === sel.slice(2))?.world_id || null : null;
  const selFolder: string | null = sel.startsWith('f:') ? sel.slice(2) : null;
  const title =
    q.trim() ? 'Arama' :
    sel === 'all' ? 'Tüm notlar' : sel === 'pin' ? 'Sabitlenenler' : sel === 'lock' ? 'Kilitli' : sel === 'quick' ? 'Hızlı notlar' :
    selFolder ? folders.find((f) => f.id === selFolder)?.name || 'Klasör' : wname(selWorld);

  const shown = useMemo(() => {
    const s = q.trim().toLocaleLowerCase('tr');
    const L = s
      ? pages.filter((p) => (p.title + '\n' + (isLocked(p) ? '' : p.body || '')).toLocaleLowerCase('tr').includes(s))
      : pages.filter((p) =>
          sel === 'all' ? true : sel === 'pin' ? p.pinned : sel === 'lock' ? isLocked(p) : sel === 'quick' ? !p.world_id :
          selFolder ? p.folder_id === selFolder : p.world_id === selWorld);
    return [...L].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }, [pages, sel, q, selFolder, selWorld]);
  const opened = pages.find((p) => p.id === openId) || null;

  const pick = (s: Sel) => { setSel(s); setQ(''); setStage('list'); if (!wide) setOpenId(null); };

  const create = async (type: NoteType, mode: 'link' | 'place' = 'link') => {
    setAdding(false);
    const row = newNoteRow(type, selWorld, selFolder, mode);
    const { data, error } = await supabase.from('plan_pages').insert(row).select().single();
    if (error) { setErr(error.message); return; }
    setPages((ps) => [data as Page, ...ps]);
    setOpenId((data as Page).id);
  };
  const save = async (p: Page) => {
    const patch = { title: p.title, blocks: p.blocks ?? null, body: p.body, items: p.items, url: p.url, pinned: p.pinned, folder_id: p.folder_id, updated_at: new Date().toISOString() };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_pages').update(patch).eq('id', p.id);
    if (error) setErr(error.message);
  };
  const remove = async (p: Page) => {
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    setOpenId(null);
    const { error } = await supabase.from('plan_pages').delete().eq('id', p.id);
    if (error) setErr(error.message);
  };
  const moveTo = async (p: Page, world_id: string | null) => {
    const patch = { world_id, folder_id: null, claude_new: false };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_pages').update(patch).eq('id', p.id);
    if (error) setErr(error.message);
  };
  const addFolder = async () => {
    if (!newFolder?.name.trim()) return;
    const n = newFolder;
    setNewFolder(null);
    const { data, error } = await supabase.from('plan_folders').insert({ world_id: n.w, name: n.name.trim(), sort_order: folders.length }).select().single();
    if (error) { setErr(error.message); return; }
    setFolders((fs) => [...fs, data as Folder]);
    setSel(('f:' + (data as Folder).id) as Sel);
  };

  // ---- parçalar ----
  const cnt = (f: (p: Page) => boolean) => pages.filter(f).length;
  const fb = (s: Sel, label: string, icon: React.ReactNode, n: number, sub = false) => (
    <button key={s} type="button" className={'nt-fb' + (sub ? ' is-sub' : '') + (sel === s && !q ? ' is-on' : '')} onClick={() => pick(s)}>
      {icon}<span className="ellipsis">{label}</span><small>{n || ''}</small>
    </button>
  );
  const tree = (
    <>
      {live.map((w) => {
        const fs = folders.filter((f) => f.world_id === w.id && !f.is_archive);
        const closed = shut.has(w.id);
        return (
          <div key={w.id} className="nt-w">
            <div className="nt-wrow">
              {fb(('w:' + w.id) as Sel, w.name, <span className="nt-dot" style={{ background: color(w.id) }} />, cnt((p) => p.world_id === w.id))}
              {fs.length > 0 && (
                <button type="button" className="nt-tog" aria-label={closed ? 'Klasörleri aç' : 'Klasörleri kapat'} onClick={() => setShut((s) => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; })}>
                  <Icon name={closed ? 'right' : 'down'} size={14} />
                </button>
              )}
            </div>
            {!closed && fs.map((f) => fb(('f:' + f.id) as Sel, f.name, <Icon name="folder" size={15} />, cnt((p) => p.folder_id === f.id), true))}
          </div>
        );
      })}
      {newFolder ? (
        <form className="nt-newf" onSubmit={(e) => { e.preventDefault(); addFolder(); }}>
          <select className="field" value={newFolder.w} onChange={(e) => setNewFolder({ ...newFolder, w: e.target.value })} aria-label="Hangi dünyada">
            {live.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <input className="field" autoFocus value={newFolder.name} onChange={(e) => setNewFolder({ ...newFolder, name: e.target.value })} placeholder="Klasör adı" aria-label="Klasör adı" />
          <div className="row-gap"><button className="btn btn-primary bbtn-sm" disabled={!newFolder.name.trim()}>Aç</button><button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setNewFolder(null)}>Vazgeç</button></div>
        </form>
      ) : (
        <button type="button" className="nt-fb nt-addf" onClick={() => setNewFolder({ w: selWorld || live[0]?.id || '', name: '' })}><Icon name="plus" size={15} /><span>Klasör</span></button>
      )}
    </>
  );
  const tops: [Sel, string, string][] = [['all', 'Tüm notlar', 'all'], ['pin', 'Sabitlenenler', 'pin'], ['quick', 'Hızlı notlar', 'note'], ['lock', 'Kilitli', 'lock']];
  const topCount = (s: Sel) => (s === 'all' ? pages.length : s === 'pin' ? cnt((p) => p.pinned) : s === 'quick' ? cnt((p) => !p.world_id) : cnt(isLocked));

  const search = (
    <label className="nt-search">
      <Icon name="search" size={16} />
      <input value={q} onChange={(e) => { setQ(e.target.value); if (!wide && e.target.value) setStage('list'); }} placeholder="Tüm notlarda ara" aria-label="Notlarda ara" />
      {q && <button type="button" className="icon-btn" aria-label="Aramayı temizle" onClick={() => setQ('')}><Icon name="close" size={14} /></button>}
    </label>
  );

  const row = (p: Page) => {
    const t = noteType(p);
    return (
      <button key={p.id} type="button" className={'nt-row' + (p.id === openId ? ' is-on' : '')} onClick={() => setOpenId(p.id)}>
        <b>
          {p.pinned && <Icon name="pin" size={13} />}{isLocked(p) && <Icon name="lock" size={13} />}
          <span className="ellipsis">{p.title || 'Başlıksız'}</span>
        </b>
        <span className="nt-row-s ellipsis"><em>{ago(p.updated_at)}</em> {preview(p)}</span>
        <span className="nt-row-m"><Icon name={TYPE_ICON[t]} size={12} /> {TYPE_LABEL[t]}{(sel === 'all' || sel === 'pin' || sel === 'lock' || q) ? ' · ' + wname(p.world_id) : ''}</span>
      </button>
    );
  };
  const pinnedRows = shown.filter((p) => p.pinned);
  const restRows = shown.filter((p) => !p.pinned);
  const listBody = (
    <div className="nt-rows">
      {loading && <p className="muted small nt-pad">Yükleniyor…</p>}
      {!loading && !shown.length && <p className="muted small nt-pad">{q ? 'Bulunamadı.' : 'Burada not yok. + ile ekle.'}</p>}
      {pinnedRows.length > 0 && sel !== 'pin' && !q ? (
        <>
          <div className="nt-grp">Sabitlenenler</div>{pinnedRows.map(row)}
          {restRows.length > 0 && <><div className="nt-grp">Notlar</div>{restRows.map(row)}</>}
        </>
      ) : shown.map(row)}
    </div>
  );

  const editor = opened && (
    <div className="nt-ed-in">
      <div className="nt-move">
        <span className="muted small">Dünya</span>
        <select className="field" value={opened.world_id || ''} onChange={(e) => moveTo(opened, e.target.value || null)} aria-label="Notun dünyası">
          <option value="">Hızlı notlar (dünyasız)</option>
          {live.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <span className="nt-type muted small"><Icon name={TYPE_ICON[noteType(opened)]} size={13} /> {TYPE_LABEL[noteType(opened)]}</span>
      </div>
      {noteType(opened) === 'card'
        ? <CardView key={opened.id} page={opened} where={wname(opened.world_id)} onSave={save} onDelete={remove} onClose={() => setOpenId(null)} />
        : <PageView key={opened.id + (opened.world_id || '')} page={opened} folders={folders.filter((f) => f.world_id === opened.world_id)} where={wname(opened.world_id)} onSave={save} onDelete={remove} onClose={() => setOpenId(null)} />}
    </div>
  );

  const addSheet = adding && (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setAdding(false)}>
      <div className="sheet nt-add" role="dialog" aria-label="Yeni not">
        <div className="sheet-head">
          <strong>Yeni not <small className="muted">· {selFolder ? folders.find((f) => f.id === selFolder)?.name : selWorld ? wname(selWorld) : 'Hızlı notlar'}</small></strong>
          <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => setAdding(false)}><Icon name="close" /></button>
        </div>
        {adding === 'type' ? (
          <div className="nt-types">
            {(['note', 'list', 'links', 'card'] as NoteType[]).map((t) => (
              <button key={t} type="button" onClick={() => (t === 'links' ? setAdding('links') : create(t))}>
                <Icon name={TYPE_ICON[t]} size={20} /><b>{TYPE_LABEL[t]}</b><span>{TYPE_DESC[t]}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="nt-types">
            <button type="button" onClick={() => create('links', 'link')}><Icon name="link" size={20} /><b>Linkler</b><span>Site, video, makale… başlığı kendiliğinden gelir</span></button>
            <button type="button" onClick={() => create('links', 'place')}><Icon name="globe" size={20} /><b>Yerler (Maps)</b><span>Google Maps linki: ad, tür, konum, gidildi</span></button>
          </div>
        )}
      </div>
    </div>
  );

  const errBar = err && <div className="banner" role="alert">Bir sorun oldu: {err} <button type="button" className="text-btn" onClick={() => setErr('')}>Kapat</button></div>;

  if (wide) {
    return (
      <section className="nt">
        {errBar}
        <div className="nt-grid">
          <aside className="nt-side" aria-label="Klasörler">
            {tops.map(([s, l, ic]) => fb(s, l, <Icon name={ic} size={16} />, topCount(s)))}
            <div className="nt-h">Dünyalar</div>
            {tree}
          </aside>
          <div className="nt-list">
            <div className="nt-list-h">
              <div className="row-between"><h1 className="h2">{title}</h1><button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setAdding('type')}><Icon name="plus" size={14} /> Yeni not</button></div>
              {search}
            </div>
            {listBody}
          </div>
          <div className="nt-ed">{editor || <div className="nt-empty muted"><Icon name="note" size={28} /><span>Soldan bir not seç ya da yeni not aç.</span></div>}</div>
        </div>
        {addSheet}
      </section>
    );
  }

  // Telefon
  if (opened) return <section className="nt nt-m">{errBar}{editor}</section>;
  return (
    <section className="screen nt nt-m">
      {errBar}
      {stage === 'home' && !q ? (
        <>
          <h1 className="h1">Notlar</h1>
          {search}
          <div className="nt-tiles">
            {tops.map(([s, l, ic]) => (
              <button key={s} type="button" className="nt-tile" onClick={() => pick(s)}><Icon name={ic} size={18} /><b>{topCount(s)}</b><span>{l}</span></button>
            ))}
          </div>
          <div className="nt-h">Dünyalar</div>
          <div className="nt-card">{tree}</div>
        </>
      ) : (
        <>
          <button type="button" className="text-btn nt-back" onClick={() => { setStage('home'); setQ(''); }}><Icon name="left" size={16} /> Notlar</button>
          <h1 className="h1">{title}</h1>
          {search}
          <div className="nt-card">{listBody}</div>
        </>
      )}
      <button type="button" className="pfab" aria-label="Yeni not" onClick={() => setAdding('type')}><Icon name="plus" size={26} /></button>
      {addSheet}
    </section>
  );
}
