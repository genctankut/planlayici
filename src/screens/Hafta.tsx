import { useEffect, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  type DragEndEvent
} from '@dnd-kit/core';

// Önce parmağın/imlecin altındaki hedef; yoksa en çok örtüşen.
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};
import { eventsOn, label, useStore } from '../store';
import { supabase } from '../supabase';
import { addDays, DAY_LONG, DAY_SHORT, daysBetween, iso, mondayOf, MONTHS, parse, shortTime, today } from '../dates';
import { Icon } from '../components/Icon';
import { ago, claude, ClaudeError, loadClaude, type WeekBrief } from '../claude';
import type { Task, WorkEvent } from '../types';

// Haftalık Planlama: 7 gün yan yana, üstte "Dünyaya at" şeridi, altta Inbox / Onay bekleyenler / Çekmecede unutulanlar.
// Kart sürüklenir ya da dokunup seçilir, sonra güne veya dünyaya dokunulur. Çift tık metni düzeltir.

const FORGOTTEN_DAYS = 60;
const hm = (s: string) => new Date(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });


function ageDays(t: Task): number {
  const last = [t.created_at, t.updated_at].filter(Boolean).sort().pop()!;
  return daysBetween(iso(new Date(last)), today());
}

type Pick = { id: string; title: string } | null;

// Toplantı anahtarı: takvim her gün yeniden yazıldığı için kimlik değişir, başlık + başlangıç değişmez.
const evKey = (e: WorkEvent) => `${e.title}|${new Date(e.starts_at).toISOString()}`;
// Davetlilerde bu kişiler varsa toplantı kırmızı.
const VIP = ['asuman durukan', 'ayça uraloğlu', 'ayca uraloglu'];
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ');
const isVip = (e: WorkEvent) => { const a = norm(e.attendees || ''); return VIP.some((v) => a.includes(v)); };

// Yeni iş kutusu: yaz, Enter. Eklenen iş burada durur; güne ya da "Bu hafta bir ara"ya sürüklenir.
function NewBox({ tasks, onAdd, render }: { tasks: Task[]; onAdd: (title: string) => void; render: (t: Task) => React.ReactNode }) {
  const [v, setV] = useState('');
  return (
    <div className="pnewbox">
      <form className="pnewbox-add" onSubmit={(e) => { e.preventDefault(); const t = v.trim(); if (t) { onAdd(t); setV(''); } }}>
        <input className="field" value={v} onChange={(e) => setV(e.target.value)} placeholder="Yeni iş yaz, Enter ile ekle" aria-label="Yeni iş ekle" enterKeyHint="done" />
        <button type="submit" className="btn btn-primary pbtn-sm" disabled={!v.trim()}><Icon name="plus" size={15} /> Ekle</button>
      </form>
      {tasks.length > 0 && (
        <>
          <span className="muted small">Güne ya da "Bu hafta bir ara"ya sürükle (ya da dokun, sonra hedefe dokun).</span>
          <div className="pnewbox-list">{tasks.map(render)}</div>
        </>
      )}
    </div>
  );
}

// "Bu hafta bir ara": gün belli olmayan haftalık işler. Günlerin yanında ayrı sütun.
function WeekCol({ tasks, picking, onTap, render }: { tasks: Task[]; picking: boolean; onTap: () => void; render: (t: Task) => React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'week' });
  return (
    <div
      ref={setNodeRef}
      className={'pday pday-week' + (isOver ? ' is-over' : '') + (picking ? ' is-pickable' : '')}
      onClick={(e) => { if (picking && !(e.target as HTMLElement).closest('.pc')) onTap(); }}
    >
      <div className="pday-head"><b>Bu hafta</b><small>bir ara</small></div>
      <div className="plbl">Gün belli değil</div>
      {tasks.map(render)}
      <div className="pdrop">{picking ? 'Buraya dokun' : 'Buraya sürükle'}</div>
    </div>
  );
}

