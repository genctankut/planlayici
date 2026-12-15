import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

// Önce parmağın/imlecin altındaki hedef (kart > gün bölümü > diğerleri); yoksa en çok örtüşen.
const rank = (id: string) => (id.startsWith('card:') ? 0 : id.startsWith('part:') ? 1 : 2);
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args).filter((h) => String(h.id) !== 'card:' + String(args.active.id));
  return hits.length ? hits.sort((a, b) => rank(String(a.id)) - rank(String(b.id))) : rectIntersection(args);
};
import { eventsOn, evKey, label, lateTasks, useStore } from '../store';
import { supabase } from '../supabase';
import { inInbox, useSide } from '../side';
import { addDays, DAY_LONG, DAY_SHORT, mondayOf, MONTHS, parse, planWeekStart, shortTime, today } from '../dates';
import { describeCode, fetchDaily, weatherEmoji, type DayWeather } from '../weather';
import { Icon } from '../components/Icon';
import { ZoomCtl } from '../components/Zoom';
import { ago, claude, ClaudeError, loadClaude, type WeekBrief } from '../claude';
import { evLabel, isEvent, plusHour, type DayPart, type Task, type WorkEvent, type World } from '../types';

// Hafta içi gün 3 bölüm: Sabah 06–08, İş 08–17, 17 sonrası.
// Saati olan iş saatine göre; saatsiz iş sürüklendiği bölümde; hiç bilgi yoksa İş dünyası İş'e, diğerleri 17 sonrası'na.
// Gün kartlarında her dünyanın sakin bir rengi var (sol çizgi + hafif zemin). İş kendi rengini korur.
const WORLD_COLORS: Record<string, string> = {
  'İş': '#C8913E',
  Ev: '#5F8A68',
  Aile: '#B0607A',
  'Bold Union': '#5D6FA6',
  Seyahat: '#3D8A8C',
  Spor: '#7C9A3C',
  Araba: '#86705C',
  'Alışveriş': '#B5563A',
  Uygulamalar: '#8A6BA8',
  Stil: '#A2705A',
  Instagram: '#B0527F'
};
const SPARE = ['#5F8A68', '#B0607A', '#5D6FA6', '#3D8A8C', '#8A6BA8', '#7C9A3C'];
const worldColor = (area: string | null | undefined) => {
  if (!area) return null;
  if (WORLD_COLORS[area]) return WORLD_COLORS[area];
  let h = 0;
  for (const ch of area) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length];
};

const PARTS: { id: DayPart; name: string; range: string }[] = [
  { id: 'morning', name: 'Sabah', range: '06–08' },
  { id: 'work', name: 'İş', range: '08–17' },
  { id: 'evening', name: '17 sonrası', range: '' }
];
const hourPart = (tm: string): DayPart => { const h = Number(tm.slice(0, 2)); return h < 8 ? 'morning' : h < 17 ? 'work' : 'evening'; };
const partOf = (t: Task): DayPart => (t.time_of_day ? hourPart(t.time_of_day) : t.day_part || (t.area === 'İş' ? 'work' : 'evening'));
const isWeekday = (day: string) => (parse(day).getDay() + 6) % 7 < 5;
const tkey = (t: Task) => t.time_of_day || '99';
const byOrder = (a: Task, b: Task) =>
  Number(!!a.done_at) - Number(!!b.done_at) || (a.day_order ?? 1e12) - (b.day_order ?? 1e12) || tkey(a).localeCompare(tkey(b)) || a.created_at.localeCompare(b.created_at);
const pointY = (e: Event) => ('touches' in e ? ((e as TouchEvent).touches[0] || (e as TouchEvent).changedTouches[0])?.clientY ?? 0 : (e as PointerEvent).clientY);
type DropAt = { id: string; after: boolean } | null;

// Haftalık Planlama: 7 gün yan yana (dünyaya bırakma sol menüde), altta Inbox / Onay bekleyenler / Claude önerileri / Planlanacaklar (dünyalarda Plan'a atılanlar).
// Kart sürüklenir ya da dokunup seçilir, sonra güne veya dünyaya dokunulur. Çift tık görev penceresini açar.

const hm = (s: string) => new Date(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });



type Pick = { id: string; title: string } | null;

// Davetlilerde bu kişiler varsa toplantı kırmızı.
const VIP = ['asuman durukan', 'ayça uraloğlu', 'ayca uraloglu'];
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ');
const isVip = (e: WorkEvent) => { const a = norm(e.attendees || ''); return VIP.some((v) => a.includes(v)); };

