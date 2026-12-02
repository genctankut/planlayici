import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { daysBetween, iso, MONTHS, parse, today, DAY_SHORT } from '../dates';
import { describe, weeklyRule } from '../recurrence';
import type { Task, World } from '../types';

// Dünya ekranı: solda dünyalar ve klasörleri, sağda seçili dünyanın Kaynak / Plan / Çekmece sekmeleri.

type Kind = 'note' | 'checklist' | 'table' | 'link';
interface Folder { id: string; world_id: string; name: string; is_archive: boolean; sort_order: number }
interface Item { t: string; done?: boolean; v?: string }
interface Page {
  id: string; world_id: string; folder_id: string | null; title: string; kind: Kind;
  body: string | null; url: string | null; items: Item[]; pinned: boolean; created_at: string; updated_at: string;
}

const DEFAULT_FOLDERS = ['Bilgiler', 'Notlar', 'Linkler', 'Belgeler'];
const KIND_LABEL: Record<Kind, string> = { note: 'Not', checklist: 'Checklist', table: 'Tablo', link: 'Link' };
const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
type Tab = 'kaynak' | 'plan' | 'cekmece';

const age = (t: Task) => daysBetween(iso(new Date([t.created_at, t.updated_at].filter(Boolean).sort().pop()!)), today());

function PageBody({ p }: { p: Page }) {
  if (p.kind === 'checklist') {
    const open = p.items.filter((i) => !i.done).length;
    return (
      <div className="wpg-cl">
        {p.items.slice(0, 5).map((i, k) => <div key={k} className={i.done ? 'is-done' : ''}><span className="wpg-box">{i.done && <Icon name="check" size={10} />}</span>{i.t}</div>)}
        {p.items.length > 5 && <small className="muted">+{p.items.length - 5} madde · {open} açık</small>}
      </div>
    );
  }
  if (p.kind === 'table') {
    return (
      <table className="wtbl"><tbody>
        {p.items.slice(0, 5).map((i, k) => <tr key={k}><td>{i.t}</td><td>{i.v}</td></tr>)}
      </tbody></table>
    );
  }
  if (p.kind === 'link') {
    return (
      <div className="wpg-link">
        {p.url && <a href={p.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="ellipsis">{p.url.replace(/^https?:\/\//, '')}</a>}
        {p.body && <span className="muted small">{p.body}</span>}
      </div>
    );
  }
  return <div className="wpg-note">{p.body}</div>;
}

function PageSheet({ page, folders, onSave, onDelete, onClose }: {
  page: Page; folders: Folder[]; onSave: (p: Page) => void; onDelete: (p: Page) => void; onClose: () => void;
}) {
  const [p, setP] = useState<Page>(page);
  const set = (patch: Partial<Page>) => setP((x) => ({ ...x, ...patch }));
  const setItem = (k: number, patch: Partial<Item>) => set({ items: p.items.map((i, j) => (j === k ? { ...i, ...patch } : i)) });
  const [newItem, setNewItem] = useState('');
  const addItem = () => {
    if (!newItem.trim()) return;
    set({ items: [...p.items, p.kind === 'table' ? { t: newItem.trim(), v: '' } : { t: newItem.trim(), done: false }] });
    setNewItem('');
  };
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && (onSave(p), onClose())}>
      <div className="sheet wsheet" role="dialog" aria-label="Sayfa">
        <div className="sheet-head">
          <span className="pchip">{KIND_LABEL[p.kind]}</span>
          <div className="row-gap">
            <button type="button" className={'icon-btn' + (p.pinned ? ' is-on' : '')} aria-pressed={p.pinned} aria-label="Sabitle" title="Sabitle" onClick={() => set({ pinned: !p.pinned })}><Icon name="pin" size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Sil" title="Sil" onClick={() => onDelete(p)}><Icon name="trash" size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => { onSave(p); onClose(); }}><Icon name="close" /></button>
          </div>
        </div>
        <input className="field wsheet-title" value={p.title} onChange={(e) => set({ title: e.target.value })} aria-label="Başlık" placeholder="Başlık" />
        <label className="row-field"><span className="label">Klasör</span>
          <select className="field" value={p.folder_id || ''} onChange={(e) => set({ folder_id: e.target.value || null })}>
            <option value="">Klasörsüz</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        {p.kind === 'link' && (
          <label className="row-field"><span className="label">Adres</span>
            <input className="field" inputMode="url" value={p.url || ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" />
          </label>
        )}
        {(p.kind === 'note' || p.kind === 'link') && (
          <textarea className="field" rows={p.kind === 'note' ? 8 : 3} value={p.body || ''} onChange={(e) => set({ body: e.target.value })} placeholder={p.kind === 'note' ? 'Yaz…' : 'Kısa not'} aria-label="Metin" />
        )}
        {p.kind === 'checklist' && (
          <div className="wcl-edit">
            {p.items.map((i, k) => (
              <div key={k} className="wcl-row">
                <button type="button" className="checkbox" aria-pressed={!!i.done} aria-label="İşaretle" onClick={() => setItem(k, { done: !i.done })} style={i.done ? { background: 'var(--coffee)', borderColor: 'var(--coffee)' } : undefined}>{i.done && <Icon name="check" size={13} />}</button>
                <input className="field" value={i.t} onChange={(e) => setItem(k, { t: e.target.value })} aria-label="Madde" />
                <button type="button" className="icon-btn" aria-label="Maddeyi sil" onClick={() => set({ items: p.items.filter((_, j) => j !== k) })}><Icon name="close" size={16} /></button>
              </div>
            ))}
          </div>
        )}
        {p.kind === 'table' && (
          <div className="wcl-edit">
            {p.items.map((i, k) => (
              <div key={k} className="wcl-row">
                <input className="field" value={i.t} onChange={(e) => setItem(k, { t: e.target.value })} aria-label="Ad" />
                <input className="field" value={i.v || ''} onChange={(e) => setItem(k, { v: e.target.value })} aria-label="Değer" placeholder="Değer" />
                <button type="button" className="icon-btn" aria-label="Satırı sil" onClick={() => set({ items: p.items.filter((_, j) => j !== k) })}><Icon name="close" size={16} /></button>
              </div>
            ))}
          </div>
        )}
        {(p.kind === 'checklist' || p.kind === 'table') && (
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); addItem(); }}>
            <input className="field" value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder={p.kind === 'table' ? '+ Satır (ör. Km)' : '+ Madde ekle'} />
            <button className="btn btn-ghost" disabled={!newItem.trim()}>Ekle</button>
          </form>
        )}
        <button type="button" className="btn btn-primary" onClick={() => { onSave(p); onClose(); }}>Kaydet</button>
      </div>
    </div>
  );
}

