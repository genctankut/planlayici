import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { createPortal } from 'react-dom';
import { taskToPage } from '../toPage';
import { useSide } from '../side';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { pageLabel, QuickAdd, type Folder, type Page } from '../components/Pages';
import { flatten, moduleBlocks, PageView } from '../components/PageView';
import { NewPagePicker } from '../components/NewPage';
import { TaskRow } from '../components/TaskRow';
import { BASICS, MODULE_GROUPS, type Module } from '../modules';
import { addDays, daysBetween, iso, mondayOf, MONTHS, parse, today, DAY_SHORT, DAY_LONG } from '../dates';
import { describe } from '../recurrence';
import { RepeatPick } from '../components/RepeatPick';
import { RoutineTime } from '../components/RoutineTime';
import type { Project, Task, World } from '../types';
import { Proje } from './Proje';
import { ago, claude, ClaudeError, loadClaude, type WorldBrief } from '../claude';
import { CardView } from '../components/CardView';

// Dünya ekranı, Apple Anımsatıcılar gibi: Görevler (liste) · Takvim (hafta/ay/yıl) · Notlar (sayfalar).
// Sol menüde dünyalar ve açık dünyanın sayfaları; tek "+" ile not, tablo, şablon, klasör ya da proje açılır.
type Sec = 'gorev' | 'plan';
const secOf = (x: { section?: string | null }): Sec => (x.section === 'gorev' ? 'gorev' : 'plan');
const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
type Tab = 'gorev' | 'takvim' | 'notlar';
type CalView = 'hafta' | 'ay' | 'yil';
type Plus = false | 'menu' | 'folder' | 'project';

const age = (t: Task) => daysBetween(iso(new Date([t.created_at, t.updated_at].filter(Boolean).sort().pop()!)), today());
const dm = (d: string) => `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()]}`;