// Toplantı satırı: işaretlemek için dokun. Masaüstünde sürükleyip çöpe bırak; telefonda uzun bas ve sürükle ya da çöp düğmesi.
function MeetPick({ e, on, onPick, onHide, onToTask }: { e: WorkEvent; on: boolean; onPick: (e: WorkEvent) => void; onHide: (e: WorkEvent) => void; onToTask: (e: WorkEvent) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: 'ev:' + evKey(e), data: { ev: e } });
  return (
    <div ref={setNodeRef} className={'pmeet-row' + (isDragging ? ' is-dragging' : '')}>
      <button {...listeners} {...attributes} type="button" className={'pmeet-pick' + (on ? ' is-on' : '') + (isVip(e) ? ' is-vip' : '')} aria-pressed={on} title={[e.title, e.attendees].filter(Boolean).join('\n')} onClick={() => onPick(e)}>
        <span className="pmeet-box">{on && <Icon name="check" size={12} />}</span>
        <span className="pc-time">{e.all_day ? 'Gün' : hm(e.starts_at)}</span>
        <span className="pmeet-t">{e.title}</span>
      </button>
      <button type="button" className="pmeet-hide" aria-label="Görev olarak ekle" title="Görev olarak ekle (toplantı yerinde kalır)" onClick={() => onToTask(e)}><Icon name="plus" size={13} /></button>
      <button type="button" className="pmeet-hide" aria-label="Katılmayacağım, gizle" title="Katılmayacağım, gizle" onClick={() => onHide(e)}><Icon name="trash" size={13} /></button>
    </div>
  );
}

function MeetChip({ e }: { e: WorkEvent }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: 'ev:' + evKey(e), data: { ev: e } });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={'pmeet' + (isVip(e) ? ' is-vip' : '') + (isDragging ? ' is-dragging' : '')} title={[e.title, e.attendees].filter(Boolean).join('\n')}>
      <span className="pc-time">{e.all_day ? 'Gün' : hm(e.starts_at)}</span>
      <span className="ellipsis">{e.title}</span>
    </div>
  );
}

// Çöp: toplantı sürüklenirken ekranın altında belirir. Bırakılan toplantı bir daha görünmez (Gizlenenler'den geri alınır).
function Trash({ show }: { show: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'trash' });
  return (
    <div ref={setNodeRef} className={'ptrash' + (show ? ' is-on' : '') + (isOver ? ' is-over' : '')} aria-hidden={!show}>
      <Icon name="trash" size={18} /> Katılmayacağım, buraya bırak
    </div>
  );
}

