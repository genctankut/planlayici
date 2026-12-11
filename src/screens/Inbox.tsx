import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DragOverlay, useDraggable, useDroppable, type Modifier } from '@dnd-kit/core';
import { useStore } from '../store';
import { supabase } from '../supabase';
import { buildTask } from '../capture';
import { taskToPage } from '../toPage';
import { Icon } from '../components/Icon';
import { firstUrl } from '../components/LinkChip';
import type { Folder, Page } from '../components/Pages';
import { daysBetween, iso, today } from '../dates';
import { inInbox, isSuggested, useSide } from '../side';
import type { Project, Task, World } from '../types';

// Inbox: yakalanan her şey liste halinde. Masaüstünde soldaki menüde dünyalar, klasörler ve sayfalar açılır;
// görev sürüklenip istenen yere bırakılır. Telefonda "Taşı" ile aynı ağaç açılır, dokununca taşınır.
// Claude'un yerleştirdiklerinde ✓ önerisini onaylar.

// Sürüklenen kart imlecin hemen yanında görünsün
const toCursor: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!activatorEvent || !draggingNodeRect) return transform;
  const ev = activatorEvent as MouseEvent & TouchEvent;
  const pt = ev.touches?.[0] || ev;
  return { ...transform, x: transform.x + pt.clientX - draggingNodeRect.left - 14, y: transform.y + pt.clientY - draggingNodeRect.top - 14 };
};

interface TreeData {
  folders: Folder[];
  pages: Pick<Page, 'id' | 'title' | 'folder_id' | 'world_id' | 'kind'>[];
  projects: Project[];
  order: Map<string, string[]>; // dünya id → sol menü sırası
}

const pageIcon = (k: string) => (k === 'link' ? 'link' : k === 'checklist' ? 'check' : k === 'table' ? 'table' : 'doc');
const ageText = (t: Task) => {
  const d = daysBetween(iso(new Date(t.created_at)), today());
  return d <= 0 ? 'bugün eklendi' : d === 1 ? 'dün eklendi' : `${d} gün önce eklendi`;
};
const fromText = (t: Task) => (t.source === 'shortcut' ? 'Kestirme' : t.source === 'notion' ? 'Notion' : t.source === 'claude' ? 'Claude' : '');

