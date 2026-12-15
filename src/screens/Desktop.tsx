import { useEffect, useRef, useState } from 'react';
import { eventsOn, label, useStore } from '../store';
import { longDate, today } from '../dates';
import { DayNav } from '../components/DayNav';
import { ZoomCtl } from '../components/Zoom';
import { WeatherChip } from '../components/WeatherChip';
import { SplitCapture, WeekList } from '../components/WeekList';
import { Icon } from '../components/Icon';
import { buildTask } from '../capture';
import { dayList, dayTitle, hm, isFollow, isWork, missAlert, nextEvent, nowHM, shortDay, untilText, WORK } from '../today';
import { evLabel, isEvent, type Task, type WorkEvent } from '../types';
import { useDndMonitor, useDraggable, useDroppable, type DragMoveEvent, type DragOverEvent } from '@dnd-kit/core';
import { useSide } from '../side';
import { WorldPick, useMoveWorld } from '../components/WorldPick';
import { ModeButtons, ModeHint, modeClass, useModeTap, type TapMode } from '../components/TaskModes';
import { QuickNote } from '../components/QuickNote';

// İş bilgisayarında yanda açık duran Bugün masası:
// üstte sıradaki toplantı + kaçırma uyarısı + hızlı yakala (Ctrl K), solda saat şeridi,
// ortada İş | Diğer dünyalar görevleri, sağda Takip edilenler + Bu haftaki işler.
// Hızlı giriş ikiye bölünür: sol yarı Inbox'a, sağ yarı doğrudan bugüne (İş / Diğer).

const START_H = 8;
const END_H = 21;
const PX = 46; // bir saatin yüksekliği

function useMinute() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((x) => x + 1), 60000);
    return () => window.clearInterval(t);
  }, []);
}

function Timeline({ events, tasks, isToday }: { events: WorkEvent[]; tasks: Task[]; isToday: boolean }) {
  const mins = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const top = (m: number) => ((m - START_H * 60) / 60) * PX;
  const nowM = isToday ? mins(new Date()) : -1;
  const timed = tasks.filter((t) => t.time_of_day && !isWork(t));
  const allDay = events.filter((e) => e.all_day);
  return (
    <>
      {allDay.map((e) => <div key={e.id} className="bev-allday">{e.title}</div>)}
      <div className="btl" style={{ height: (END_H - START_H) * PX }}>
        {Array.from({ length: END_H - START_H + 1 }, (_, i) => (
          <div key={i} className="btl-hr" style={{ top: i * PX }}><span>{String(START_H + i).padStart(2, '0')}:00</span></div>
        ))}
        {events.filter((e) => !e.all_day).map((e) => {
          const s = mins(new Date(e.starts_at));
          const en = e.ends_at ? mins(new Date(e.ends_at)) : s + 30;
          if (en <= START_H * 60 || s >= END_H * 60) return null;
          return (
            <div
              key={e.id}
              className={'bev bev-work' + (en < nowM ? ' is-past' : '')}
              style={{ top: top(Math.max(s, START_H * 60)), height: Math.max(22, ((en - s) / 60) * PX - 2) }}
              title={[e.title, e.attendees].filter(Boolean).join('\n')}
            >
              <b>{e.title}</b>
              <small>{hm(e.starts_at)}{e.ends_at ? '–' + hm(e.ends_at) : ''}</small>
            </div>
          );
        })}
        {timed.map((t) => {
          const [h, m] = t.time_of_day!.split(':').map(Number);
          const s = h * 60 + m;
          if (s < START_H * 60 || s >= END_H * 60) return null;
          return (
            <div key={t.id} className={'bev bev-life' + (t.done_at ? ' is-past' : '')} style={{ top: top(s), height: 24 }}>
              <b>{t.time_of_day!.slice(0, 5)} {label(t)}</b>
            </div>
          );
        })}
        {isToday && nowM >= START_H * 60 && nowM <= END_H * 60 && <div className="btl-now" style={{ top: top(nowM) }} title={'Şimdi ' + nowHM()} />}
      </div>
    </>
  );
}

type DropAt = { id: string; after: boolean } | null;