// Yeni iş kutusu: yaz, Enter. Görev → Planlanacaklar. Etkinlik → seçilen güne, saat aralığı ya da tüm gün; Google Takvim'e de gider.
export type NewEv = { title: string; day: string; start: string | null; end: string | null; allDay: boolean };
function NewBox({ onAdd, onAddEv, defDay }: { onAdd: (title: string) => void; onAddEv: (e: NewEv) => void; defDay: string }) {
  const [v, setV] = useState('');
  const [ev, setEv] = useState(false);
  const [day, setDay] = useState(defDay);
  const [st, setSt] = useState('');
  const [en, setEn] = useState('');
  const [allDay, setAllDay] = useState(false);
  useEffect(() => setDay(defDay), [defDay]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = v.trim();
    if (!t) return;
    if (!ev) onAdd(t);
    else {
      const whole = allDay || !st;
      onAddEv({ title: t, day: day || defDay, start: whole ? null : st, end: whole ? null : en && en > st ? en : plusHour(st), allDay: whole });
      setSt(''); setEn('');
    }
    setV('');
  };
  return (
    <div className="pnewbox">
      <form className="pnewbox-add" onSubmit={submit}>
        <div className="pkind" role="group" aria-label="Tür">
          <button type="button" className={'pkind-b' + (!ev ? ' is-on' : '')} aria-pressed={!ev} onClick={() => setEv(false)}>Görev</button>
          <button type="button" className={'pkind-b' + (ev ? ' is-on' : '')} aria-pressed={ev} onClick={() => setEv(true)}><Icon name="week" size={13} /> Etkinlik</button>
        </div>
        <input className="field" value={v} onChange={(e) => setV(e.target.value)} placeholder={ev ? 'Etkinlik adı (ör. Diş hekimi)' : 'Yeni iş yaz, Enter ile ekle'} aria-label={ev ? 'Yeni etkinlik' : 'Yeni iş ekle'} enterKeyHint="done" />
        <button type="submit" className="btn btn-primary pbtn-sm" disabled={!v.trim()}><Icon name="plus" size={15} /> Ekle</button>
      </form>
      {ev && (
        <div className="pnewev">
          <label>Gün <input type="date" className="field" value={day} onChange={(e) => setDay(e.target.value)} /></label>
          <label className="pnewev-ad"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Tüm gün</label>
          {!allDay && (
            <>
              <label>Başla <input type="time" className="field" value={st} onChange={(e) => { setSt(e.target.value); if (e.target.value && (!en || en <= e.target.value)) setEn(plusHour(e.target.value)); }} /></label>
              <label>Bitir <input type="time" className="field" value={en} onChange={(e) => setEn(e.target.value)} /></label>
            </>
          )}
          <small className="muted">Telefonundaki Google Takvim'e de düşer (en geç 2 saatte).</small>
        </div>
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
      className={'pweekstrip' + (isOver ? ' is-over' : '') + (picking ? ' is-pickable' : '')}
      onClick={(e) => { if (picking && !(e.target as HTMLElement).closest('.pc')) onTap(); }}
    >
      <div className="pweekstrip-h"><b>Bu hafta bir ara</b><small>gün belli değil</small></div>
      <div className="pweekstrip-list">
        {tasks.map(render)}
        <div className="pdrop">{picking ? 'Buraya dokun' : 'Buraya sürükle'}</div>
      </div>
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
  dropAt,
  children
}: {
  task: Task;
  kind: 'day' | 'mini' | 'card';
  dropAt?: DropAt;
  picked: boolean;
  onPick: (t: Task) => void;
  onEdit: (t: Task, title: string | null) => void;
  editing: boolean;
  onOpen?: (t: Task) => void;
  children?: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: editing });
  // Gün kartları kendi aralarında sıralanır: üstüne bırakılan kart önüne/arkasına girer.
  const drop = useDroppable({ id: 'card:' + task.id, disabled: kind !== 'day' });
  const [val, setVal] = useState(task.title);
  const lastTap = useRef(0);
  useEffect(() => setVal(task.title), [task.title, editing]);
  const cls =
    'pc pc-' + kind +
    (task.recurrence_id ? ' is-rout' : '') +
    (isEvent(task) ? ' is-ev' : '') +
    (task.done_at ? ' is-done' : '') +
    (picked ? ' is-picked' : '') +
    (isDragging ? ' is-ghost' : '') +
    (dropAt?.id === task.id ? (dropAt.after ? ' is-drop-after' : ' is-drop-before') : '');
  const wc = kind === 'day' ? worldColor(task.area) : null;
  const other = !!wc && task.area !== 'İş';
  return (
    <div
      ref={(n) => { setNodeRef(n); drop.setNodeRef(n); }}
      className={cls + (other ? ' is-world' : '')}
      style={wc ? ({ '--wc': wc } as React.CSSProperties) : undefined}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button,input')) return;
        // Çift tık / çift dokunuş: görev penceresi (Tamamla, hatırlat, saat…). Tek: seç.
        const now = Date.now();
        const dbl = e.detail === 2 || now - lastTap.current < 350;
        lastTap.current = dbl ? 0 : now;
        if (dbl) return onOpen ? onOpen(task) : onEdit(task, null);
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
            {isEvent(task)
              ? <span className="pc-time pc-evt"><Icon name="week" size={11} /> {evLabel(task)} </span>
              : task.time_of_day && <span className="pc-time">{shortTime(task.time_of_day)} </span>}
            {task.recurrence_id && <span className="pc-rout"><Icon name="repeat" size={12} label="Rutin" /> </span>}
            {label(task)}
            {other && <span className="pc-wd">{task.area}</span>}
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

// Hafta içi gün bölümü: bırakma/dokunma yeri
function PartBox({ day, part, picking, onTap, empty, children }: { day: string; part: (typeof PARTS)[number]; picking: boolean; onTap: (day: string, part: DayPart) => void; empty: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `part:${day}:${part.id}` });
  return (
    <div
      ref={setNodeRef}
      className={'ppart ppart-' + part.id + (isOver ? ' is-over' : '') + (picking ? ' is-pickable' : '')}
      onClick={(e) => {
        if (!picking || (e.target as HTMLElement).closest('.pc,button')) return;
        e.stopPropagation();
        onTap(day, part.id);
      }}
    >
      <div className="ppart-h">{part.name}{part.range && <small>{part.range}</small>}</div>
      {children}
      {empty && <div className="ppart-empty">{picking ? 'Buraya dokun' : 'Boş'}</div>}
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
  onHideEv,
  onEvToTask,
  picking,
  onTap,
  onTapPart,
  render,
  wx
}: {
  day: string;
  onTapPart: (day: string, part: DayPart) => void;
  idx: number;
  wx?: DayWeather;
  events: WorkEvent[];
  tasks: Task[];
  picks: Set<string>;
  onPickEv: (e: WorkEvent) => void;
  onHideEv: (e: WorkEvent) => void;
  onEvToTask: (e: WorkEvent) => void;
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
        {wx && (
          <span className="pday-wx" title={`İstanbul: ${describeCode(wx.code)}, en yüksek ${wx.max}°, en düşük ${wx.min}°`}>
            <span aria-hidden="true">{weatherEmoji(wx.code)}</span> {wx.max}°<small>/{wx.min}°</small>
          </span>
        )}
      </div>
      {isWeekday(day) ? (
        PARTS.map((p) => {
          const list = tasks.filter((t) => partOf(t) === p.id);
          const work = p.id === 'work';
          return (
            <PartBox key={p.id} day={day} part={p} picking={picking} onTap={onTapPart} empty={list.length === 0 && !(work && events.length)}>
              {work && events.length > 0 && (
                <button type="button" className={'pwork' + (openWork ? ' is-open' : '')} aria-expanded={openWork} onClick={() => setOpenWork((v) => !v)}>
                  <b>{events.length} toplantı</b>
                  {going.length > 0 && <span>{going.length} giriyorum</span>}
                  {vip > 0 && <span className="pwork-vip">{vip} önemli</span>}
                </button>
              )}
              {work && openWork && (
                <div className="pwork-list">
                  <p className="pwork-hint">Gireceklerini işaretle. Gitmeyeceğini çöpe sürükle.</p>
                  {events.map((e) => <MeetPick key={e.id} e={e} on={picks.has(evKey(e))} onPick={onPickEv} onHide={onHideEv} onToTask={onEvToTask} />)}
                </div>
              )}
              {work && !openWork && going.map((e) => <MeetChip key={e.id} e={e} />)}
              {list.map(render)}
            </PartBox>
          );
        })
      ) : (
        <>
        {events.length > 0 && (
          <button type="button" className={'pwork' + (openWork ? ' is-open' : '')} aria-expanded={openWork} onClick={() => setOpenWork((v) => !v)}>
            <b>İş 08–17</b>
            <span>{events.length} toplantı{going.length > 0 && ` · ${going.length} giriyorum`}</span>
            {vip > 0 && <span className="pwork-vip">{vip} önemli</span>}
          </button>
        )}
        {openWork && (
          <div className="pwork-list">
            <p className="pwork-hint">Gireceklerini işaretle. Gitmeyeceğini çöpe sürükle.</p>
            {events.map((e) => <MeetPick key={e.id} e={e} on={picks.has(evKey(e))} onPick={onPickEv} onHide={onHideEv} onToTask={onEvToTask} />)}
          </div>
        )}
        {!openWork && going.map((e) => <MeetChip key={e.id} e={e} />)}
        <div className="plbl">Yapılacaklar</div>
        {tasks.map(render)}
          <div className="pdrop">{picking ? 'Buraya dokun' : 'Buraya sürükle'}</div>
        </>
      )}
    </div>
  );
}

// Sol menüde Dünya altındaki dünyalar: Planla'dan kartı buraya bırak (ya da seçip dokun)
function SideWorld({ name, count, picking, onClick }: { name: string; count: number; picking: boolean; onClick: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'world:' + name });
  return (
    <button ref={setNodeRef} type="button" className={'gsub-b pside-w' + (isOver ? ' is-over' : '') + (picking ? ' is-pickable' : '')} onClick={onClick}>
      <span className="ellipsis">{name}</span>{count > 0 && <small>{count}</small>}
    </button>
  );
}

// Planla yan bölümü (sol menüde, telefonda sayfanın altında): başlık + liste. Kapanabilir olanlar başlığa dokununca açılır.
// Kapalıyken de başlığın üstüne iş bırakılabilir (ya da seçili işle başlığa dokunulur).
function PlanSec({ id, title, n, open, onToggle, picking, onTap, grow, action, children }: {
  id: string; title: string; n: number; open: boolean; onToggle?: () => void; picking?: boolean; onTap?: () => void; grow?: boolean; action?: React.ReactNode; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !onTap });
  const tapHead = () => (picking && onTap ? onTap() : onToggle?.());
  return (
    <section ref={setNodeRef} className={'psec' + (grow ? ' psec-grow' : '') + (open ? ' is-open' : '') + (isOver ? ' is-over' : '') + (picking && onTap ? ' is-pickable' : '')}>
      <div className="psec-h">
        <button type="button" className="psec-hb" aria-expanded={onToggle ? open : undefined} onClick={tapHead}>
          {onToggle && <Icon name={open ? 'down' : 'right'} size={13} />}
          <span>{title}</span>
          <small className="psec-n">{n}</small>
        </button>
        {open && action}
      </div>
      {open && <div className="psec-list">{children}</div>}
    </section>
  );
}