// Görev sürüklenir; sol menüdeki sayfa/liste, Görevler ya da Plan başlığı ve Plan'daki günler bırakma yeridir.
function Drag({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  return <div ref={setNodeRef} {...listeners} {...attributes} role={undefined} tabIndex={undefined} className={'wdrag' + (isDragging ? ' is-dragging' : '')}>{children}</div>;
}
// Sol menü öğesi: hem sürüklenir (yer değiştirir) hem üstüne bırakılır (görev ya da başka öğe).
function SideDnd({ k, className, children }: { k: string; className?: string; children: ReactNode }) {
  const drag = useDraggable({ id: 'side:' + k });
  const drop = useDroppable({ id: 'to:' + k });
  return (
    <div ref={(n) => { drag.setNodeRef(n); drop.setNodeRef(n); }} {...drag.listeners} {...drag.attributes} role={undefined} tabIndex={undefined}
      className={(className || '') + (drop.isOver && !drag.isDragging ? ' is-over' : '') + (drag.isDragging ? ' is-dragging' : '')}>
      {children}
    </div>
  );
}
function Drop({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} className={(className || '') + (isOver ? ' is-over' : '')}>{children}</div>;
}

export function Dunya({ onOpen: openTask }: { onOpen: (t: Task) => void }) {
  const { worlds, tasks, recurrences, update, add, addWorld, addRecurrence, removeRecurrence, claudeOff, toggleDone, remove } = useStore();
  const { slot: sideSlot } = useSide();
  const [wid, setWid] = useState<string | null>(() => { try { return localStorage.getItem('dunya-secili'); } catch { return null; } });
  const world: World | undefined = worlds.find((w) => w.id === wid) || worlds[0];
  const [openSide, setOpenSide] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pid, setPid] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('gorev');
  const [cal, setCal] = useState<CalView>('hafta');
  const [off, setOff] = useState(0); // hafta/ay kaydırma
  const [pick, setPick] = useState<string | null>(null); // ay görünümünde seçili gün
  const [folders, setFolders] = useState<Folder[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<Page | null>(null);
  const [plus, setPlus] = useState<Plus>(false);
  const [plusFolder, setPlusFolder] = useState<string | null>(null);
  const [plusSec, setPlusSec] = useState<Sec>('plan');
  const [name, setName] = useState('');
  const [picker, setPicker] = useState(false);
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [showSomeday, setShowSomeday] = useState(false);
  const [menu, setMenu] = useState<string | null>(null); // açık üç nokta menüsü
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [newWorld, setNewWorld] = useState<string | null>(null);
  const [rTitle, setRTitle] = useState('');
  const [rRule, setRRule] = useState<string | null>(null);
  const [rTime, setRTime] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [wb, setWb] = useState<WorldBrief | null>(null);
  const [wbBusy, setWbBusy] = useState(false);
  const [q, setQ] = useState('');
  const [qa, setQa] = useState<{ q: string; a: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [dragT, setDragT] = useState<Task | null>(null);
  const [dragS, setDragS] = useState<string | null>(null); // sürüklenen sol menü öğesinin adı
  const [order, setOrder] = useState<string[]>([]); // sol menü sırası: gorev, plan, f:id, p:id, pr:id
  const [flash, setFlash] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 3500); return () => clearTimeout(t); }, [flash]);

  useEffect(() => { if (world) try { localStorage.setItem('dunya-secili', world.id); } catch { /* yok */ } }, [world]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menu]);

  const load = useCallback(async (w: World) => {
    setErr(null);
    const [f, p, pr, wo] = await Promise.all([
      supabase.from('plan_folders').select('*').eq('world_id', w.id).order('sort_order'),
      supabase.from('plan_pages').select('*').eq('world_id', w.id).is('project_id', null).order('updated_at', { ascending: false }),
      supabase.from('plan_projects').select('*').eq('world_id', w.id).eq('archived', false).order('created_at'),
      supabase.from('plan_worlds').select('side_order').eq('id', w.id).maybeSingle()
    ]);
    setOrder(((wo.data as { side_order?: string[] | null } | null)?.side_order) || []);
    setProjects((pr.data || []) as Project[]);
    if (f.error || p.error) return setErr((f.error || p.error)!.message);
    setFolders(((f.data || []) as Folder[]).sort((a, b) => a.sort_order - b.sort_order));
    setPages((p.data || []) as Page[]);
  }, []);

  useEffect(() => { if (world) load(world); }, [world?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    setWb(null); setQa(null); setQ('');
    if (world && askOpen) loadClaude<WorldBrief>('world', world.name).then((b) => live && setWb(b));
    return () => { live = false; };
  }, [world?.name, askOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (!t.done_at && t.area && t.bucket !== 'inbox' && t.bucket !== 'someday') m.set(t.area, (m.get(t.area) || 0) + 1);
    return m;
  }, [tasks]);

  const project = projects.find((x) => x.id === pid) || null;
  if (!world) return <section className="screen"><p className="muted">Dünyalar yükleniyor…</p></section>;

  // ---- görevler ----
  const mine = tasks.filter((t) => t.area === world.name);
  const open = mine.filter((t) => !t.done_at && t.bucket !== 'project');
  const gOpen = open.filter((t) => !t.w_plan); // Plan'a atılanlar Görevler'de görünmez
  const planned = open.filter((t) => t.w_plan && !t.scheduled_date);
  const fresh = gOpen.filter((t) => t.w_inbox || t.needs_review).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const isFresh = (t: Task) => !!(t.w_inbox || t.needs_review);
  const dated = gOpen.filter((t) => !isFresh(t) && t.bucket === 'plan' && t.scheduled_date).sort((a, b) => (a.scheduled_date! + (a.time_of_day || '')).localeCompare(b.scheduled_date! + (b.time_of_day || '')));
  const loose = gOpen.filter((t) => !isFresh(t) && t.bucket === 'plan' && !t.scheduled_date);
  const waiting = gOpen.filter((t) => !isFresh(t) && t.bucket === 'waiting');
  const someday = gOpen.filter((t) => !isFresh(t) && t.bucket === 'someday').sort((a, b) => age(b) - age(a));
  const routines = recurrences.filter((r) => r.area === world.name);
  // Açmak ya da linke girmek görevi yerinden oynatmaz; yalnızca "Nereye?" seçilince Yeni gelenler'den çıkar.
  const onOpen = (t: Task) => openTask(t);
  const rows = (ts: Task[], showDate = false) => ts.map((t) => <Drag key={t.id} id={t.id}><TaskRow task={t} onOpen={onOpen} showDate={showDate} hideArea /></Drag>);
  const dropTask = async (t: Task, to: string) => {
    if (to.startsWith('day:')) return update(t.id, { bucket: 'plan', scheduled_date: to.slice(4), w_plan: false, w_inbox: false, needs_review: false });
    if (to === 'sec:plan') { if (!t.w_plan || t.scheduled_date) { await update(t.id, { bucket: 'plan', scheduled_date: null, w_plan: true, w_inbox: false, needs_review: false }); setFlash(`"${t.title.slice(0, 40)}" Plan'a eklendi, planlanacak`); } return; }
    if (to === 'sec:gorev') { if (t.w_plan) { await update(t.id, { w_plan: false }); setFlash(`"${t.title.slice(0, 40)}" Görevler'e döndü`); } return; }
    if (to.startsWith('page:')) {
      const pg = pages.find((x) => x.id === to.slice(5));
      if (!pg) return;
      const nb = await taskToPage(t, pg);
      if (!nb) return setErr('Sayfaya eklenemedi.');
      setPages((ps) => ps.map((x) => (x.id === pg.id ? { ...x, blocks: nb, updated_at: new Date().toISOString() } : x)));
      await remove(t.id);
      setFlash(`"${t.title.slice(0, 40)}" → ${pg.title || 'sayfa'}`);
    }
  };

  // ---- takvim ----
  const onDay = (d: string) => mine.filter((t) => t.scheduled_date === d && (t.bucket === 'plan' || t.bucket === 'project') && (!t.done_at || t.scheduled_date >= addDays(today(), -14)))
    .sort((a, b) => (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));
  const weekStart = addDays(mondayOf(today()), off * 7);
  const t0 = parse(today());
  const monthFirst = new Date(t0.getFullYear(), t0.getMonth() + off, 1);
  const gridStart = mondayOf(iso(monthFirst));
  const monthDays = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(t0.getFullYear(), t0.getMonth() + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { key, label: MONTH_SHORT[d.getMonth()] + (d.getMonth() === 0 || i === 0 ? ' ' + String(d.getFullYear()).slice(2) : ''), items: mine.filter((t) => !t.done_at && !t.recurrence_id && t.scheduled_date?.startsWith(key)) };
  });
  const foundDates = (wb?.dates || []).filter((d) => !open.some((t) => t.scheduled_date === d.date && t.title === d.title));

  // ---- Claude ----
  const refreshBrief = async () => {
    setWbBusy(true); setErr(null);
    try { setWb(await claude<WorldBrief>('world', { world: world.name })); }
    catch (e) { setErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.'); }
    finally { setWbBusy(false); }
  };
  const askClaude = async () => {
    const question = q.trim();
    if (!question) return;
    setAsking(true); setErr(null);
    try { const r = await claude<{ answer: string }>('ask', { question, world: world.name }); setQa({ q: question, a: r.answer }); setQ(''); }
    catch (e) { setErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.'); }
    finally { setAsking(false); }
  };

  // ---- notlar ----
  const newPage = async (m: Module) => {
    setPicker(false); setPlus(false);
    if (m.go === 'plan') { setTab('takvim'); setPid(null); return; }
    if (m.go === 'project') { setPlus('project'); setName(''); return; }
    const { data, error } = await supabase.from('plan_pages')
      .insert((() => { const blocks = moduleBlocks(m, false); const f = flatten(blocks); return { world_id: world.id, folder_id: plusFolder, title: BASICS.some((b) => b.id === m.id) ? '' : m.title, kind: m.kind, module: m.id, section: plusSec, blocks, items: f.items, body: f.body || null }; })())
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    setEdit(data as Page);
    setTab('notlar');
  };
  const savePage = async (p: Page) => {
    const patch = { title: p.title.trim(), folder_id: p.folder_id, body: p.body, url: p.url, items: p.items, blocks: p.blocks ?? null, pinned: p.pinned, claude_new: false, updated_at: new Date().toISOString() };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_pages').update(patch).eq('id', p.id);
    if (error) setErr(error.message);
  };
  const openPage = (p: Page) => {
    setEdit(p);
    if (p.claude_new) {
      setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, claude_new: false } : x)));
      supabase.from('plan_pages').update({ claude_new: false }).eq('id', p.id).then(() => {});
    }
  };
  const deletePage = async (p: Page) => {
    setEdit(null);
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    await supabase.from('plan_pages').delete().eq('id', p.id);
  };
  const addFolder = async (n: string) => {
    const { data, error } = await supabase.from('plan_folders').insert({ world_id: world.id, name: n, sort_order: folders.length, section: plusSec }).select().single();
    if (error) return setErr(error.message);
    setFolders((fs) => [...fs, data as Folder]);
  };
  // Klasörü kaldırınca içindeki sayfalar silinmez, klasörsüz olur.
  const deleteFolder = async (f: Folder) => {
    setPages((ps) => ps.map((p) => (p.folder_id === f.id ? { ...p, folder_id: null } : p)));
    setFolders((fs) => fs.filter((x) => x.id !== f.id));
    const u = await supabase.from('plan_pages').update({ folder_id: null }).eq('folder_id', f.id);
    if (u.error) return setErr(u.error.message);
    const d = await supabase.from('plan_folders').delete().eq('id', f.id);
    if (d.error) setErr(d.error.message);
  };
  const addProject = async (n: string) => {
    const { data, error } = await supabase.from('plan_projects').insert({ world_id: world.id, name: n }).select().single();
    if (error) return setErr(error.message);
    setProjects((ps) => [...ps, data as Project]);
    setPid((data as Project).id);
  };
  const renameFolder = async (id: string, n: string) => {
    setRename(null);
    if (!n.trim()) return;
    setFolders((fs) => fs.map((f) => (f.id === id ? { ...f, name: n.trim() } : f)));
    const { error } = await supabase.from('plan_folders').update({ name: n.trim() }).eq('id', id);
    if (error) setErr(error.message);
  };
  const movePage = async (p: Page, folder: string | null) => {
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, folder_id: folder } : x)));
    const { error } = await supabase.from('plan_pages').update({ folder_id: folder }).eq('id', p.id);
    if (error) setErr(error.message);
  };
  // Üç nokta: üstüne gelince görünür (telefonda hep görünür); tıklayınca küçük menü açılır.
  type Act = [string, () => void, boolean?];
  const dots = (key: string, label: string, acts: Act[]) => (
    <span className="wdots-w">
      <button type="button" className={'wdots' + (menu === key ? ' is-on' : '')} aria-label={`${label} seçenekleri`} aria-expanded={menu === key}
        onClick={(e) => { e.stopPropagation(); setMenu(menu === key ? null : key); }}>
        <Icon name="more" size={15} />
      </button>
      {menu === key && (
        <span className="wmenu" role="menu" onClick={(e) => e.stopPropagation()}>
          {acts.map(([l, fn, danger]) => (
            <button key={l} type="button" role="menuitem" className={danger ? 'is-danger' : ''} onClick={() => { setMenu(null); fn(); }}>{l}</button>
          ))}
        </span>
      )}
    </span>
  );
  const folderActs = (f: Folder): Act[] => [
    ['Sayfa ekle', () => openPlus(f.id)],
    ['Yeniden adlandır', () => setRename({ id: f.id, name: f.name })],
    ['Klasörü kaldır (sayfalar kalır)', () => deleteFolder(f), true]
  ];
  const pageActs = (p: Page): Act[] => [
    ...folders.filter((f) => f.id !== p.folder_id).map((f): Act => [`${f.name} klasörüne taşı`, () => movePage(p, f.id)]),
    ...(p.folder_id ? [['Klasörden çıkar', () => movePage(p, null)] as Act] : []),
    ['Sayfayı sil', () => { if (window.confirm(`"${p.title}" silinsin mi?`)) deletePage(p); }, true]
  ];
  const folderName = (f: Folder) => rename?.id === f.id ? (
    <form className="wrename" onSubmit={(e) => { e.preventDefault(); renameFolder(f.id, rename.name); }} onClick={(e) => e.stopPropagation()}>
      <input className="pc-edit" autoFocus value={rename.name} onChange={(e) => setRename({ id: f.id, name: e.target.value })} onBlur={() => renameFolder(f.id, rename.name)} aria-label="Klasör adı" />
    </form>
  ) : null;

  const openPlus = (folder: string | null = null, sec?: Sec) => {
    setPlusFolder(folder);
    setPlusSec(sec ?? (folder ? secOf(folders.find((f) => f.id === folder) || {}) : tab === 'gorev' ? 'gorev' : 'plan'));
    setName(''); setPlus('menu');
  };
  const moveSec = async (table: 'plan_pages' | 'plan_folders', id: string, sec: Sec) => {
    if (table === 'plan_pages') setPages((ps) => ps.map((x) => (x.id === id ? { ...x, section: sec } : x)));
    else setFolders((fs) => fs.map((x) => (x.id === id ? { ...x, section: sec } : x)));
    const { error } = await supabase.from(table).update({ section: sec }).eq('id', id);
    if (error) setErr(error.message);
  };

  const pageIcon = (p: Page) => (p.kind === 'link' ? 'link' : p.kind === 'checklist' ? 'check' : p.kind === 'table' ? 'table' : 'doc');
  const sideItem = (p: Page) => (
    <SideDnd key={p.id} k={'p:' + p.id} className="wrow">
      <button type="button" className={'wpage' + (edit?.id === p.id ? ' is-on' : '')} onClick={() => openPage(p)} title={pageLabel(p)}>
        <Icon name={pageIcon(p)} size={13} /> <span className="ellipsis">{p.title || 'Başlıksız'}</span>{p.claude_new && <span className="wdot" aria-label="yeni" />}
      </button>
      {dots('p:' + p.id, p.title, pageActs(p))}
    </SideDnd>
  );
  const noteRow = (p: Page) => (
    <div key={p.id} className="wrow wnote-r">
      <button type="button" className="wnote" onClick={() => openPage(p)}>
        <Icon name={pageIcon(p)} size={15} />
        <span className="wnote-t ellipsis">{p.title || 'Başlıksız'}</span>
        {p.claude_new && <span className="wnew-tag">yeni</span>}
        <small className="muted">{pageLabel(p)} · {dm(p.updated_at.slice(0, 10))}</small>
      </button>
      {dots('np:' + p.id, p.title, pageActs(p))}
    </div>
  );
  const loosePages = pages.filter((p) => !p.folder_id);
  const allTop = ['gorev', 'plan', ...folders.map((f) => 'f:' + f.id), ...loosePages.map((p) => 'p:' + p.id), ...projects.map((x) => 'pr:' + x.id)];
  const sideTop = [...order.filter((k) => allTop.includes(k)), ...allTop.filter((k) => !order.includes(k))];
  const oi = (k: string) => { const i = order.indexOf(k); return i < 0 ? 1e6 : i; };
  const childPages = (fid: string) => pages.filter((p) => p.folder_id === fid).sort((a, b) => oi('p:' + a.id) - oi('p:' + b.id));
  const sideLabel = (k: string) => k === 'gorev' ? 'Görevler' : k === 'plan' ? 'Plan'
    : k.startsWith('p:') ? pages.find((x) => 'p:' + x.id === k)?.title || 'Sayfa'
    : k.startsWith('f:') ? folders.find((x) => 'f:' + x.id === k)?.name || 'Klasör' : projects.find((x) => 'pr:' + x.id === k)?.name || 'Proje';
  // a öğesini o'nun yerine taşır; sayfa bir klasörün üstüne bırakılırsa klasöre girer.
  const reorderSide = async (a: string, o: string) => {
    if (a === o) return;
    const pg = a.startsWith('p:') ? pages.find((x) => 'p:' + x.id === a) : null;
    if (pg && o.startsWith('f:')) { await movePage(pg, o.slice(2)); setShut((x) => { const n = new Set(x); n.delete(o.slice(2)); return n; }); return; }
    const oPage = o.startsWith('p:') ? pages.find((x) => 'p:' + x.id === o) : null;
    if (!pg && oPage?.folder_id) o = 'f:' + oPage.folder_id; // klasör, proje, başlık klasörün içine girmez
    if (pg && (pg.folder_id ?? null) !== (oPage?.folder_id ?? null)) await movePage(pg, oPage?.folder_id ?? null);
    const flat: string[] = [];
    for (const k of sideTop) { flat.push(k); if (k.startsWith('f:')) flat.push(...childPages(k.slice(2)).map((x) => 'p:' + x.id)); }
    const from = flat.indexOf(a), to = flat.indexOf(o);
    if (from < 0 || to < 0) return;
    const next = flat.filter((k) => k !== a);
    next.splice(next.indexOf(o) + (from < to ? 1 : 0), 0, a);
    setOrder(next);
    const { error } = await supabase.from('plan_worlds').update({ side_order: next }).eq('id', world.id);
    if (error) setErr(error.message);
  };

  const atHome = !edit && !pid;
  const goHome = () => { setEdit(null); setPid(null); setOpenSide(true); setTab('gorev'); };

  const sideNav = (
      <nav className="wside" aria-label="Dünyalar">
        <span className="wside-h">Dünyalar</span>
        {worlds.map((w) => {
          const on = w.id === world.id;
          return (
            <div key={w.id} className="wside-grp">
              <div className="wb-row">
                {on && (
                  <button type="button" className="wb-tog" aria-label={openSide ? `${w.name} menüsünü kapat` : `${w.name} menüsünü aç`} aria-expanded={openSide} onClick={() => setOpenSide(!openSide)}>
                    <Icon name={openSide ? 'down' : 'right'} size={14} />
                  </button>
                )}
                {/* Dünya adına tıklamak hep o dünyanın ana ekranını açar; ok yalnızca alt menüyü açıp kapatır. */}
                <button type="button" className={'wb' + (on ? ' is-on' : '')} aria-current={on && atHome ? 'page' : undefined}
                  onClick={() => { setWid(w.id); goHome(); }}>
                  <span className="ellipsis">{w.name}</span>
                  {(counts.get(w.name) || 0) > 0 && <span className="wb-c">{counts.get(w.name)}</span>}
                </button>
              </div>
              {on && openSide && (
                <div className="wsub">
                  {/* Ana sayfa: sabit, hep en üstte; sürüklenmez, sıralanmaz. */}
                  <div className="wrow wsec-h whome">
                    <button type="button" className={'wsec-b' + (atHome ? ' is-on' : '')} onClick={goHome}>
                      <Icon name="home" size={14} /> <span>Ana sayfa</span>
                    </button>
                  </div>
                  {/* Görevler, Plan, sayfalar, listeler, klasörler, projeler aynı seviyede; sürükleyip sıralanır. */}
                  {sideTop.map((k) => {
                    if (k === 'gorev' || k === 'plan') {
                      const tb = k === 'gorev' ? 'gorev' : 'takvim';
                      return (
                        <SideDnd key={k} k={k} className="wrow wsec-h">
                          <button type="button" className={'wsec-b' + (!edit && !pid && tab === tb ? ' is-on' : '')} onClick={() => { setEdit(null); setPid(null); setTab(tb); }}>
                            <Icon name={k === 'gorev' ? 'check' : 'week'} size={14} /> <span>{k === 'gorev' ? 'Görevler' : 'Plan'}</span>
                          </button>
                        </SideDnd>
                      );
                    }
                    if (k.startsWith('p:')) { const pg = pages.find((x) => 'p:' + x.id === k); return pg ? sideItem(pg) : null; }
                    if (k.startsWith('pr:')) {
                      const pr = projects.find((x) => 'pr:' + x.id === k);
                      return pr ? (
                        <SideDnd key={k} k={k} className="wrow">
                          <button type="button" className={pid === pr.id ? 'is-on' : ''} onClick={() => { setEdit(null); setPid(pr.id); }}>
                            <Icon name="project" size={14} /> <span className="ellipsis">{pr.name}</span>
                          </button>
                        </SideDnd>
                      ) : null;
                    }
                    const f = folders.find((x) => 'f:' + x.id === k);
                    if (!f) return null;
                    const closed = shut.has(f.id);
                    return (
                      <div key={k} className="wtree">
                        {folderName(f) || (
                          <SideDnd k={k} className="wrow">
                            <button type="button" aria-expanded={!closed} onClick={() => setShut((x) => { const n = new Set(x); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}>
                              <Icon name={closed ? 'right' : 'down'} size={12} /><Icon name="folder" size={14} /> <span className="ellipsis">{f.name}</span>
                            </button>
                            {dots('f:' + f.id, f.name, folderActs(f))}
                          </SideDnd>
                        )}
                        {!closed && <div className="wtree-in">{childPages(f.id).map(sideItem)}</div>}
                      </div>
                    );
                  })}
                  <button type="button" className="wsub-add" onClick={() => openPlus()} aria-label="Ekle" title="Ekle"><Icon name="plus" size={14} /></button>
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
  );

  return (
    <DndContext sensors={sensors}
      onDragStart={(e) => { const id = String(e.active.id); if (id.startsWith('side:')) setDragS(sideLabel(id.slice(5))); else setDragT(tasks.find((t) => t.id === id) || null); }}
      onDragCancel={() => { setDragT(null); setDragS(null); }}
      onDragEnd={(e) => {
        const id = String(e.active.id), to = e.over ? String(e.over.id) : '';
        setDragT(null); setDragS(null);
        if (!to) return;
        if (id.startsWith('side:')) { if (to.startsWith('to:')) reorderSide(id.slice(5), to.slice(3)); return; }
        const t = tasks.find((x) => x.id === id);
        if (!t) return;
        // Sol menü: sayfaya ya da Görevler/Plan başlığına bırakma
        const dest = to === 'to:gorev' ? 'sec:gorev' : to === 'to:plan' ? 'sec:plan' : to.startsWith('to:p:') ? 'page:' + to.slice(5) : to.startsWith('to:') ? '' : to;
        if (dest) dropTask(t, dest);
      }}>
    <div className={'wapp' + (sideSlot ? ' wapp-solo' : '')}>
      {sideSlot ? createPortal(sideNav, sideSlot) : sideNav}

      {edit ? (
        edit.module === 'card'
          ? <CardView key={edit.id} page={pages.find((p) => p.id === edit.id) || edit} where={world.name} onSave={savePage} onDelete={deletePage} onClose={() => setEdit(null)} />
          : <PageView key={edit.id} page={pages.find((p) => p.id === edit.id) || edit} folders={folders} where={world.name} onSave={savePage} onDelete={deletePage} onClose={() => setEdit(null)} />
      ) : project ? (
        <Proje key={project.id} world={world} project={project} onOpen={onOpen} onChange={(np) => setProjects((ps) => ps.map((x) => (x.id === np.id ? np : x)))} onBack={() => setPid(null)} />
      ) : (
      <main className="wmain">
        <div className="whead">
          <h1 className="h1">{world.name}</h1>
          <button type="button" className={'btn btn-ghost bbtn-sm' + (askOpen ? ' is-on' : '')} onClick={() => setAskOpen(!askOpen)} aria-expanded={askOpen}><Icon name="spark" size={14} /> Claude'a sor</button>
          <button type="button" className="btn btn-primary bbtn-sm" onClick={() => openPlus()} aria-label="Ekle"><Icon name="plus" size={16} /></button>
        </div>

        {askOpen && (
          <div className="wclaude">
            <form className="wask" onSubmit={(e) => { e.preventDefault(); askClaude(); }}>
              <input className="field" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={claudeOff ? 'Claude henüz açık değil' : 'Sor (ör. Son bakım ne zamandı?)'} aria-label="Claude'a sor" disabled={!!claudeOff} />
              <button className="btn btn-primary" disabled={asking || !q.trim() || !!claudeOff} aria-label="Sor">{asking ? '…' : <Icon name="send" size={16} />}</button>
            </form>
            {asking && <p className="muted small">Claude notlarına bakıyor…</p>}
            {qa && <div className="wask-a"><div className="wask-q">{qa.q}</div>{qa.a}</div>}
            <div className="wclaude-h">
              {wb ? <>Bu dünyada şimdi <small>{ago(wb.generated_at)}</small></> : 'Bu dünyada şimdi'}
              <button type="button" className="text-btn" disabled={wbBusy || !!claudeOff} onClick={refreshBrief}>{wbBusy ? 'Claude bakıyor…' : wb ? 'Güncelle' : 'Claude baksın'}</button>
            </div>
            {wb?.status.length ? <ul>{wb.status.map((s) => <li key={s}>{s}</li>)}</ul> : null}
          </div>
        )}

        <div className="wtabs" role="tablist">
          {([['gorev', 'Görevler', gOpen.filter((t) => t.bucket !== 'someday').length], ['takvim', 'Plan', null], ['notlar', 'Notlar', pages.length]] as [Tab, string, number | null][]).map(([k, l, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={'wtab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>{l} {n ? <small>{n}</small> : null}</button>
          ))}
        </div>

        {err && <p className="error">{err}</p>}

        {tab === 'gorev' && (
          <section className="wsec wlist">
            <QuickAdd withDate withTime placeholder="+ Yeni görev" onAdd={(t, d, tm) => add({ title: t, bucket: 'plan', area: world.name, scheduled_date: d || (tm ? today() : null), time_of_day: tm })} />
            {fresh.length > 0 && (<>
              <h4 className="wkh">Yeni gelenler <span>Claude buraya attı; dokun, düzenle ya da işaretle</span></h4>
              <div className="wrows">{rows(fresh, true)}</div>
            </>)}
            {dated.length > 0 && (<><h4 className="wkh">Tarihli</h4><div className="wrows">{rows(dated, true)}</div></>)}
            {loose.length > 0 && (<><h4 className="wkh">Tarihsiz</h4><div className="wrows">{rows(loose)}</div></>)}
            {waiting.length > 0 && (<><h4 className="wkh">Bekleyenler</h4><div className="wrows">{rows(waiting)}</div></>)}
            {someday.length > 0 && (<>
              <button type="button" className="wkh wkh-btn" aria-expanded={showSomeday} onClick={() => setShowSomeday(!showSomeday)}>
                <Icon name={showSomeday ? 'down' : 'right'} size={13} /> Bir gün · {someday.length}
              </button>
              {showSomeday && <div className="wrows">{rows(someday)}</div>}
            </>)}
            {!open.length && <p className="muted small">Bu dünyada açık görev yok.</p>}
          </section>
        )}

        {tab === 'takvim' && (
          <section className="wsec">
            <div className="wcal-bar">
              <div className="pseg" role="tablist">
                {([['hafta', 'Hafta'], ['ay', 'Ay'], ['yil', 'Yıl']] as [CalView, string][]).map(([k, l]) => (
                  <button key={k} type="button" className={cal === k ? 'is-on' : ''} onClick={() => { setCal(k); setOff(0); setPick(null); }}>{l}</button>
                ))}
              </div>
              {cal !== 'yil' && (
                <div className="wcal-nav">
                  <button type="button" className="icon-btn" aria-label="Önceki" onClick={() => { setOff(off - 1); setPick(null); }}><Icon name="left" size={16} /></button>
                  <b>{cal === 'hafta' ? `${dm(weekStart)} – ${dm(addDays(weekStart, 6))}` : `${MONTHS[monthFirst.getMonth()]} ${monthFirst.getFullYear()}`}</b>
                  <button type="button" className="icon-btn" aria-label="Sonraki" onClick={() => { setOff(off + 1); setPick(null); }}><Icon name="right" size={16} /></button>
                  {off !== 0 && <button type="button" className="text-btn" onClick={() => { setOff(0); setPick(null); }}>Bugün</button>}
                </div>
              )}
            </div>

            {(planned.length > 0 || dragT) && (
              <Drop id="sec:plan" className="wbox wplanq">
                <h3 className="wbox-h">Planlanacak {planned.length > 0 && <small className="muted">{planned.length}</small>}</h3>
                <p className="muted small">Bir güne sürükle ya da göreve dokunup gün seç.</p>
                <div className="wrows">{rows(planned)}</div>
              </Drop>
            )}

            {cal === 'hafta' && (
              // Genel Hafta ekranı gibi: 7 gün yan yana (telefonda yana kayar).
              <div className="pweek-scroll wweek-scroll">
                <div className="pweek wweek7">
                  {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d, i) => (
                    <Drop key={d} id={'day:' + d} className={'pday' + (d === today() ? ' is-today' : '') + (d < today() ? ' is-past' : '')}>
                      <div className="pday-head">
                        <b>{DAY_SHORT[i]}</b>
                        <small>{parse(d).getDate()} {MONTH_SHORT[parse(d).getMonth()]}</small>
                        <button type="button" className="icon-btn wwk-add" aria-label={`${DAY_LONG[i]} gününe görev ekle`} onClick={() => setPick(pick === d ? null : d)}><Icon name="plus" size={14} /></button>
                      </div>
                      {onDay(d).map((t) => (
                        <Drag key={t.id} id={t.id}><div className={'pc pc-day' + (t.done_at ? ' is-done' : '') + (t.recurrence_id ? ' is-rout' : '')}>
                          <div className="pc-main">
                            <button type="button" className={'checkbox' + (t.done_at ? ' is-done' : '')} aria-pressed={!!t.done_at} aria-label={t.done_at ? 'Geri al' : 'Bitti'} onClick={() => toggleDone(t)}>{t.done_at && <Icon name="check" size={12} />}</button>
                            <button type="button" className="pc-title wwk-t" onClick={() => onOpen(t)}>
                              {t.time_of_day && <span className="pc-time">{t.time_of_day.slice(0, 5)} </span>}
                              {t.recurrence_id && <Icon name="repeat" size={11} />} {t.title}
                            </button>
                          </div>
                        </div></Drag>
                      ))}
                      {pick === d && <QuickAdd withTime placeholder="+ Görev" onAdd={(tt, _d, tm) => add({ title: tt, bucket: 'plan', area: world.name, scheduled_date: d, time_of_day: tm })} />}
                    </Drop>
                  ))}
                </div>
              </div>
            )}

            {cal === 'ay' && (
              <>
                <div className="wmonth">
                  {DAY_SHORT.map((d) => <div key={d} className="wmonth-dh">{d}</div>)}
                  {monthDays.map((d) => {
                    const ts = onDay(d).filter((t) => !t.done_at);
                    const other = parse(d).getMonth() !== monthFirst.getMonth();
                    return (
                      <button key={d} type="button" className={'wmc' + (other ? ' is-other' : '') + (d === today() ? ' is-today' : '') + (pick === d ? ' is-on' : '')} onClick={() => setPick(pick === d ? null : d)}>
                        <b>{parse(d).getDate()}</b>
                        {ts.slice(0, 2).map((t) => <span key={t.id} className="wmc-t ellipsis">{t.title}</span>)}
                        {ts.length > 2 && <small>+{ts.length - 2}</small>}
                      </button>
                    );
                  })}
                </div>
                {pick && (
                  <div className="wbox">
                    <h3 className="wbox-h">{dm(pick)}</h3>
                    <div className="wrows">{rows(onDay(pick))}</div>
                    {!onDay(pick).length && <p className="muted small">Bu güne iş yok.</p>}
                    <QuickAdd withTime placeholder="+ Bu güne görev" onAdd={(t, _d, tm) => add({ title: t, bucket: 'plan', area: world.name, scheduled_date: pick, time_of_day: tm })} />
                  </div>
                )}
              </>
            )}

            {cal === 'yil' && (
              <div className="wmonths">
                {months.map((m, i) => (
                  <div key={m.key} className={'wmo' + (i === 0 ? ' is-cur' : '')}>
                    <b>{m.label}{i === 0 ? ' · şimdi' : ''}</b>
                    {m.items.map((t) => <button key={t.id} type="button" className="wmo-ev" onClick={() => onOpen(t)}>{parse(t.scheduled_date!).getDate()} · {t.title}</button>)}
                  </div>
                ))}
              </div>
            )}

            {foundDates.length > 0 && (
              <div className="wbox">
                <h3 className="wbox-h"><Icon name="spark" size={13} /> Claude'un notlarda bulduğu tarihler</h3>
                {foundDates.map((d) => (
                  <div key={d.date + d.title} className="wit">
                    <span className="wit-x"><b>{d.title}</b><span>{dm(d.date)} {parse(d.date).getFullYear()} · {d.source}</span></span>
                    <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => add({ title: d.title, bucket: 'plan', area: world.name, scheduled_date: d.date })}>Ekle</button>
                  </div>
                ))}
              </div>
            )}

            <div className="wbox">
              <h3 className="wbox-h">Rutinler</h3>
              <p className="muted small">Zamanı gelince kendiliğinden haftana düşer.</p>
              {routines.map((r) => (
                <div key={r.id} className="wit">
                  <span className="wit-x"><b><Icon name="repeat" size={12} /> {r.title}</b><span>{describe(r.rrule)}</span></span>
                  <RoutineTime r={r} />
                  <button type="button" className="icon-btn" aria-label={`${r.title} rutinini sil`} onClick={() => removeRecurrence(r.id)}><Icon name="trash" size={15} /></button>
                </div>
              ))}
              <form className="wroutine" onSubmit={async (e) => {
                e.preventDefault();
                if (!rTitle.trim() || !rRule) return;
                await addRecurrence({ title: rTitle.trim(), rrule: rRule, area: world.name, time_of_day: rTime || null });
                setRTitle(''); setRTime('');
              }}>
                <input className="baddrow-in" placeholder="+ Rutin (ör. Araç yıkama)" value={rTitle} onChange={(e) => setRTitle(e.target.value)} />
                {rTitle.trim() && (<>
                  <RepeatPick onChange={setRRule} />
                  <label className="wroutine-time">Saat (boş = saatsiz)
                    <input type="time" className="field" value={rTime} onChange={(e) => setRTime(e.target.value)} />
                  </label>
                  <button className="btn btn-ghost bbtn-sm" disabled={!rRule}>Rutini ekle</button>
                </>)}
              </form>
            </div>
          </section>
        )}

        {tab === 'notlar' && (
          <section className="wsec wlist">
            <div className="wrows">{loosePages.map(noteRow)}</div>
            {folders.map((f) => {
              const closed = shut.has(f.id);
              const inside = pages.filter((p) => p.folder_id === f.id);
              return (
                <div key={f.id}>
                  {folderName(f) || (
                    <div className="wkh wfold-h">
                      <button type="button" className="wkh-btn" aria-expanded={!closed} onClick={() => setShut((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}>
                        <Icon name={closed ? 'right' : 'down'} size={13} /> <Icon name="folder" size={14} /> {f.name} <small>{inside.length}</small>
                      </button>
                      {dots('n:' + f.id, f.name, folderActs(f))}
                    </div>
                  )}
                  {!closed && <div className="wrows">{inside.map(noteRow)}</div>}
                </div>
              );
            })}
            {projects.map((pr) => (
              <button key={pr.id} type="button" className="wnote" onClick={() => setPid(pr.id)}>
                <Icon name="project" size={15} /> <span className="wnote-t ellipsis">{pr.name}</span><small className="muted">Proje</small>
              </button>
            ))}
            {!pages.length && !projects.length && <p className="muted small">Henüz not yok. Sağ üstteki + ile aç.</p>}
          </section>
        )}
      </main>
      )}

      {plus && (
        <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setPlus(false)}>
          <div className="sheet wplus" role="dialog" aria-label="Ekle">
            <div className="sheet-head">
              <strong>Ekle <small className="muted">· {(plusFolder && folders.find((f) => f.id === plusFolder)?.name) || world.name}</small></strong>
              <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => setPlus(false)}><Icon name="close" /></button>
            </div>
            {plus === 'menu' ? (
              <div className="wplus-l">
                {[...BASICS, ...(MODULE_GROUPS.find(([g]) => g === 'Listeler')?.[1] ?? [])].map((m) => <button key={m.id} type="button" onClick={() => newPage(m)}><b>{m.title}</b><span>{m.desc}</span></button>)}
                <button type="button" onClick={() => { setPlus(false); setPicker(true); }}><b>Diğer şablonlar</b><span>Bütçe, gezi, menü, takip… hazır sayfalar</span></button>
                {!plusFolder && <button type="button" onClick={() => { setName(''); setPlus('folder'); }}><b>Klasör</b><span>Sayfaları altında toplamak için</span></button>}
                {!plusFolder && <button type="button" onClick={() => { setName(''); setPlus('project'); }}><b>Proje</b><span>Pano, gün gün plan, bütçe</span></button>}
              </div>
            ) : (
              <form className="row-gap" onSubmit={async (e) => {
                e.preventDefault();
                const n = name.trim();
                if (!n) return;
                setPlus(false);
                if (plus === 'folder') await addFolder(n); else await addProject(n);
              }}>
                <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={plus === 'folder' ? 'Klasör adı' : 'Proje adı'} aria-label="Ad" />
                <button className="btn btn-primary" disabled={!name.trim()}>Aç</button>
              </form>
            )}
          </div>
        </div>
      )}

      {picker && (
        <NewPagePicker
          where={(plusFolder && folders.find((f) => f.id === plusFolder)?.name) || world.name}
          onPick={newPage}
          onProject={(n) => { setPicker(false); addProject(n); }}
          onClose={() => setPicker(false)}
        />
      )}

      {flash && <div className="wflash" role="status">{flash}</div>}
    </div>
    <DragOverlay>{dragT || dragS ? <div className="pc pc-lifted"><span className="pc-title">{dragT ? dragT.title : dragS}</span></div> : null}</DragOverlay>
    </DndContext>
  );
}