function QuickAdd({ placeholder, onAdd, withDate }: { placeholder: string; onAdd: (t: string, d: string | null) => void; withDate?: boolean }) {
  const [v, setV] = useState('');
  const [d, setD] = useState('');
  return (
    <form className="wquick" onSubmit={(e) => { e.preventDefault(); if (!v.trim()) return; onAdd(v.trim(), d || null); setV(''); setD(''); }}>
      <input className="baddrow-in" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {withDate && <input type="date" className="field wquick-date" value={d} onChange={(e) => setD(e.target.value)} aria-label="Tarih" />}
      <button className="btn btn-ghost bbtn-sm" disabled={!v.trim()}>Ekle</button>
    </form>
  );
}

export function Dunya({ onOpen }: { onOpen: (t: Task) => void }) {
  const { worlds, tasks, recurrences, update, add, addWorld, addRecurrence, removeRecurrence } = useStore();
  const [wid, setWid] = useState<string | null>(() => { try { return localStorage.getItem('dunya-secili'); } catch { return null; } });
  const world: World | undefined = worlds.find((w) => w.id === wid) || worlds[0];
  const [openSide, setOpenSide] = useState(true);
  const [fold, setFold] = useState<string>(''); // '' = ana sayfa
  const [tab, setTab] = useState<Tab>('kaynak');
  const [folders, setFolders] = useState<Folder[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<Page | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [newWorld, setNewWorld] = useState<string | null>(null);
  const [changeId, setChangeId] = useState<string | null>(null);
  const [rTitle, setRTitle] = useState('');
  const [rDays, setRDays] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (world) try { localStorage.setItem('dunya-secili', world.id); } catch { /* yok */ } }, [world]);

  const load = useCallback(async (w: World) => {
    setErr(null);
    const [f, p] = await Promise.all([
      supabase.from('plan_folders').select('*').eq('world_id', w.id).order('sort_order'),
      supabase.from('plan_pages').select('*').eq('world_id', w.id).order('updated_at', { ascending: false })
    ]);
    if (f.error || p.error) return setErr((f.error || p.error)!.message);
    let fs = (f.data || []) as Folder[];
    if (fs.length === 0) {
      const seed = [...DEFAULT_FOLDERS.map((name, i) => ({ name, sort_order: i, is_archive: false })), { name: 'Arşiv', sort_order: 99, is_archive: true }]
        .map((x) => ({ ...x, world_id: w.id }));
      const s = await supabase.from('plan_folders').insert(seed).select();
      fs = (s.data || []) as Folder[];
    }
    setFolders(fs.sort((a, b) => a.sort_order - b.sort_order));
    setPages((p.data || []) as Page[]);
  }, []);

  useEffect(() => { if (world) load(world); }, [world?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = tasks.filter((t) => !t.done_at && world && t.area === world.name);
  const review = open.filter((t) => t.needs_review);
  const planDated = open.filter((t) => t.bucket === 'plan' && t.scheduled_date && !t.recurrence_id).sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!));
  const planLoose = open.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !t.needs_review);
  const drawer = open.filter((t) => t.bucket === 'someday' && !t.needs_review).sort((a, b) => age(b) - age(a));
  const routines = recurrences.filter((r) => world && r.area === world.name);
  const archive = folders.find((f) => f.is_archive);
  const visiblePages = pages.filter((p) => !archive || p.folder_id !== archive.id);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (!t.done_at && t.area && t.bucket !== 'inbox') m.set(t.area, (m.get(t.area) || 0) + 1);
    return m;
  }, [tasks]);

  const months = useMemo(() => {
    const t0 = parse(today());
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(t0.getFullYear(), t0.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return { key, label: MONTH_SHORT[d.getMonth()] + (d.getMonth() === 0 || i === 0 ? ' ' + String(d.getFullYear()).slice(2) : ''), items: planDated.filter((t) => t.scheduled_date!.startsWith(key)) };
    });
  }, [planDated]);

  if (!world) return <section className="screen"><p className="muted">Dünyalar yükleniyor…</p></section>;

  const newPage = async (kind: Kind) => {
    const folder = fold && fold !== '' ? fold : null;
    const { data, error } = await supabase.from('plan_pages')
      .insert({ world_id: world.id, folder_id: folder, title: KIND_LABEL[kind] === 'Not' ? 'Yeni not' : 'Yeni ' + KIND_LABEL[kind].toLocaleLowerCase('tr'), kind })
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    setEdit(data as Page);
  };
  const savePage = async (p: Page) => {
    const patch = { title: p.title.trim() || 'Adsız', folder_id: p.folder_id, body: p.body, url: p.url, items: p.items, pinned: p.pinned, updated_at: new Date().toISOString() };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_pages').update(patch).eq('id', p.id);
    if (error) setErr(error.message);
  };
  const deletePage = async (p: Page) => {
    setEdit(null);
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    await supabase.from('plan_pages').delete().eq('id', p.id);
  };
  const toggleCheck = async (p: Page, k: number) => {
    const items = p.items.map((i, j) => (j === k ? { ...i, done: !i.done } : i));
    await savePage({ ...p, items });
  };
  const addFolder = async (name: string) => {
    const { data, error } = await supabase.from('plan_folders').insert({ world_id: world.id, name, sort_order: folders.filter((f) => !f.is_archive).length }).select().single();
    if (error) return setErr(error.message);
    setFolders((fs) => [...fs, data as Folder].sort((a, b) => a.sort_order - b.sort_order));
  };

  const pageCard = (p: Page) => (
    <div key={p.id} className="wpg" role="button" tabIndex={0} onClick={() => setEdit(p)} onKeyDown={(e) => e.key === 'Enter' && setEdit(p)}>
      <h3 className="wpg-h">
        {p.pinned && <Icon name="pin" size={13} />}
        <span className="ellipsis">{p.title}</span>
        <span className="wpg-ty">{KIND_LABEL[p.kind]}</span>
      </h3>
      {p.kind === 'checklist' ? (
        <div className="wpg-cl" onClick={(e) => e.stopPropagation()}>
          {p.items.slice(0, 6).map((i, k) => (
            <button key={k} type="button" className={'wpg-cli' + (i.done ? ' is-done' : '')} onClick={() => toggleCheck(p, k)}>
              <span className="wpg-box">{i.done && <Icon name="check" size={10} />}</span>{i.t}
            </button>
          ))}
          {p.items.length === 0 && <small className="muted">Boş liste</small>}
          {p.items.length > 6 && <small className="muted">+{p.items.length - 6} madde</small>}
        </div>
      ) : <PageBody p={p} />}
    </div>
  );

  const folderObj = folders.find((f) => f.id === fold);
  const statusLines: string[] = [];
  if (planDated[0]) statusLines.push(`Sıradaki tarihli iş: ${planDated[0].title} (${parse(planDated[0].scheduled_date!).getDate()} ${MONTHS[parse(planDated[0].scheduled_date!).getMonth()]})`);
  if (planLoose.length) statusLines.push(`${planLoose.length} iş planlanmayı bekliyor; Haftalık Planlama'da bu dünyaya basınca görünür.`);
  const old = drawer.filter((t) => age(t) >= 60).length;
  if (old) statusLines.push(`Çekmecede ${old} iş 60 günü geçti.`);
  if (routines.length) statusLines.push(`${routines.length} rutin zamanı gelince haftana düşüyor.`);
  if (!statusLines.length) statusLines.push('Bu dünyada bekleyen bir şey yok.');

  return (
    <div className="wapp">
      <nav className="wside" aria-label="Dünyalar">
        <span className="wside-h">Dünyalar</span>
        {worlds.map((w) => {
          const on = w.id === world.id;
          return (
            <div key={w.id} className="wside-grp">
              <button
                type="button"
                className={'wb' + (on ? ' is-on' : '')}
                aria-expanded={on ? openSide : undefined}
                onClick={() => {
                  if (on) setOpenSide(!openSide);
                  else { setWid(w.id); setOpenSide(true); }
                  setFold(''); setTab('kaynak');
                }}
              >
                {on && <Icon name={openSide ? 'down' : 'right'} size={14} />}
                <span className="ellipsis">{w.name}</span>
                {(counts.get(w.name) || 0) > 0 && <span className="wb-c">{counts.get(w.name)}</span>}
              </button>
              {on && openSide && (
                <div className="wsub">
                  <button type="button" className={fold === '' && tab === 'kaynak' ? 'is-on' : ''} onClick={() => { setFold(''); setTab('kaynak'); }}><Icon name="home" size={14} /> Ana sayfa</button>
                  {folders.map((f) => (
                    <button key={f.id} type="button" className={fold === f.id && tab === 'kaynak' ? 'is-on' : ''} onClick={() => { setFold(f.id); setTab('kaynak'); }}>
                      <Icon name={f.is_archive ? 'archive' : 'folder'} size={14} /> {f.name}
                    </button>
                  ))}
                  {newFolder === null ? (
                    <button type="button" className="wsub-add" onClick={() => setNewFolder('')}><Icon name="plus" size={14} /> Klasör</button>
                  ) : (
                    <form onSubmit={(e) => { e.preventDefault(); if (newFolder.trim()) addFolder(newFolder.trim()); setNewFolder(null); }}>
                      <input className="pc-edit" autoFocus value={newFolder} placeholder="Klasör adı" onChange={(e) => setNewFolder(e.target.value)} onBlur={() => !newFolder.trim() && setNewFolder(null)} />
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {newWorld === null ? (
          <button type="button" className="wb wb-add" onClick={() => setNewWorld('')}><Icon name="plus" size={14} /> Yeni dünya</button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (newWorld.trim()) addWorld(newWorld); setNewWorld(null); }}>
            <input className="pc-edit" autoFocus value={newWorld} placeholder="Dünya adı" onChange={(e) => setNewWorld(e.target.value)} onBlur={() => !newWorld.trim() && setNewWorld(null)} />
          </form>
        )}
      </nav>

      <main className="wmain">
        <h1 className="h1">{world.name}</h1>

        <div className="wstatus">
          <span className="wk">Bu dünyada şimdi</span>
          <ul>{statusLines.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>

        <div className="wtabs" role="tablist">
          {([['kaynak', 'Kaynak', visiblePages.length], ['plan', 'Plan', planDated.length + planLoose.length + routines.length], ['cekmece', 'Çekmece', drawer.length]] as [Tab, string, number][]).map(([k, l, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={'wtab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>{l} <small>{n}</small></button>
          ))}
        </div>

        {err && <p className="error">{err}</p>}

        {tab === 'kaynak' && (
          <section className="wsec">
            <div className="wfold-m chips">
              <button type="button" className={'pill pill-sm' + (fold === '' ? ' is-on' : '')} onClick={() => setFold('')}>Ana sayfa</button>
              {folders.map((f) => (
                <button key={f.id} type="button" className={'pill pill-sm' + (fold === f.id ? ' is-on' : '')} onClick={() => setFold(f.id)}>{f.name}</button>
              ))}
            </div>
            {fold === '' ? (
              <>
                {review.length > 0 && (
                  <div className="wnew">
                    <h4 className="wkh">Yeni gelenler · Claude yerleştirdi <span>Haftalık Planlama'da da görünür</span></h4>
                    {review.map((t) => (
                      <div key={t.id} className="wnew-i">
                        <span className="ellipsis wnew-t">{t.title}</span>
                        {changeId === t.id ? (
                          <div className="pchips">
                            {worlds.map((w) => (
                              <button key={w.id} type="button" className="pchip-btn" onClick={() => { update(t.id, { area: w.name, needs_review: false }); setChangeId(null); }}>{w.name}</button>
                            ))}
                          </div>
                        ) : (
                          <>
                            <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { needs_review: false })}><Icon name="check" size={13} /> Doğru</button>
                            <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setChangeId(t.id)}>Değiştir</button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <h4 className="wkh"><Icon name="pin" size={13} /> Sabitlenenler</h4>
                <div className="wgrid">
                  {visiblePages.filter((p) => p.pinned).map(pageCard)}
                  {!visiblePages.some((p) => p.pinned) && <p className="muted small">Bir sayfayı açıp iğneye basınca burada durur.</p>}
                </div>
                <h4 className="wkh">Son eklenenler</h4>
                <div className="wgrid">
                  {visiblePages.filter((p) => !p.pinned).slice(0, 9).map(pageCard)}
                </div>
              </>
            ) : (
              <>
                <h4 className="wkh"><Icon name={folderObj?.is_archive ? 'archive' : 'folder'} size={14} /> {folderObj?.name} {folderObj?.is_archive && <span>Ana sayfada görünmez</span>}</h4>
                <div className="wgrid">
                  {pages.filter((p) => p.folder_id === fold).map(pageCard)}
                  {!pages.some((p) => p.folder_id === fold) && <p className="muted small">Bu klasör boş.</p>}
                </div>
              </>
            )}
            <div className="wnewpg">
              <span className="muted small">Yeni sayfa{folderObj ? ` (${folderObj.name})` : ''}:</span>
              {(['note', 'checklist', 'table', 'link'] as Kind[]).map((k) => (
                <button key={k} type="button" className="btn btn-ghost bbtn-sm" onClick={() => newPage(k)}><Icon name="plus" size={13} /> {KIND_LABEL[k]}</button>
              ))}
            </div>
          </section>
        )}

        {tab === 'plan' && (
          <section className="wsec">
            <div className="wbox">
              <h3 className="wbox-h">Yıl şeridi</h3>
              <div className="wmonths">
                {months.map((m, i) => (
                  <div key={m.key} className={'wmo' + (i === 0 ? ' is-cur' : '')}>
                    <b>{m.label}{i === 0 ? ' · şimdi' : ''}</b>
                    {m.items.map((t) => <button key={t.id} type="button" className="wmo-ev" onClick={() => onOpen(t)}>{parse(t.scheduled_date!).getDate()} · {t.title}</button>)}
                  </div>
                ))}
              </div>
              <QuickAdd withDate placeholder="+ Tarihli iş (ör. Muayene randevusu)" onAdd={(t, d) => add({ title: t, bucket: 'plan', area: world.name, scheduled_date: d })} />
              <p className="muted small">Tarihi gelen işler Bugün ve Haftalık Planlama'da görünür.</p>
            </div>

            <div className="wplan">
              <div className="wbox">
                <h3 className="wbox-h">Rutinler</h3>
                <p className="muted small">Zamanı gelince kendiliğinden haftana düşer.</p>
                {routines.map((r) => (
                  <div key={r.id} className="wit">
                    <span className="wit-x"><b><Icon name="repeat" size={12} /> {r.title}</b><span>{describe(r.rrule)}{r.time_of_day ? ' · ' + r.time_of_day.slice(0, 5) : ''}</span></span>
                    <button type="button" className="icon-btn" aria-label={`${r.title} rutinini sil`} onClick={() => removeRecurrence(r.id)}><Icon name="trash" size={15} /></button>
                  </div>
                ))}
                <form className="wroutine" onSubmit={async (e) => {
                  e.preventDefault();
                  if (!rTitle.trim() || !rDays.length) return;
                  await addRecurrence({ title: rTitle.trim(), rrule: weeklyRule(rDays), area: world.name, time_of_day: null });
                  setRTitle(''); setRDays([]);
                }}>
                  <input className="baddrow-in" placeholder="+ Rutin (ör. Araç yıkama)" value={rTitle} onChange={(e) => setRTitle(e.target.value)} />
                  <div className="chips">
                    {DAY_SHORT.map((d, i) => (
                      <button key={d} type="button" className={'pill pill-sm' + (rDays.includes(i) ? ' is-on' : '')} onClick={() => setRDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>{d}</button>
                    ))}
                  </div>
                  {rTitle.trim() && <button className="btn btn-ghost bbtn-sm" disabled={!rDays.length}>Rutini ekle</button>}
                </form>
              </div>

              <div className="wbox">
                <h3 className="wbox-h">Planlanacaklar</h3>
                <p className="muted small">Tarihi yok. Haftalık Planlama'da güne sürüklersin.</p>
                {planLoose.map((t) => (
                  <div key={t.id} className="wit">
                    <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b></button>
                    <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'someday' })}>Çekmeceye</button>
                  </div>
                ))}
                <QuickAdd placeholder="+ İş ekle" onAdd={(t) => add({ title: t, bucket: 'plan', area: world.name })} />
              </div>
            </div>
          </section>
        )}

        {tab === 'cekmece' && (
          <section className="wsec">
            <div className="wbox">
              <h3 className="wbox-h">Bir gün yapılacaklar</h3>
              {drawer.length === 0 && <p className="muted small">Çekmece boş.</p>}
              {drawer.map((t) => (
                <div key={t.id} className="wit">
                  <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b><span>{age(t)} gündür bekliyor</span></button>
                  {age(t) >= 60 && <span className="pchip pchip-old">60+ gün</span>}
                  <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'plan', scheduled_date: null })}>Haftaya al</button>
                </div>
              ))}
              <QuickAdd placeholder="+ Çekmeceye at" onAdd={(t) => add({ title: t, bucket: 'someday', area: world.name })} />
            </div>
          </section>
        )}
      </main>

      {edit && (
        <PageSheet
          key={edit.id}
          page={pages.find((p) => p.id === edit.id) || edit}
          folders={folders}
          onSave={savePage}
          onDelete={deletePage}
          onClose={() => setEdit(null)}
        />
      )}
    </div>
  );
}