export function Hafta({ onOpen, onGoWorld }: { onOpen: (t: Task) => void; onGoWorld: (w: World) => void }) {
  const { wide, slot, planSlot } = useSide();
  const { tasks, events, hiddenEvents, hideEvent, unhideEvent, worlds, update, add, claudeOff, classifying, settings } = useStore();
  const t0 = today();
  const thisWeek = mondayOf(t0);
  const home = planWeekStart();
  const [start, setStart] = useState(home);
  const [wx, setWx] = useState<Record<string, DayWeather>>({});
  useEffect(() => {
    let live = true;
    fetchDaily(settings.weather_lat, settings.weather_lon).then((w) => live && setWx(w));
    return () => { live = false; };
  }, [settings.weather_lat, settings.weather_lon]);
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
  const [dragEv, setDragEv] = useState<WorkEvent | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const hideEv = (e: WorkEvent) => {
    hideEvent(e);
    say(`Gizlendi: ${e.title}`);
  };
  const [picked, setPicked] = useState<Pick>(null);
  // Seçili işe gün seçerken saat de seçilebilir (pickbar'daki Saat kutusu)
  const [pickTime, setPickTime] = useState('');
  useEffect(() => {
    const t = picked ? tasks.find((x) => x.id === picked.id) : null;
    setPickTime(t?.time_of_day ? t.time_of_day.slice(0, 5) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.id]);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastT = useRef<number>();
  // Telefonda hafta yatay kayar: açılışta bugünün sütununu göster.
  const weekRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = weekRef.current;
    const col = box?.querySelector<HTMLElement>('.pday.is-today');
    if (box && col && box.scrollWidth > box.clientWidth) box.scrollLeft = col.offsetLeft - box.offsetLeft - 8;
  }, [start]);
  // Gün sütunları ekranın altına kadar uzar: haftanın sayfadaki yerini ölç (üstteki kutular değişince de)
  useEffect(() => {
    const box = weekRef.current;
    if (!box) return;
    const set = () => box.style.setProperty('--wtop', Math.round(box.getBoundingClientRect().top + window.scrollY) + 'px');
    set();
    const ro = new ResizeObserver(set);
    ro.observe(document.body);
    window.addEventListener('resize', set);
    return () => { ro.disconnect(); window.removeEventListener('resize', set); };
  }, []);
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
  // Planlanacaklar: Plan'a atılmış (dünyadan, Inbox'tan ya da yeni iş kutusundan), henüz güne yerleşmemiş işler.
  // Inbox'takiler ve Claude'un onay bekleyenleri burada değil, Inbox ekranında.
  const toPlan = open.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !t.plan_week && !inInbox(t) && (t.w_plan || !t.area));
  // Bir gün: bir ara planlanacaklar (someday). Sol menüde kapalı durur, dokununca açılır.
  const someday = open.filter((t) => t.bucket === 'someday' && !t.project_id && !t.scheduled_date && !inInbox(t));
  const [openSome, setOpenSome] = useState(false);
  // Gecikenler: geçmiş güne planlanıp yapılmamış işler. Güne sürükle (ya da dokun-seç) ile yeniden planlanır.
  const late = lateTasks(tasks);
  const [openLate, setOpenLate] = useState(false);
  const [openClaude, setOpenClaude] = useState(false);
  const worldPool = (w: string) => open.filter((t) => t.area === w && !t.needs_review && ((t.bucket === 'plan' && !t.scheduled_date) || (t.bucket === 'someday' && !t.project_id)));
  const weekEvents = days.map((d) => eventsOn(events, d));
  const suggested = (brief?.suggestions || [])
    .map((s) => ({ ...s, task: open.find((t) => t.id === s.task_id && !t.scheduled_date) }))
    .filter((s): s is typeof s & { task: Task } => !!s.task && s.day >= t0);
  const dayTasks = (d: string) =>
    tasks
      .filter((t) => t.bucket === 'plan' && t.scheduled_date === d)
      .sort(byOrder);

  const find = (id: string) => tasks.find((t) => t.id === id);

  // time verilirse işin saati de yazılır; saat Planla'daki bölümü ve Google Takvim'i belirler.
  const toDay = (id: string, day: string, time?: string | null) => {
    const t = find(id);
    if (!t) return;
    update(id, { bucket: 'plan', scheduled_date: day, plan_week: null, w_plan: false, needs_review: false, w_inbox: false, day_part: null, day_order: null, ...(time !== undefined ? { time_of_day: time } : {}) });
    setPicked(null);
    say(`${DAY_LONG[(parse(day).getDay() + 6) % 7]}${time ? ' ' + time : ''} gününe eklendi`);
  };
  // Güne / bölüme yerleştir; targetId verilirse o kartın önüne (after: arkasına). Bölümdeki sıra 10, 20, 30… diye kaydedilir.
  const placeAt = (id: string, day: string, part: DayPart | null, targetId: string | null, after = false) => {
    const t = find(id);
    if (!t) return;
    const list = dayTasks(day).filter((x) => x.id !== id && (!part || partOf(x) === part));
    let i = targetId ? list.findIndex((x) => x.id === targetId) : -1;
    i = i < 0 ? list.length : i + (after ? 1 : 0);
    list.splice(i, 0, t);
    const moved = t.scheduled_date !== day || t.bucket !== 'plan';
    // Başka bölüme geçen işin saati o bölüme uymuyorsa saat kalkar (bölüm saati belirler).
    const dropTime = !!part && !!t.time_of_day && hourPart(t.time_of_day) !== part && !isEvent(t);
    const patch: Partial<Task> = {
      ...(moved ? { bucket: 'plan' as const, scheduled_date: day, plan_week: null, w_plan: false, needs_review: false, w_inbox: false } : {}),
      day_part: part,
      ...(dropTime ? { time_of_day: null } : {})
    };
    list.forEach((x, n) => {
      const o = (n + 1) * 10;
      if (x.id === id) update(id, { ...patch, day_order: o });
      else if (x.day_order !== o) update(x.id, { day_order: o });
    });
    setPicked(null);
    const pn = part ? PARTS.find((p) => p.id === part)!.name : '';
    if (dropTime) say(`${pn} bölümüne taşındı, saati kaldırıldı`);
    else if (moved) say(`${DAY_LONG[(parse(day).getDay() + 6) % 7]}${pn ? ' · ' + pn : ''} eklendi`);
    else if (part && partOf(t) !== part) say(`${pn} bölümüne taşındı`);
  };
  // Kartın üstüne bırakma: imleç kartın alt yarısındaysa arkasına
  const [dropAt, setDropAt] = useState<DropAt>(null);
  // Sürüklerken imlecin/parmağın gerçek yeri (dnd-kit'in delta'sı etkinleşme noktasından sayıyor)
  const lastY = useRef<number | null>(null);
  useEffect(() => {
    const p = (e: PointerEvent) => { lastY.current = e.clientY; };
    const t = (e: TouchEvent) => { if (e.touches[0]) lastY.current = e.touches[0].clientY; };
    window.addEventListener('pointermove', p, { passive: true });
    window.addEventListener('touchmove', t, { passive: true });
    return () => { window.removeEventListener('pointermove', p); window.removeEventListener('touchmove', t); };
  }, []);
  const dropSpot = (ev: { activatorEvent: Event; delta: { y: number }; over: { id: string | number; rect: { top: number; height: number } } | null; active: { id: string | number } }): DropAt => {
    const o = ev.over ? String(ev.over.id) : '';
    if (!o.startsWith('card:') || String(ev.active.id).startsWith('ev:')) return null;
    const id = o.slice(5);
    if (id === String(ev.active.id)) return null;
    const r = ev.over!.rect;
    const y = lastY.current ?? pointY(ev.activatorEvent) + ev.delta.y;
    return { id, after: y > r.top + r.height / 2 };
  };
  const placeOnCard = (id: string, spot: NonNullable<DropAt>) => {
    const target = find(spot.id);
    if (!target?.scheduled_date) return;
    const day = target.scheduled_date;
    placeAt(id, day, isWeekday(day) ? partOf(target) : null, target.id, spot.after);
  };

  const toWeek = (id: string) => {
    const t = find(id);
    if (!t) return;
    update(id, { bucket: 'plan', scheduled_date: null, time_of_day: null, plan_week: start, needs_review: false, w_inbox: false });
    setPicked(null);
    say('Bu haftaya eklendi, gün belli değil');
  };
  const addNew = async (title: string) => {
    const t = await add({ title, bucket: 'plan', scheduled_date: null, w_plan: true });
    if (t) say('Planlanacaklara eklendi');
  };
  const addEvent = async (n: NewEv) => {
    const t = await add({ title: n.title, bucket: 'plan', scheduled_date: n.day, kind: 'event', time_of_day: n.start, end_time: n.end, all_day: n.allDay });
    if (t) say(`${DAY_LONG[(parse(n.day).getDay() + 6) % 7]} ${n.allDay ? 'tüm gün' : n.start} etkinlik eklendi`);
  };
  // İş toplantısından görev: toplantı yerinde kalır, aynı gün ve saate görev eklenir.
  const evToTask = async (e: WorkEvent) => {
    const d = new Date(e.starts_at);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const t = await add({ title: e.title, bucket: 'plan', scheduled_date: day, area: 'İş', time_of_day: e.all_day ? null : hm(e.starts_at) });
    if (t) say('Görev olarak eklendi');
  };
  const toWorld = (id: string, w: string) => {
    const t = find(id);
    if (!t) return;
    // Dünyaya bırakılan iş dünyanın görev listesinde görünür (çekmeceye/someday'e saklanmaz).
    update(id, { area: w, bucket: 'plan', scheduled_date: null, needs_review: false, w_inbox: false });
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

  const toPlanBox = (id: string) => {
    const t = find(id);
    if (!t || (t.bucket === 'plan' && t.w_plan && !t.scheduled_date && !t.plan_week)) return setPicked(null);
    update(id, { bucket: 'plan', scheduled_date: null, plan_week: null, w_plan: true, needs_review: false, w_inbox: false, day_part: null, day_order: null });
    setPicked(null);
    say('Planlanacaklara eklendi');
  };
  // Bir gün (someday): saat/gün silinir; dünyasında da "Bir gün" altında görünür.
  const toSomeday = (id: string) => {
    const t = find(id);
    if (!t || t.bucket === 'someday') return setPicked(null);
    update(id, { bucket: 'someday', scheduled_date: null, time_of_day: null, plan_week: null, w_plan: false, needs_review: false, w_inbox: false, day_part: null, day_order: null });
    setPicked(null);
    say('Bir gün listesine atıldı');
  };

  const onDragEnd = (ev: DragEndEvent) => {
    setDropAt(null);
    setDragging(null);
    setDragEv(null);
    const id = String(ev.active.id);
    const over = ev.over ? String(ev.over.id) : null;
    if (!over) return;
    if (id.startsWith('ev:')) {
      const e = ev.active.data.current?.ev as WorkEvent | undefined;
      if (over === 'trash' && e) hideEv(e);
      return;
    }
    if (over.startsWith('card:')) {
      const spot = dropSpot(ev);
      if (spot) placeOnCard(id, spot);
    } else if (over.startsWith('part:')) {
      const [, day, part] = over.split(':');
      placeAt(id, day, part as DayPart, null);
    } else if (over.startsWith('day:')) {
      const d = over.slice(4);
      if (find(id)?.scheduled_date !== d) toDay(id, d);
    }
    else if (over === 'week') toWeek(id);
    else if (over.startsWith('world:')) toWorld(id, over.slice(6));
    else if (over === 'panel:plan') toPlanBox(id);
    else if (over === 'panel:someday') toSomeday(id);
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
      dropAt={kind === 'day' ? dropAt : null}
      onPick={(x) => {
        // Bir kart seçiliyken başka gün kartına dokun: seçili kart onun önüne girer (telefonda sıralama yolu)
        if (kind === 'day' && picked && picked.id !== x.id) return placeOnCard(picked.id, { id: x.id, after: false });
        onPick(x);
      }}
      onEdit={onEdit}
      editing={editId === t.id}
      onOpen={(x) => { setPicked(null); onOpen(x); }}
    >
      {kind === 'day' && !t.recurrence_id && !t.done_at && (
        <button type="button" className="pc-back" aria-label="Günden çıkar" title="Günden çıkar" onClick={() => toInbox(t.id)}>
          <Icon name="close" size={13} />
        </button>
      )}
      {extra}
    </Card>
  );

  // Planla yan bölümü: Planlanacaklar (aşağı kayar) · Bir gün (kapalı) · Claude önerileri (kapalı)
  const planSide = (
    <div className={wide ? 'pside-plan' : 'pside-plan pside-plan-m'}>
      <PlanSec id="panel:plan" title="Planlanacaklar" n={toPlan.length} open grow picking={!!picked} onTap={() => picked && toPlanBox(picked.id)}>
        {toPlan.length === 0 && <div className="pempty">{wide ? 'Planlanacak iş yok. Yukarıdan yeni iş yaz ya da bir kartı buraya sürükle.' : 'Planlanacak iş yok.'}</div>}
        {toPlan.map((t) => card(t, 'mini', t.area ? <span className="pc-wd pc-wd-s">{t.area}</span> : undefined))}
      </PlanSec>
      <PlanSec id="panel:someday" title="Bir gün" n={someday.length} open={openSome} onToggle={() => setOpenSome((v) => !v)} picking={!!picked} onTap={() => picked && toSomeday(picked.id)}>
        {someday.length === 0 && <div className="pempty">Boş. Bir ara yapılacakları buraya sürükle.</div>}
        {someday.map((t) => card(t, 'mini', t.area ? <span className="pc-wd pc-wd-s">{t.area}</span> : undefined))}
      </PlanSec>
      <PlanSec id="sec:late" title="Gecikenler" n={late.length} open={openLate} onToggle={() => setOpenLate((v) => !v)}>
        {late.length === 0 && <div className="pempty">Geciken iş yok.</div>}
        {late.map((t) => card(t, 'mini', (
          <span className="pc-wd pc-wd-s pc-late">{parse(t.scheduled_date!).getDate()} {MONTHS[parse(t.scheduled_date!).getMonth()].slice(0, 3)}{t.area ? ' · ' + t.area : ''}</span>
        )))}
      </PlanSec>
      <PlanSec id="sec:claude" title="Claude önerileri" n={suggested.length} open={openClaude} onToggle={() => setOpenClaude((v) => !v)}
        action={suggested.length > 1 ? (
              <button type="button" className="ppanel-act" onClick={() => { suggested.forEach((s) => update(s.task.id, { bucket: 'plan', scheduled_date: s.day, needs_review: false })); say(`${suggested.length} iş haftaya yerleşti`); }}>Hepsini yerleştir</button>
            ) : undefined}>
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
      </PlanSec>
    </div>
  );

  return (
    <section className="screen screen-wide plan">
      <header className="plan-top">
        <h1 className="h1">Haftalık Planlama</h1>
        <div className="row-gap">
          {hiddenEvents.length > 0 && (
            <button type="button" className="icon-btn phidden-top" aria-expanded={showHidden} aria-label={`Gizlenen toplantılar (${hiddenEvents.length})`} title={`Gizlenen toplantılar (${hiddenEvents.length})`} onClick={() => setShowHidden((v) => !v)}>
              <Icon name="trash" size={15} /><small>{hiddenEvents.length}</small>
            </button>
          )}
          <ZoomCtl />
          <button type="button" className="icon-btn" aria-label="Önceki hafta" onClick={() => setStart(addDays(start, -7))}><Icon name="left" /></button>
          <b className="plan-range">{range}</b>
          <button type="button" className="icon-btn" aria-label="Sonraki hafta" onClick={() => setStart(addDays(start, 7))}><Icon name="right" /></button>
          {start !== thisWeek && <button type="button" className="text-btn" onClick={() => setStart(thisWeek)}>Bu hafta</button>}
          {home !== thisWeek && start !== home && <button type="button" className="text-btn" onClick={() => setStart(home)}>Gelecek hafta</button>}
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
          const id = String(ev.active.id);
          if (id.startsWith('ev:')) return setDragEv((ev.active.data.current?.ev as WorkEvent) || null);
          setDragging(find(id) || null);
        }}
        onDragMove={(ev) => {
          const sp = dropSpot(ev);
          setDropAt((p) => (p?.id === sp?.id && p?.after === sp?.after ? p : sp));
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => { setDropAt(null); setDragging(null); setDragEv(null); }}
      >
        <NewBox onAdd={addNew} onAddEv={addEvent} defDay={start <= t0 && t0 <= end ? t0 : start} />
        <WeekCol tasks={weekly} picking={!!picked} onTap={() => picked && toWeek(picked.id)} render={(t) => card(t, 'mini')} />
        {showHidden && hiddenEvents.length > 0 && (
          <div className="phidden">
            <div className="phidden-h"><b>Gizlenen toplantılar</b><button type="button" className="btn btn-ghost pbtn-sm" onClick={() => setShowHidden(false)}>Kapat</button></div>
            {hiddenEvents.map((h) => (
              <div key={h.ev_key} className="phidden-row">
                <span className="pc-time">{h.starts_at ? `${new Date(h.starts_at).getDate()} ${MONTHS[new Date(h.starts_at).getMonth()].slice(0, 3)} ${hm(h.starts_at)}` : ''}</span>
                <span className="ellipsis">{h.title}</span>
                <button type="button" className="btn btn-ghost pbtn-sm" onClick={() => { unhideEvent(h.ev_key); say('Geri geldi'); }}>Geri al</button>
              </div>
            ))}
          </div>
        )}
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
                onHideEv={hideEv}
                onEvToTask={evToTask}
                picking={!!picked}
                onTap={(day) => picked && toDay(picked.id, day, pickTime || null)}
                onTapPart={(day, part) => picked && (pickTime ? toDay(picked.id, day, pickTime) : placeAt(picked.id, day, part, null))}
                render={(t) => card(t, 'day')}
                wx={wx[d]}
              />
            ))}
          </div>
        </div>

        {!wide && planSide}

        {wide && planSlot && createPortal(planSide, planSlot)}
        {wide && slot && createPortal(
          <div className="gsub pside">
            {worlds.map((w) => (
              <SideWorld key={w.id} name={w.name} count={worldPool(w.name).length} picking={!!picked} onClick={() => (picked ? toWorld(picked.id, w.name) : onGoWorld(w))} />
            ))}
          </div>,
          slot
        )}
        <Trash show={!!dragEv} />
        <DragOverlay>{dragging ? <div className="pc pc-lifted"><span className="pc-title">{dragging.title}</span></div> : dragEv ? <div className={'pmeet pc-lifted' + (isVip(dragEv) ? ' is-vip' : '')}><span className="pc-time">{dragEv.all_day ? 'Gün' : hm(dragEv.starts_at)}</span><span className="ellipsis">{dragEv.title}</span></div> : null}</DragOverlay>
      </DndContext>

      {picked && wide && (
        <div className="pickbar" role="status">
          <span className="ellipsis">“{picked.title}” seçildi. Şimdi bir güne, bölüme, bir kartın üstüne, soldaki dünyaya ya da Planlanacaklar / Bir gün başlığına dokun.</span>
          <label className="pickbar-time">Saat <input type="time" value={pickTime} onChange={(e) => setPickTime(e.target.value)} aria-label="Saat" /></label>
          <button type="button" className="pickbar-open" onClick={() => { const t = find(picked.id); setPicked(null); if (t) onOpen(t); }}>Ayrıntılar · Tamamla</button>
          <button type="button" onClick={() => setPicked(null)}>Vazgeç</button>
        </div>
      )}
      {picked && !wide && (
        // Telefon: seçili iş için gün ve dünya düğmeleri (sol menü yok, aşağıdaki panelden yukarı kaydırmak gerekmesin)
        <div className="pickbar pickbar-m" role="dialog" aria-label="Seçili işi yerleştir">
          <div className="pickbar-top">
            <span className="ellipsis">“{picked.title}”</span>
            <button type="button" className="pickbar-open" onClick={() => { const t = find(picked.id); setPicked(null); if (t) onOpen(t); }}>Ayrıntılar · Tamamla</button>
            <button type="button" onClick={() => setPicked(null)}>Vazgeç</button>
          </div>
          <div className="pickbar-tl">
            <span className="pickbar-l">Güne at</span>
            <label className="pickbar-time">Saat <input type="time" value={pickTime} onChange={(e) => setPickTime(e.target.value)} aria-label="Saat" /></label>
            {pickTime && <button type="button" className="pickbar-clr" onClick={() => setPickTime('')}>Saatsiz</button>}
          </div>
          <div className="pickbar-days">
            {days.map((d, i) => (
              <button key={d} type="button" className={'pickbar-day' + (d === t0 ? ' is-today' : '')} onClick={() => toDay(picked.id, d, pickTime || null)}>
                <b>{DAY_SHORT[i]}</b><small>{parse(d).getDate()}</small>
              </button>
            ))}
          </div>
          <div className="pickbar-row">
            <button type="button" className="pickbar-w" onClick={() => toWeek(picked.id)}>Bu hafta bir ara</button>
            <button type="button" className="pickbar-w" onClick={() => toPlanBox(picked.id)}>Planla</button>
            <button type="button" className="pickbar-w" onClick={() => toSomeday(picked.id)}>Bir gün</button>
          </div>
          <select className="pickbar-sel" value="" aria-label="Dünyaya at" onChange={(e) => e.target.value && toWorld(picked.id, e.target.value)}>
            <option value="">Dünyaya at…</option>
            {worlds.map((w) => <option key={w.id} value={w.name}>{w.name}</option>)}
          </select>
          <span className="pickbar-hint">Ya da yukarıda bir bölüme / kartın önüne dokun.</span>
        </div>
      )}
      {toast && <div className="ptoast" role="status">{toast}</div>}
    </section>
  );
}