// Sürüklenebilir kart (güne ya da dünyaya)
function Card({
  task,
  kind,
  picked,
  onPick,
  onEdit,
  editing,
  onOpen,
  children
}: {
  task: Task;
  kind: 'day' | 'mini' | 'card';
  picked: boolean;
  onPick: (t: Task) => void;
  onEdit: (t: Task, title: string | null) => void;
  editing: boolean;
  onOpen?: (t: Task) => void;
  children?: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: editing });
  const [val, setVal] = useState(task.title);
  useEffect(() => setVal(task.title), [task.title, editing]);
  const cls =
    'pc pc-' + kind +
    (task.recurrence_id ? ' is-rout' : '') +
    (task.done_at ? ' is-done' : '') +
    (picked ? ' is-picked' : '') +
    (isDragging ? ' is-ghost' : '');
  return (
    <div
      ref={setNodeRef}
      className={cls}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button,input')) return;
        if (e.detail === 2) return onEdit(task, null);
        onPick(task);
      }}
    >
      <div className="pc-main">
        {editing ? (
          <input
            className="pc-edit"
            autoFocus
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') onEdit(task, val);
              if (e.key === 'Escape') onEdit(task, task.title);
            }}
            onBlur={() => onEdit(task, val)}
            aria-label="Metni düzelt"
          />
        ) : (
          <span className="pc-title" title={task.claude_title ? task.title : undefined}>
            {task.time_of_day && <span className="pc-time">{shortTime(task.time_of_day)} </span>}
            {task.recurrence_id && <span className="pc-rout"><Icon name="repeat" size={12} label="Rutin" /> </span>}
            {label(task)}
          </span>
        )}
        {onOpen && !editing && (
          <button type="button" className="pc-x" aria-label="Ayrıntılar" title="Ayrıntılar" onClick={() => onOpen(task)}>
            <Icon name="more" size={14} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function DayCol({
  day,
  idx,
  events,
  tasks,
  picks,
  onPickEv,
  picking,
  onTap,
  render
}: {
  day: string;
  idx: number;
  events: WorkEvent[];
  tasks: Task[];
  picks: Set<string>;
  onPickEv: (e: WorkEvent) => void;
  picking: boolean;
  onTap: (day: string) => void;
  render: (t: Task) => React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'day:' + day });
  const t0 = today();
  const [openWork, setOpenWork] = useState(false);
  const going = events.filter((e) => picks.has(evKey(e)));
  const vip = events.filter(isVip).length;
  return (
    <div
      ref={setNodeRef}
      className={'pday' + (day === t0 ? ' is-today' : '') + (day < t0 ? ' is-past' : '') + (isOver ? ' is-over' : '') + (picking ? ' is-pickable' : '')}
      onClick={(e) => {
        if (picking && !(e.target as HTMLElement).closest('.pc')) onTap(day);
      }}
    >
      <div className="pday-head">
        <b>{DAY_SHORT[idx]}</b>
        <small>{parse(day).getDate()} {MONTHS[parse(day).getMonth()].slice(0, 3)}</small>
      </div>
      {events.length > 0 && (
        <button type="button" className={'pwork' + (openWork ? ' is-open' : '')} aria-expanded={openWork} onClick={() => setOpenWork((v) => !v)}>
          <b>İş 08–17</b>
          <span>{events.length} toplantı{going.length > 0 && ` · ${going.length} giriyorum`}</span>
          {vip > 0 && <span className="pwork-vip">{vip} önemli</span>}
        </button>
      )}
      {openWork && (
        <div className="pwork-list">
          <p className="pwork-hint">Gireceklerini işaretle</p>
          {events.map((e) => {
            const on = picks.has(evKey(e));
            return (
              <button key={e.id} type="button" className={'pmeet-pick' + (on ? ' is-on' : '') + (isVip(e) ? ' is-vip' : '')} aria-pressed={on} title={[e.title, e.attendees].filter(Boolean).join('\n')} onClick={() => onPickEv(e)}>
                <span className="pmeet-box">{on && <Icon name="check" size={12} />}</span>
                <span className="pc-time">{e.all_day ? 'Gün' : hm(e.starts_at)}</span>
                <span className="pmeet-t">{e.title}</span>
              </button>
            );
          })}
        </div>
      )}
      {!openWork && going.map((e) => (
        <div key={e.id} className={'pmeet' + (isVip(e) ? ' is-vip' : '')} title={[e.title, e.attendees].filter(Boolean).join('\n')}>
          <span className="pc-time">{e.all_day ? 'Gün' : hm(e.starts_at)}</span>
          <span className="ellipsis">{e.title}</span>
        </div>
      ))}
      <div className="plbl">Yapılacaklar</div>
      {tasks.map(render)}
      <div className="pdrop">{picking ? 'Buraya dokun' : 'Buraya sürükle'}</div>
    </div>
  );
}

function WorldBtn({ name, count, open, picking, onClick }: { name: string; count: number; open: boolean; picking: boolean; onClick: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'world:' + name });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={'pworld' + (isOver ? ' is-over' : '') + (open ? ' is-open' : '') + (picking ? ' is-pickable' : '')}
      aria-expanded={open}
      onClick={onClick}
    >
      {name}
      {count > 0 && <span className="pworld-n">{count}</span>}
    </button>
  );
}