function useTree(worlds: World[]) {
  const [data, setData] = useState<TreeData>({ folders: [], pages: [], projects: [], order: new Map() });
  const reload = async () => {
    const [f, p, pr, wo] = await Promise.all([
      supabase.from('plan_folders').select('*').order('sort_order'),
      supabase.from('plan_pages').select('id,title,folder_id,world_id,kind').is('project_id', null).order('title'),
      supabase.from('plan_projects').select('*').eq('archived', false).order('created_at'),
      supabase.from('plan_worlds').select('id,side_order')
    ]);
    setData({
      folders: (f.data || []) as Folder[],
      pages: (p.data || []) as TreeData['pages'],
      projects: (pr.data || []) as Project[],
      order: new Map(((wo.data || []) as { id: string; side_order: string[] | null }[]).map((w) => [w.id, w.side_order || []]))
    });
  };
  useEffect(() => { reload(); }, [worlds.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

// Bırakma/dokunma hedefi. Sürükle modunda üstüne bırakılır; dokunma modunda (telefon) dokununca taşır.
function Target({ id, tap, onPick, className, onClick, children }: { id: string; tap?: boolean; onPick: (id: string) => void; className?: string; onClick?: () => void; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'to:' + id, disabled: !!tap });
  const cls = 'itg ' + (className || '') + (isOver ? ' is-over' : '');
  return (
    <button ref={tap ? undefined : setNodeRef} type="button" className={cls} onClick={tap ? () => onPick(id) : onClick}>
      {children}
    </button>
  );
}

function WorldNode({ w, data, tap, onPick, onGo, count }: { w: World; data: TreeData; tap?: boolean; onPick: (id: string) => void; onGo: (w: World) => void; count: number }) {
  const [open, setOpen] = useState(false);
  const [shut, setShut] = useState<Set<string>>(new Set());
  // Sürüklerken dünyanın üstünde biraz bekleyince içi açılır.
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (!hover || open) return;
    const t = setTimeout(() => setOpen(true), 650);
    return () => clearTimeout(t);
  }, [hover, open]);

  const folders = data.folders.filter((f) => f.world_id === w.id);
  const pages = data.pages.filter((p) => p.world_id === w.id);
  const projects = data.projects.filter((p) => p.world_id === w.id);
  const order = data.order.get(w.id) || [];
  const oi = (k: string) => { const i = order.indexOf(k); return i < 0 ? 1e6 : i; };
  const top = [
    ...folders.map((f) => 'f:' + f.id),
    ...pages.filter((p) => !p.folder_id).map((p) => 'p:' + p.id),
    ...projects.map((p) => 'pr:' + p.id)
  ].sort((a, b) => oi(a) - oi(b));
  const pageRow = (p: TreeData['pages'][number]) => (
    <Target key={p.id} id={'pg:' + p.id} tap={tap} onPick={onPick} className="itg-page">
      <Icon name={pageIcon(p.kind)} size={13} /> <span className="ellipsis">{p.title || 'Başlıksız'}</span>
    </Target>
  );

  return (
    <div className="itree-w">
      <div className="itree-row">
        <button type="button" className="itree-arrow" aria-label={`${w.name} ${open ? 'kapat' : 'aç'}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'down' : 'right'} size={13} />
        </button>
        <HoverTarget id={'w:' + w.name} tap={tap} onPick={onPick} onHover={setHover} onClick={() => (tap ? onPick('w:' + w.name) : onGo(w))}>
          <span className="ellipsis">{w.name}</span>
          {count > 0 && <span className="itg-c">{count}</span>}
        </HoverTarget>
      </div>
      {open && (
        <div className="itree-in">
          <Target id={'wp:' + w.name} tap={tap} onPick={onPick} className="itg-sec">
            <Icon name="week" size={13} /> <span>Plan</span>
          </Target>
          {top.map((k) => {
            if (k.startsWith('p:')) { const p = pages.find((x) => 'p:' + x.id === k); return p ? pageRow(p) : null; }
            if (k.startsWith('pr:')) {
              const pr = projects.find((x) => 'pr:' + x.id === k);
              return pr ? (
                <Target key={k} id={'pr:' + pr.id} tap={tap} onPick={onPick} className="itg-page">
                  <Icon name="project" size={13} /> <span className="ellipsis">{pr.name}</span>
                </Target>
              ) : null;
            }
            const f = folders.find((x) => 'f:' + x.id === k);
            if (!f) return null;
            const kids = pages.filter((p) => p.folder_id === f.id).sort((a, b) => oi('p:' + a.id) - oi('p:' + b.id));
            const closed = shut.has(f.id);
            return (
              <div key={k}>
                <button type="button" className="itg itg-folder" aria-expanded={!closed} onClick={() => setShut((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}>
                  <Icon name={closed ? 'right' : 'down'} size={12} /><Icon name="folder" size={13} /> <span className="ellipsis">{f.name}</span>
                </button>
                {!closed && <div className="itree-in">{kids.map(pageRow)}{kids.length === 0 && <span className="itg-empty">boş</span>}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HoverTarget({ id, tap, onPick, onHover, onClick, children }: { id: string; tap?: boolean; onPick: (id: string) => void; onHover: (b: boolean) => void; onClick: () => void; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'to:' + id, disabled: !!tap });
  useEffect(() => onHover(isOver), [isOver]); // eslint-disable-line react-hooks/exhaustive-deps
  void onPick;
  return (
    <button ref={tap ? undefined : setNodeRef} type="button" className={'itg itg-world' + (isOver ? ' is-over' : '')} onClick={onClick}>
      {children}
    </button>
  );
}

// Dünyalar → klasörler → sayfalar, projeler. Sürükle modunda sol menüde, dokunma modunda "Taşı" penceresinde.
function Tree({ worlds, data, tap, onPick, onGo, counts }: { worlds: World[]; data: TreeData; tap?: boolean; onPick: (id: string) => void; onGo: (w: World) => void; counts: Map<string, number> }) {
  return (
    <div className="itree">
      {worlds.map((w) => <WorldNode key={w.id} w={w} data={data} tap={tap} onPick={onPick} onGo={onGo} count={counts.get(w.name) || 0} />)}
    </div>
  );
}

function Row({ t, wide, onOpen, onApprove, onPlan, onMove }: { t: Task; wide: boolean; onOpen: (t: Task) => void; onApprove: (t: Task) => void; onPlan: (t: Task) => void; onMove: (t: Task) => void }) {
  const { toggleDone } = useStore();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: 'ib:' + t.id, disabled: !wide });
  const url = t.link || firstUrl(t.title);
  const sug = isSuggested(t);
  return (
    <li ref={setNodeRef} {...(wide ? listeners : {})} {...(wide ? attributes : {})} role={undefined} tabIndex={undefined} className={'irow' + (isDragging ? ' is-dragging' : '')}>
      {wide && <span className="igrip" aria-hidden="true"><Icon name="grip" size={16} /></span>}
      <button type="button" className="checkbox" aria-pressed={false} aria-label="Tamamlandı" onClick={() => toggleDone(t)} />
      <button type="button" className="irow-body" onClick={() => onOpen(t)}>
        {sug && <span className="ichip ichip-top" title={t.claude_note || undefined}><Icon name="spark" size={11} /> Claude önerisi: {t.area}{t.scheduled_date ? ' · ' + t.scheduled_date.slice(8, 10) + '.' + t.scheduled_date.slice(5, 7) : ''}</span>}
        <span className="irow-t">{t.claude_title && url ? t.claude_title : t.title}</span>
        <span className="irow-m">
          <span>{[fromText(t), ageText(t)].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      {url && <a className="icon-btn" href={url} target="_blank" rel="noreferrer" aria-label="Linki aç" title="Linki aç"><Icon name="link" size={15} /></a>}
      {sug && <button type="button" className="icon-btn iok" aria-label={`${t.area} onayla`} title={`Onayla: ${t.area}`} onClick={() => onApprove(t)}><Icon name="check" size={16} /></button>}
      <span className="iacts">
        <button type="button" className="btn btn-ghost bbtn-sm imove" title="Planla'ya gönder (Planlanacaklar)" onClick={() => onPlan(t)}>Planla</button>
        <button type="button" className="btn btn-ghost bbtn-sm imove" onClick={() => onMove(t)}>Taşı</button>
      </span>
    </li>
  );
}

export function Inbox({ onOpen, onGoWorld }: { onOpen: (t: Task) => void; onGoWorld: (w: World) => void }) {
  const { tasks, worlds, add, update, remove, classifying } = useStore();
  const { wide, slot, drag } = useSide();
  const data = useTree(worlds);
  const [text, setText] = useState('');
  const [moving, setMoving] = useState<Task | null>(null);
  const [dragT, setDragT] = useState<Task | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const x = setTimeout(() => setToast(null), 3000); return () => clearTimeout(x); }, [toast]);

  const all = useMemo(() => tasks.filter(inInbox).sort((a, b) => b.created_at.localeCompare(a.created_at)), [tasks]);
  const review = all.filter(isSuggested);
  const list = all; // tek liste: en yeniler üstte
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (!t.done_at && t.area && t.bucket !== 'someday' && !inInbox(t)) m.set(t.area, (m.get(t.area) || 0) + 1);
    return m;
  }, [tasks]);

  const short = (t: Task) => `"${t.title.slice(0, 38)}${t.title.length > 38 ? '…' : ''}"`;
  const done = { w_inbox: false, needs_review: false };
  const approve = (t: Task) => { update(t.id, { ...done, ...(t.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) }); setToast(`${short(t)} → ${t.area}`); };

  // Hedefler: today, plan, w:<dünya>, wp:<dünya> (dünyanın Plan'ı), pg:<sayfa>, pr:<proje>
  const moveTo = async (t: Task, to: string) => {
    setMoving(null);
    if (to === 'today') { await update(t.id, { ...done, bucket: 'plan', scheduled_date: today() }); return setToast(`${short(t)} → Bugün`); }
    if (to.startsWith('dt:')) {
      // dt:<gün>|<saat>: gün ve (varsa) saat birlikte; saat yoksa gün bugün
      const [d, tm] = to.slice(3).split('|');
      const day = d || today();
      await update(t.id, { ...done, bucket: 'plan', scheduled_date: day, w_plan: false, ...(tm ? { time_of_day: tm } : {}) });
      return setToast(`${short(t)} → ${day.slice(8, 10)}.${day.slice(5, 7)}${tm ? ' ' + tm : ''}`);
    }
    if (to === 'plan') { await update(t.id, { ...done, bucket: 'plan', scheduled_date: null, plan_week: null, w_plan: true }); return setToast(`${short(t)} → Planla`); }
    if (to.startsWith('w:')) { const w = to.slice(2); await update(t.id, { ...done, area: w, bucket: t.bucket === 'inbox' ? 'plan' : t.bucket }); return setToast(`${short(t)} → ${w}`); }
    if (to.startsWith('wp:')) { const w = to.slice(3); await update(t.id, { ...done, area: w, bucket: 'plan', scheduled_date: null, w_plan: true }); return setToast(`${short(t)} → ${w} · Plan`); }
    if (to.startsWith('pr:')) {
      const pr = data.projects.find((p) => p.id === to.slice(3));
      const w = worlds.find((x) => x.id === pr?.world_id);
      if (!pr || !w) return;
      await update(t.id, { ...done, area: w.name, bucket: 'project', project_id: pr.id, project_stage: 'todo' });
      return setToast(`${short(t)} → ${pr.name}`);
    }
    if (to.startsWith('pg:')) {
      const { data: pg } = await supabase.from('plan_pages').select('*').eq('id', to.slice(3)).single();
      if (!pg) return setToast('Sayfa bulunamadı.');
      const nb = await taskToPage(t, pg as Page);
      if (!nb) return setToast('Sayfaya eklenemedi.');
      await remove(t.id);
      return setToast(`${short(t)} → ${(pg as Page).title || 'sayfa'}`);
    }
  };

  // Sol menüye sürükle-bırak: sürükleme Shell'deki ortak DndContext'te, olaylar buraya gelir.
  const moveRef = useRef(moveTo);
  moveRef.current = moveTo;
  useEffect(() => {
    const find = (id: string) => tasks.find((t) => 'ib:' + t.id === id) || null;
    drag.current = {
      start: (e) => setDragT(find(String(e.active.id))),
      cancel: () => setDragT(null),
      end: (e) => {
        setDragT(null);
        const t = find(String(e.active.id));
        const to = e.over ? String(e.over.id) : '';
        if (t && to.startsWith('to:')) void moveRef.current(t, to.slice(3));
      }
    };
    return () => { drag.current = {}; };
  }, [tasks, drag]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = buildTask(text, null);
    if (!n) return;
    setText('');
    await add(n);
  };

  const pick = (to: string) => moving && moveTo(moving, to);
  const [mvDay, setMvDay] = useState('');
  const [mvTime, setMvTime] = useState('');
  useEffect(() => { setMvDay(moving?.scheduled_date || ''); setMvTime(moving?.time_of_day ? moving.time_of_day.slice(0, 5) : ''); }, [moving]);

  return (
    <section className="screen inbox">
      <header className="screen-head">
        <div className="eyebrow">INBOX</div>
        <h1 className="h1">Inbox <small className="ih-n">{all.length}</small></h1>
        <p className="muted small">
          {wide ? 'Görevi tutup soldaki dünyaya, klasöre ya da sayfaya bırak. ✓ Claude\'un önerisini onaylar.' : '"Planla" Planla ekranına gönderir, "Taşı" ile istediğin yere. ✓ Claude\'un önerisini onaylar.'}
        </p>
      </header>

      <form className="icap" onSubmit={save} autoComplete="off">
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Aklına geleni yaz, Enter" aria-label="Inbox'a ekle" />
        <button className="btn btn-primary" disabled={!text.trim()} aria-label="Ekle"><Icon name="plus" size={18} /></button>
      </form>

      {classifying && <p className="muted small">Claude yerleştiriyor…</p>}

      {list.length === 0 ? (
        <p className="iempty">Inbox boş. Tertemiz.</p>
      ) : (
        <ul className="ilist">
          {list.map((t) => <Row key={t.id} t={t} wide={wide} onOpen={onOpen} onApprove={approve} onPlan={(x) => moveTo(x, 'plan')} onMove={setMoving} />)}
        </ul>
      )}
      {review.length > 1 && (
        <button type="button" className="text-btn" onClick={() => { review.forEach((t) => update(t.id, { ...done, ...(t.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) })); setToast(`${review.length} öneri onaylandı`); }}>
          Claude'un {review.length} önerisini onayla
        </button>
      )}

      {/* Masaüstü: sol menüde Dünya altında bırakma ağacı */}
      {wide && slot && createPortal(<Tree worlds={worlds} data={data} onPick={() => {}} onGo={onGoWorld} counts={counts} />, slot)}
      {wide && <DragOverlay dropAnimation={null} modifiers={[toCursor]}>{dragT ? <div className="idrag">{dragT.title}</div> : null}</DragOverlay>}

      {moving && (
        <div className="sheet-backdrop" onClick={() => setMoving(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Taşı" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <span className="label ellipsis">Taşı: {moving.title}</span>
              <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => setMoving(null)}><Icon name="close" /></button>
            </div>
            <div className="itop">
              <button type="button" className="btn btn-ghost" onClick={() => pick('today')}><Icon name="sun" size={16} /> Bugün</button>
              <button type="button" className="btn btn-ghost" onClick={() => pick('plan')}><Icon name="week" size={16} /> Planla</button>
            </div>
            <div className="daytime">
              <label className="daytime-c"><span className="label">Gün</span><input type="date" className="field" value={mvDay} onChange={(e) => setMvDay(e.target.value)} /></label>
              <label className="daytime-c"><span className="label">Saat</span><input type="time" className="field" value={mvTime} onChange={(e) => setMvTime(e.target.value)} /></label>
              <button type="button" className="btn btn-primary daytime-go" disabled={!mvDay && !mvTime} onClick={() => pick('dt:' + mvDay + '|' + mvTime)}>Ekle</button>
            </div>
            <p className="muted small">Dünyaya dokun ya da oka basıp klasör, sayfa seç.</p>
            <Tree worlds={worlds} data={data} tap onPick={pick} onGo={() => {}} counts={counts} />
          </div>
        </div>
      )}

      {toast && <div className="ptoast" role="status">{toast}</div>}
    </section>
  );
}