function BTask({ t, onOpen, tap, dropAt }: { t: Task; onOpen: (t: Task) => void; tap: (t: Task) => boolean; dropAt: DropAt }) {
  const { toggleDone } = useStore();
  const { attributes, listeners, setNodeRef: dragRef, transform, isDragging } = useDraggable({ id: 'bt:' + t.id, data: { task: t } });
  // Kart aynı zamanda bırakma yeri: üstüne bırakılınca sıra değişir (ya da öbür sütuna o sıraya geçer).
  const { setNodeRef: dropRef } = useDroppable({ id: 'btd:' + t.id, data: { task: t }, disabled: isDragging });
  const setNodeRef = (el: HTMLElement | null) => { dragRef(el); dropRef(el); };
  const mark = dropAt && dropAt.id === t.id && !isDragging ? (dropAt.after ? ' drop-after' : ' drop-before') : '';
  const fol = isFollow(t);
  const late = !t.done_at && !fol && !!t.scheduled_date && t.scheduled_date < today();
  const soon = !t.done_at && !fol && !isWork(t) && t.time_of_day && t.time_of_day.slice(0, 5) >= nowHM() && t.time_of_day.slice(0, 5) <= addMin(nowHM(), 120);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      title="Tutup sürükle: listede yukarı/aşağı sırala ya da öbür sütuna at (İş ↔ diğer dünya)"
      className={'btask' + (isEvent(t) ? ' is-ev' : '') + (t.done_at ? ' is-done' : '') + modeClass(t) + (soon ? ' is-hot' : '') + (isDragging ? ' is-dragging' : '') + mark}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 30, position: 'relative' } : undefined}
    >
      {isEvent(t) ? (
        <span className="ev-mark" title="Takvim etkinliği" aria-label="Takvim etkinliği"><Icon name="week" size={15} /></span>
      ) : (
      <button type="button" className="checkbox" aria-pressed={!!t.done_at || fol} aria-label={t.done_at ? 'Geri al' : fol ? 'Takip ediliyor: dokun, tamamen kapat' : 'Tamamlandı'} onClick={() => toggleDone(t)} title={fol ? 'Takip ediliyor. Cevap gelince turuncu tike dokun: tamamen kapanır' : undefined}>
        {(t.done_at || fol) && <Icon name="check" size={14} />}
      </button>
      )}
      <button type="button" className="btask-body" onClick={() => !tap(t) && onOpen(t)} title={t.claude_title ? t.title : undefined}>
        <span className="btask-title">{label(t)}</span>
        {(t.time_of_day || isEvent(t) || (t.area && !isWork(t)) || late || t.recurrence_id) && (
          <span className="btask-meta">
            {isEvent(t) ? <b className="mono">{evLabel(t)}</b> : t.time_of_day && <b className="mono">{t.time_of_day.slice(0, 5)}</b>}
            {t.area && !isWork(t) && <span className="bchip bchip-life">{t.area}</span>}
            {t.recurrence_id && <Icon name="repeat" size={12} label="Rutin" />}
            {late && <span className="bchip bchip-late">gecikti</span>}
          </span>
        )}
      </button>
    </div>
  );
}

function addMin(hmS: string, n: number): string {
  const [h, m] = hmS.split(':').map(Number);
  const x = h * 60 + m + n;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}

function AddRow({ work, day }: { work: boolean; day: string }) {
  const { add } = useStore();
  const [v, setV] = useState('');
  return (
    <form
      className="baddrow"
      onSubmit={async (e) => {
        e.preventDefault();
        const t = buildTask(v, 'today');
        if (!t) return;
        setV('');
        await add({ ...t, scheduled_date: day, area: work ? WORK : null });
      }}
    >
      <input className="baddrow-in" placeholder={work ? '+ İş görevi ekle' : '+ Kişisel görev ekle'} value={v} onChange={(e) => setV(e.target.value)} aria-label={work ? 'İş görevi ekle' : 'Kişisel görev ekle'} />
    </form>
  );
}

// Sütun: üstüne görev bırakılınca dünyası değişir.
function DropCol({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} className={'bcol' + (isOver ? ' is-over' : '')}>{children}</div>;
}