function Panel({ id, title, hint, n, action, children }: { id: string; title: string; hint: string; n: number; action?: React.ReactNode; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section ref={setNodeRef} className={'ppanel' + (isOver ? ' is-over' : '')}>
      <h2 className="ppanel-h">{title}<span className="ppanel-n">{n}</span>{action}</h2>
      <p className="ppanel-d">{hint}</p>
      <div className="ppanel-list">{children}</div>
    </section>
  );
}

export function Hafta({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, events, worlds, update, remove, addWorld, add, claudeOff, classifying } = useStore();
  const t0 = today();
  const [start, setStart] = useState(mondayOf(t0));
  const [brief, setBrief] = useState<WeekBrief | null>(null);
  const [thinking, setThinking] = useState(false);
  const [cErr, setCErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setBrief(null); setCErr(null);
    loadClaude<WeekBrief>('week', start).then((b) => live && setBrief(b));
    return () => { live = false; };
  }, [start]);
  const askWeek = async () => {
    setThinking(true); setCErr(null);
    try { setBrief(await claude<WeekBrief>('week', { week_start: start })); }
    catch (e) { setCErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.'); }
    finally { setThinking(false); }
  };
  // Girilecek toplantılar
  const [picks, setPicks] = useState<Set<string>>(new Set());
  useEffect(() => {
    supabase.from('plan_event_picks').select('ev_key').then(({ data }) => data && setPicks(new Set(data.map((r) => r.ev_key as string))));
  }, []);
  const pickEv = async (e: WorkEvent) => {
    const k = evKey(e);
    const on = picks.has(k);
    setPicks((s) => { const n = new Set(s); if (on) n.delete(k); else n.add(k); return n; });
    const { error } = on
      ? await supabase.from('plan_event_picks').delete().eq('ev_key', k)
      : await supabase.from('plan_event_picks').insert({ ev_key: k });
    if (error) say('Kaydedilemedi: ' + error.message);
  };
  const [picked, setPicked] = useState<Pick>(null);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [openWorld, setOpenWorld] = useState<string | null>(null);
  const [changeId, setChangeId] = useState<string | null>(null);
  const [newWorld, setNewWorld] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastT = useRef<number>();
  // Telefonda hafta yatay kayar: açılışta bugünün sütununu göster.
  const weekRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = weekRef.current;
    const col = box?.querySelector<HTMLElement>('.pday.is-today');
    if (box && col && box.scrollWidth > box.clientWidth) box.scrollLeft = col.offsetLeft - box.offsetLeft - 8;
  }, [start]);
  const say = (m: string) => {
    setToast(m);
    window.clearTimeout(toastT.current);
    toastT.current = window.setTimeout(() => setToast(null), 2300);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  );

  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const end = days[6];
  const s = parse(start), e = parse(end);
  const range = s.getMonth() === e.getMonth()
    ? `${s.getDate()} – ${e.getDate()} ${MONTHS[e.getMonth()]}`
    : `${s.getDate()} ${MONTHS[s.getMonth()]} – ${e.getDate()} ${MONTHS[e.getMonth()]}`;

  const open = tasks.filter((t) => !t.done_at);
  const weekly = open.filter((t) => t.bucket === 'plan' && !t.scheduled_date && t.plan_week === start);
  // Yeni iş kutusundan eklenip henüz yerleşmemiş olanlar
  const fresh = open.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !t.area && !t.plan_week);
  const inbox = open.filter((t) => t.bucket === 'inbox' && !t.needs_review);
  const review = open.filter((t) => t.needs_review);
  const forgotten = open.filter((t) => t.bucket === 'someday' && !t.project_id && ageDays(t) >= FORGOTTEN_DAYS);
  const worldPool = (w: string) => open.filter((t) => t.area === w && !t.needs_review && ((t.bucket === 'plan' && !t.scheduled_date) || (t.bucket === 'someday' && !t.project_id)));
  const weekEvents = days.map((d) => eventsOn(events, d));
  const suggested = (brief?.suggestions || [])
    .map((s) => ({ ...s, task: open.find((t) => t.id === s.task_id && !t.scheduled_date) }))
    .filter((s): s is typeof s & { task: Task } => !!s.task && s.day >= t0);
  const dayTasks = (d: string) =>
    tasks
      .filter((t) => t.bucket === 'plan' && t.scheduled_date === d)
      .sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));

  const find = (id: string) => tasks.find((t) => t.id === id);

  const toDay = (id: string, day: string) => {
    const t = find(id);
    if (!t) return;
    update(id, { bucket: 'plan', scheduled_date: day, plan_week: null, needs_review: false });
    setPicked(null);
    say(`${DAY_LONG[(parse(day).getDay() + 6) % 7]} gününe eklendi`);
  };
  const toWeek = (id: string) => {
    const t = find(id);
    if (!t) return;
    update(id, { bucket: 'plan', scheduled_date: null, time_of_day: null, plan_week: start, needs_review: false });
    setPicked(null);
    say('Bu haftaya eklendi, gün belli değil');
  };
  const addNew = async (title: string) => {
    const t = await add({ title, bucket: 'plan', scheduled_date: null });
    if (t) say('Eklendi, şimdi güne ya da haftaya at');
  };
  const toWorld = (id: string, w: string) => {
    const t = find(id);
    if (!t) return;
    const keepSomeday = t.bucket === 'someday';
    update(id, { area: w, bucket: keepSomeday ? 'someday' : 'plan', scheduled_date: null, needs_review: false, w_inbox: false });
    setPicked(null);
    say(`“${t.title}” → ${w}`);
  };
  const toInbox = (id: string) => {
    const t = find(id);
    if (!t) return;
    // Günden geri: dünyası varsa dünyaya, yoksa Inbox'a döner
    update(id, t.area ? { scheduled_date: null, plan_week: null } : { bucket: 'inbox', scheduled_date: null, plan_week: null });
    say(t.area ? `${t.area} dünyasına döndü` : "Inbox'a döndü");
  };

  const onDragEnd = (ev: DragEndEvent) => {
    setDragging(null);
    const id = String(ev.active.id);
    const over = ev.over ? String(ev.over.id) : null;
    if (!over) return;
    if (over.startsWith('day:')) toDay(id, over.slice(4));
    else if (over === 'week') toWeek(id);
    else if (over.startsWith('world:')) toWorld(id, over.slice(6));
    else if (over === 'panel:inbox') toInbox(id);
  };

  const onPick = (t: Task) => {
    if (t.done_at) return;
    setPicked((p) => (p?.id === t.id ? null : { id: t.id, title: t.title }));
  };
  const onEdit = (t: Task, title: string | null) => {
    if (title === null) {
      setPicked(null);
      return setEditId(t.id);
    }
    setEditId(null);
    const v = title.trim();
    if (v && v !== t.title) update(t.id, { title: v });
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const card = (t: Task, kind: 'day' | 'mini' | 'card', extra?: React.ReactNode) => (
    <Card
      key={t.id}
      task={t}
      kind={kind}
      picked={picked?.id === t.id}
      onPick={onPick}
      onEdit={onEdit}
      editing={editId === t.id}
      onOpen={onOpen}
    >
      {kind === 'day' && !t.recurrence_id && !t.done_at && (
        <button type="button" className="pc-back" aria-label="Günden çıkar" title="Günden çıkar" onClick={() => toInbox(t.id)}>
          <Icon name="close" size={13} />
        </button>
      )}
      {extra}
    </Card>
  );

  const worldChips = (t: Task) => (
    <div className="pchips">
      {worlds.map((w) => (
        <button
          key={w.id}
          type="button"
          className="pchip-btn"
          onClick={() => {
            update(t.id, { area: w.name, needs_review: false, w_inbox: false, bucket: t.bucket === 'inbox' ? 'plan' : t.bucket });
            setChangeId(null);
            say(`${w.name} dünyasına taşındı`);
          }}
        >
          {w.name}
        </button>
      ))}
    </div>
  );

  const worldTasks = openWorld ? worldPool(openWorld) : [];

  return (
    <section className="screen screen-wide plan">
      <header className="plan-top">
        <h1 className="h1">Haftalık Planlama</h1>
        <div className="row-gap">
          <button type="button" className="icon-btn" aria-label="Önceki hafta" onClick={() => setStart(addDays(start, -7))}><Icon name="left" /></button>
          <b className="plan-range">{range}</b>
          <button type="button" className="icon-btn" aria-label="Sonraki hafta" onClick={() => setStart(addDays(start, 7))}><Icon name="right" /></button>
          {start !== mondayOf(t0) && <button type="button" className="text-btn" onClick={() => setStart(mondayOf(t0))}>Bu hafta</button>}
          {end >= t0 && (
            <button type="button" className="btn btn-primary pbtn-sm" disabled={thinking || !!claudeOff} onClick={askWeek} title={claudeOff || undefined}>
              <Icon name="spark" size={15} /> {thinking ? 'Claude düşünüyor…' : brief ? 'Claude yeniden önersin' : 'Claude önersin'}
            </button>
          )}
        </div>
      </header>

      {cErr && <p className="error">{cErr}</p>}

      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        onDragStart={(ev) => {
          setPicked(null);
          setDragging(find(String(ev.active.id)) || null);
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className={'pworlds' + (dragging || picked ? ' is-hot' : '')} aria-label="Dünyalar">
          <span className="pworlds-l">Dünyaya at</span>
          {worlds.map((w) => (
            <WorldBtn
              key={w.id}
              name={w.name}
              count={worldPool(w.name).length}
              open={openWorld === w.name}
              picking={!!picked}
              onClick={() => (picked ? toWorld(picked.id, w.name) : setOpenWorld(openWorld === w.name ? null : w.name))}
            />
          ))}
          {newWorld === null ? (
            <button type="button" className="pworld pworld-new" onClick={() => setNewWorld('')}><Icon name="plus" size={14} /> Yeni dünya</button>
          ) : (
            <form
              className="pworld-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (newWorld.trim()) addWorld(newWorld).then(() => say(`${newWorld.trim()} dünyası açıldı`));
                setNewWorld(null);
              }}
            >
              <input className="pc-edit" autoFocus placeholder="Dünya adı" value={newWorld} onChange={(e) => setNewWorld(e.target.value)} onBlur={() => !newWorld.trim() && setNewWorld(null)} />
              <button className="btn btn-primary pbtn-sm">Ekle</button>
            </form>
          )}
        </div>

        {openWorld && (
          <div className="pdrawer">
            <div className="pdrawer-h">
              <b>{openWorld}</b>
              <small className="muted">{worldTasks.length} iş · haftaya sürükle</small>
              <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => setOpenWorld(null)}>Kapat</button>
            </div>
            {worldTasks.length === 0 && <p className="muted small">Bu dünyada bekleyen iş yok.</p>}
            {(['plan', 'someday'] as const).map((b) => {
              const list = worldTasks.filter((t) => t.bucket === b);
              if (!list.length) return null;
              return (
                <div key={b}>
                  <div className="plbl">{b === 'plan' ? 'Plan' : 'Çekmece'}</div>
                  <div className="pgrid">{list.map((t) => card(t, 'mini'))}</div>
                </div>
              );
            })}
          </div>
        )}

        <NewBox tasks={fresh} onAdd={addNew} render={(t) => card(t, 'mini')} />
        <div className="plegend"><span><i className="is-cal" />Telefon takviminden</span><span><i className="is-ours" />Bizim eklediklerimiz</span><span><i className="is-vip" />Asuman / Ayça davetli</span></div>
        <div className="pweek-scroll" ref={weekRef}>
          <div className="pweek">
            {days.map((d, i) => (
              <DayCol
                key={d}
                day={d}
                idx={i}
                events={weekEvents[i]}
                tasks={dayTasks(d)}
                picks={picks}
                onPickEv={pickEv}
                picking={!!picked}
                onTap={(day) => picked && toDay(picked.id, day)}
                render={(t) => card(t, 'day')}
              />
            ))}
            <WeekCol tasks={weekly} picking={!!picked} onTap={() => picked && toWeek(picked.id)} render={(t) => card(t, 'day')} />
          </div>
        </div>

        <div className="plower">
          <Panel id="panel:inbox" title="Inbox'ta bekleyenler" hint={classifying ? 'Claude yerleştiriyor…' : claudeOff ? `Güne ya da dünyaya sürükle. (${claudeOff} Gece ayıklanacak.)` : 'Güne ya da yukarıdaki bir dünyaya sürükle. Çift tıkla, metni düzelt.'} n={inbox.length}>
            {inbox.length === 0 && <div className="pempty">Hepsi tamam</div>}
            {inbox.map((t) =>
              card(
                t,
                'mini',
                <>
                  {t.bucket === 'plan' && <span className="pmeta">Bu hafta</span>}
                  {t.claude_title && (
                    <div className="pfix">
                      <span>Claude: “{t.claude_title}”</span>
                      <button type="button" onClick={() => update(t.id, { title: t.claude_title!, claude_title: null })}>Kullan</button>
                    </div>
                  )}
                </>
              )
            )}
          </Panel>

          <Panel id="panel:review" title="Onay bekleyenler" hint="Claude yerleştirdi ama emin olamadı." n={review.length}>
            {review.length === 0 && <div className="pempty">Onay bekleyen yok</div>}
            {review.map((t) =>
              card(
                t,
                'card',
                <>
                  <div className="pmeta-row">
                    <span className="pchip pchip-claude">Claude: {t.area || 'dünya bulamadı'}{t.scheduled_date ? ' · ' + DAY_SHORT[(parse(t.scheduled_date).getDay() + 6) % 7] + ' ' + parse(t.scheduled_date).getDate() : t.bucket === 'someday' ? ' · çekmece' : ''}</span>
                  </div>
                  {t.claude_note && <span className="pmeta">{t.claude_note}</span>}
                  {t.claude_title && (
                    <div className="pfix">
                      <span>Başlık: “{t.claude_title}”</span>
                      <button type="button" onClick={() => update(t.id, { title: t.claude_title!, claude_title: null })}>Kullan</button>
                    </div>
                  )}
                  {changeId === t.id ? (
                    worldChips(t)
                  ) : (
                    <div className="pacts">
                      <button type="button" className="btn btn-ghost pbtn-sm" disabled={!t.area} onClick={() => { update(t.id, { needs_review: false, w_inbox: false, ...(t.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) }); say(`${t.area || 'Yerleşim'} onaylandı`); }}>
                        <Icon name="check" size={14} /> Doğru
                      </button>
                      <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => setChangeId(t.id)}>Değiştir</button>
                    </div>
                  )}
                </>
              )
            )}
          </Panel>

          <Panel
            id="panel:claude"
            title="Claude önerileri"
            hint="Dünyalardan bu haftaya uygun işler. Ekle'ye bas ya da güne sürükle."
            n={suggested.length}
            action={suggested.length > 1 ? (
              <button type="button" className="ppanel-act" onClick={() => { suggested.forEach((s) => update(s.task.id, { bucket: 'plan', scheduled_date: s.day, needs_review: false })); say(`${suggested.length} iş haftaya yerleşti`); }}>Hepsini yerleştir</button>
            ) : undefined}
          >
            {suggested.length === 0 && (
              <div className="pempty">
                {brief ? 'Önerilerin hepsi yerleşti' : (
                  <button type="button" className="btn btn-ghost pbtn-sm" disabled={thinking || !!claudeOff || end < t0} onClick={askWeek}>
                    <Icon name="spark" size={14} /> {thinking ? 'Claude düşünüyor…' : 'Claude önersin'}
                  </button>
                )}
              </div>
            )}
            {suggested.map((s) =>
              card(
                s.task,
                'card',
                <>
                  <div className="pmeta-row">
                    <span className="pchip pchip-claude">{DAY_LONG[(parse(s.day).getDay() + 6) % 7]}</span>
                    {s.task.area && <span className="pchip">{s.task.area}</span>}
                  </div>
                  <span className="pmeta">{s.reason}</span>
                  <div className="pacts">
                    <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => toDay(s.task.id, s.day)}><Icon name="check" size={14} /> Ekle</button>
                  </div>
                </>
              )
            )}
          </Panel>

          <Panel id="panel:old" title="Çekmecede unutulanlar" hint="60 günü geçti. Haftaya mı alalım, silelim mi?" n={forgotten.length}>
            {forgotten.length === 0 && <div className="pempty">Unutulan yok</div>}
            {forgotten.map((t) =>
              card(
                t,
                'card',
                <>
                  <div className="pmeta-row">
                    {t.area && <span className="pchip">{t.area}</span>}
                    <span className="pchip pchip-old">{ageDays(t)} gün</span>
                  </div>
                  <div className="pacts">
                    <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => { update(t.id, { bucket: 'plan', scheduled_date: null }); say('Haftaya alındı'); }}>Haftaya al</button>
                    <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => { update(t.id, { updated_at: new Date().toISOString() }); say('Çekmecede kaldı'); }}>Kalsın</button>
                    <button type="button" className="btn btn-ghost pbtn-sm danger" onClick={() => { remove(t.id); say('Silindi'); }}>Sil</button>
                  </div>
                </>
              )
            )}
          </Panel>
        </div>

        <DragOverlay>{dragging ? <div className="pc pc-lifted"><span className="pc-title">{dragging.title}</span></div> : null}</DragOverlay>
      </DndContext>

      {picked && (
        <div className="pickbar" role="status">
          <span className="ellipsis">“{picked.title}” seçildi. Şimdi bir güne ya da dünyaya dokun.</span>
          <button type="button" onClick={() => setPicked(null)}>Vazgeç</button>
        </div>
      )}
      {toast && <div className="ptoast" role="status">{toast}</div>}
    </section>
  );
}
