import { useEffect, useRef, useState } from 'react';
import { eventsOn, label, useStore } from '../store';
import { longDate, today } from '../dates';
import { DayNav } from '../components/DayNav';
import { ZoomCtl } from '../components/Zoom';
import { WeatherChip } from '../components/WeatherChip';
import { Notebook } from '../components/Notebook';
import { Icon } from '../components/Icon';
import { buildTask } from '../capture';
import { dayList, dayTitle, hm, isFollow, isWork, missAlert, nextDays, nextEvent, nowHM, shortDay, untilText, WORK } from '../today';
import type { Task, WorkEvent } from '../types';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { useSide } from '../side';
import { WorldPick, useMoveWorld } from '../components/WorldPick';
import { FollowList, ModeButtons, ModeHint, modeClass, useModeTap, type TapMode } from '../components/TaskModes';

// İş bilgisayarında yanda açık duran Bugün masası:
// üstte sıradaki toplantı + kaçırma uyarısı + hızlı yakala (Ctrl K), solda saat şeridi,
// ortada İş | Diğer dünyalar görevleri, sağda günlük not defteri, altta sonraki 3 gün.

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

function BTask({ t, onOpen, tap }: { t: Task; onOpen: (t: Task) => void; tap: (t: Task) => boolean }) {
  const { toggleDone } = useStore();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: 'bt:' + t.id, data: { task: t } });
  const fol = isFollow(t);
  const late = !t.done_at && !fol && !!t.scheduled_date && t.scheduled_date < today();
  const soon = !t.done_at && !fol && !isWork(t) && t.time_of_day && t.time_of_day.slice(0, 5) >= nowHM() && t.time_of_day.slice(0, 5) <= addMin(nowHM(), 120);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      title="Tutup öbür sütuna sürükleyerek İş ↔ diğer dünya değiştir"
      className={'btask' + (t.done_at ? ' is-done' : '') + modeClass(t) + (soon ? ' is-hot' : '') + (isDragging ? ' is-dragging' : '')}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 30, position: 'relative' } : undefined}
    >
      <button type="button" className="checkbox" aria-pressed={!!t.done_at || fol} aria-label={t.done_at ? 'Geri al' : fol ? 'Takip ediliyor: dokun, tamamen kapat' : 'Tamamlandı'} onClick={() => toggleDone(t)} title={fol ? 'Takip ediliyor. Cevap gelince turuncu tike dokun: tamamen kapanır' : undefined}>
        {(t.done_at || fol) && <Icon name="check" size={14} />}
      </button>
      <button type="button" className="btask-body" onClick={() => !tap(t) && onOpen(t)} title={t.claude_title ? t.title : undefined}>
        <span className="btask-title">{label(t)}</span>
        {(t.time_of_day || (t.area && !isWork(t)) || late || t.recurrence_id) && (
          <span className="btask-meta">
            {t.time_of_day && <b className="mono">{t.time_of_day.slice(0, 5)}</b>}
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
  const { tasks, events, add } = useStore();
  const { drag } = useSide();
  const move = useMoveWorld();
  const [pick, setPick] = useState<Task | null>(null);

  // İş ↔ Diğer dünyalar: İş'e bırakılırsa dünya İş olur; Diğer'e bırakılırsa hangi dünya olduğu sorulur.
  useEffect(() => {
    drag.current = {
      end: (e) => {
        const t = e.active.data.current?.task as Task | undefined;
        const to = e.over?.id;
        if (!t || !to) return;
        if (to === 'bcol:work' && !isWork(t)) void move(t, WORK);
        if (to === 'bcol:life' && (isWork(t) || !t.area)) setPick(t);
      }
    };
    return () => { drag.current = {}; };
  }, [drag, move]);
  const t0 = today();
  // Gezilen gün (oklarla önceki/sonraki güne geçilir)
  const [day, setDay] = useState(t0);
  const isToday = day === t0;
  const todayEvents = eventsOn(events, day);
  const list = dayList(tasks, day);
  const work = list.filter(isWork);
  const life = list.filter((t) => !isWork(t));
  const open = list.filter((t) => !t.done_at && !isFollow(t)).length;
  const next = isToday ? nextEvent(events) : null;
  const miss = isToday ? missAlert(tasks) : null;
  const days = nextDays(tasks, events, 3, day);
  const [cap, setCap] = useState('');
  const [flash, setFlash] = useState(false);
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

  const capture = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = buildTask(cap, null);
    if (!t) return;
    setCap('');
    await add(t);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 1800);
  };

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

      <form className="bcapture" onSubmit={capture} autoComplete="off">
        <input
          ref={capRef}
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          placeholder="Aklına geleni yaz, Enter ile Inbox'a gitsin… (#bugün #yarın #hafta da olur)"
          aria-label="Hızlı yakala"
        />
        <kbd>Ctrl K</kbd>
        <button className="btn btn-primary" disabled={!cap.trim()}>{flash ? 'Gitti' : "Inbox'a at"}</button>
      </form>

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
              {work.map((t) => <BTask key={t.id} t={t} onOpen={onOpen} tap={tap} />)}
              <AddRow work day={day} />
            </DropCol>
            <DropCol id="bcol:life">
              <h3 className="bcol-h"><i className="bsw bsw-life" /> Diğer dünyalar</h3>
              {life.length === 0 && <p className="muted small">{isToday ? 'Bugün' : 'Bu gün'} başka dünyadan iş yok.</p>}
              {life.map((t) => <BTask key={t.id} t={t} onOpen={onOpen} tap={tap} />)}
              <AddRow work={false} day={day} />
            </DropCol>
          </div>
        </section>

        <div className="bside">
          <Notebook day={day} />
          {isToday && <FollowList />}
        </div>
      </div>
      {pick && <WorldPick task={pick} onlyLife onClose={() => setPick(null)} />}

      <section className="bdays" aria-label="Sonraki günler">
        {days.map(({ day, items }) => (
          <div key={day} className="bday">
            <h3 className="bday-h">{dayTitle(day)} <small>{shortDay(day)}</small></h3>
            {items.length === 0 && <p className="muted small">Boş gün</p>}
            {items.slice(0, 7).map((it) => (
              <div key={it.key} className="bday-i">
                <span className="mono bday-t">{it.time || '—'}</span>
                <span className="ellipsis">{it.title}</span>
                <span className={'bchip ' + (it.work ? 'bchip-work' : 'bchip-life')}>{it.meet ? 'Toplantı' : it.work ? 'İş' : 'Dünya'}</span>
              </div>
            ))}
            {items.length > 7 && <p className="muted small">+{items.length - 7} daha</p>}
          </div>
        ))}
      </section>
    </div>
  );
}