export function DesktopToday({ onOpen }: { onOpen: (t: Task) => void }) {
  useMinute();
  const { tasks, events } = useStore();
  const { drag } = useSide();
  const move = useMoveWorld();
  const { update } = useStore();
  const [pick, setPick] = useState<Task | null>(null);
  const t0 = today();
  // Gezilen gün (oklarla önceki/sonraki güne geçilir)
  const [day, setDay] = useState(t0);
  const isToday = day === t0;
  const todayEvents = eventsOn(events, day);
  const list = dayList(tasks, day);
  const work = list.filter(isWork);
  const life = list.filter((t) => !isWork(t));

  // Sürüklerken kartın üstüne mi altına mı bırakılacağı (ince çizgi gösterilir)
  const [dropAt, setDropAt] = useState<DropAt>(null);
  const calcDrop = (e: DragMoveEvent | DragOverEvent): DropAt => {
    const over = e.over;
    const a = e.active.rect.current.translated;
    if (!over || !a || !String(over.id).startsWith('btd:')) return null;
    const id = String(over.id).slice(4);
    if ('bt:' + id === e.active.id) return null;
    return { id, after: a.top + a.height / 2 > over.rect.top + over.rect.height / 2 };
  };
  useDndMonitor({
    onDragMove: (e) => {
      const d = calcDrop(e);
      setDropAt((p) => (p?.id === d?.id && p?.after === d?.after ? p : d));
    },
    onDragEnd: () => setDropAt(null),
    onDragCancel: () => setDropAt(null)
  });

  // Sütun içinde sıralama: listeyi yeniden diz, sırayı day_order'a 10'ar arayla yaz (Planla ile aynı alan).
  const reorder = (t: Task, col: Task[], targetId: string | null, after: boolean) => {
    const rest = col.filter((x) => x.id !== t.id);
    let i = targetId ? rest.findIndex((x) => x.id === targetId) : -1;
    i = i < 0 ? rest.length : i + (after ? 1 : 0);
    rest.splice(i, 0, t);
    rest.forEach((x, n) => {
      const o = (n + 1) * 10;
      if (x.day_order !== o) void update(x.id, { day_order: o });
    });
  };

  // Kartın üstüne bırakılırsa: aynı sütundaysa sıra değişir; öbür sütundaysa dünya değişir ve o sıraya girer.
  // Sütunun boş yerine bırakılırsa: İş'e → dünya İş olur; Diğer'e → hangi dünya olduğu sorulur.
  const ref = useRef({ work, life });
  ref.current = { work, life };
  useEffect(() => {
    drag.current = {
      end: (e) => {
        const t = e.active.data.current?.task as Task | undefined;
        const to = e.over?.id ? String(e.over.id) : '';
        if (!t || !to) return;
        const { work, life } = ref.current;
        if (to.startsWith('btd:')) {
          const target = e.over!.data.current?.task as Task | undefined;
          if (!target || target.id === t.id) return;
          const a = e.active.rect.current.translated;
          const after = !!a && a.top + a.height / 2 > e.over!.rect.top + e.over!.rect.height / 2;
          const toWork = isWork(target);
          if (toWork === isWork(t)) return reorder(t, toWork ? work : life, target.id, after);
          if (toWork) {
            void move(t, WORK);
            return reorder(t, work, target.id, after);
          }
          reorder(t, life, target.id, after);
          return setPick(t);
        }
        if (to === 'bcol:work' && !isWork(t)) void move(t, WORK);
        if (to === 'bcol:life' && (isWork(t) || !t.area)) setPick(t);
      }
    };
    return () => { drag.current = {}; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, move, update]);
  const open = list.filter((t) => !t.done_at && !isFollow(t)).length;
  const next = isToday ? nextEvent(events) : null;
  const miss = isToday ? missAlert(tasks) : null;
  const capRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<TapMode>(null);
  const tap = useModeTap(mode);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        capRef.current?.focus();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <div className={'bdesk' + (mode ? ' is-moding' : '')}>
      <header className="btop">
        <div className="bdate">
          <DayNav day={day} setDay={setDay}>
            <h1 className="h1">{isToday ? longDate(t0) : `${dayTitle(day)} · ${shortDay(day)}`}</h1>
          </DayNav>
          {isToday && <WeatherChip />}
        </div>
        {next && (
          <div className="bnext">
            <span className="bdot" />
            <span>
              {next.live ? 'Şu an: ' : 'Sıradaki: '}<b className="mono">{hm(next.ev.starts_at)}</b> {next.ev.title}
              {!next.live && <> · <b>{untilText(next.mins)}</b></>}
            </span>
          </div>
        )}
        {miss && (
          <button type="button" className="balert" onClick={() => onOpen(miss)} title="Diğer dünyalardan saati yaklaşan">
            <Icon name="flag" size={15} /> <span>Kaçırma: <b className="mono">{miss.time_of_day!.slice(0, 5)}</b> {label(miss)}</span>
          </button>
        )}
        <ModeButtons mode={mode} setMode={setMode} />
        <ZoomCtl />
      </header>
      <ModeHint mode={mode} onDone={() => setMode(null)} />

      <SplitCapture day={day} inputRef={capRef} />
      <QuickNote compact />

      <div className="bgrid">
        <section className="bpanel" aria-label="Bugünün takvimi">
          <h2 className="bpanel-h">Takvim <span className="bpanel-n">{todayEvents.length} toplantı</span></h2>
          <div className="blegend"><span><i className="bsw bsw-work" /> İş toplantıları</span><span><i className="bsw bsw-life" /> Dünyalar</span></div>
          <Timeline events={todayEvents} tasks={list} isToday={isToday} />
        </section>

        <section className="bpanel" aria-label="Bugünün görevleri">
          <h2 className="bpanel-h">{isToday ? 'Bugün' : dayTitle(day)} yapılacaklar <span className="bpanel-n">{open} açık</span></h2>
          <div className="bcols">
            <DropCol id="bcol:work">
              <h3 className="bcol-h"><i className="bsw bsw-work" /> İş</h3>
              {work.length === 0 && <p className="muted small">İş görevi yok.</p>}
              {work.map((t) => <BTask key={t.id} t={t} onOpen={onOpen} tap={tap} dropAt={dropAt} />)}
              <AddRow work day={day} />
            </DropCol>
            <DropCol id="bcol:life">
              <h3 className="bcol-h"><i className="bsw bsw-life" /> Diğer dünyalar</h3>
              {life.length === 0 && <p className="muted small">{isToday ? 'Bugün' : 'Bu gün'} başka dünyadan iş yok.</p>}
              {life.map((t) => <BTask key={t.id} t={t} onOpen={onOpen} tap={tap} dropAt={dropAt} />)}
              <AddRow work={false} day={day} />
            </DropCol>
          </div>
        </section>

        <div className="bside">
          <WeekList onOpen={onOpen} day={day} tap={tap} />
        </div>
      </div>
      {pick && <WorldPick task={pick} onlyLife onClose={() => setPick(null)} />}

    </div>
  );
}
