import { useState } from 'react';
import { eventsOn, todayTasks, useStore } from '../store';
import { EventRow } from '../components/EventRow';
import { today } from '../dates';
import { TaskRow, WaitChip } from '../components/TaskRow';
import { WeatherChip } from '../components/WeatherChip';
import { CalendarPanel } from '../components/CalendarPanel';
import { buildTask } from '../capture';
import type { Task } from '../types';

export function DesktopToday({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, events, add } = useStore();
  const todayEvents = eventsOn(events, today());
  const [note, setNote] = useState('');
  const list = todayTasks(tasks).sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));
  const done = list.filter((t) => t.done_at).length;
  const waiting = tasks.filter((t) => t.bucket === 'waiting' && !t.done_at).sort((a, b) => (a.waiting_since || '').localeCompare(b.waiting_since || ''));
  const inbox = tasks.filter((t) => t.bucket === 'inbox' && !t.done_at);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = buildTask(note, null);
    if (!t) return;
    setNote('');
    await add(t);
  };

  return (
    <div className="desk-grid">
      <section className="desk-col">
        <div className="row-between">
          <h1 className="h1 h1-lg">Bugünün işleri</h1>
          <span className="mono muted">{done}/{list.length}</span>
        </div>
        <WeatherChip />
        {todayEvents.length > 0 && (
          <div className="events">
            <div className="events-head">İş takvimi</div>
            {todayEvents.map((e) => <EventRow key={e.id} event={e} />)}
          </div>
        )}
        <div className="list">
          {list.length === 0 && <p className="empty">Bugün için iş yok.</p>}
          {list.map((t) => <TaskRow key={t.id} task={t} onOpen={onOpen} />)}
        </div>
      </section>

      <section className="desk-col">
        <form className="card card-cream" onSubmit={save}>
          <label htmlFor="hizli" className="h3">Hızlı not</label>
          <div className="row-gap">
            <input id="hizli" className="field" placeholder="Aklına geleni yaz, Enter" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn btn-primary" disabled={!note.trim()}>Yakala</button>
          </div>
          <p className="muted small">Inbox'a düşer. İstersen # ile yer ver: #bugün #yarın #hafta #bekler #someday</p>
        </form>

        <div className="card card-sand">
          <div className="section-head"><h2 className="h3">Bekler çekmecesi</h2><span className="mono muted">{waiting.length}</span></div>
          {waiting.length === 0 && <p className="muted small">Bekleyen bir şey yok.</p>}
          {waiting.slice(0, 6).map((t) => (
            <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}>
              <span className="ellipsis">{t.title}</span>
              <WaitChip since={t.waiting_since} />
            </button>
          ))}
        </div>

        {inbox.length > 0 && (
          <div className="card">
            <div className="section-head"><h2 className="h3">Inbox · ayıklanacak</h2><span className="mono muted">{inbox.length}</span></div>
            {inbox.slice(0, 6).map((t) => (
              <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}><span className="ellipsis">{t.title}</span></button>
            ))}
          </div>
        )}
      </section>

      <aside className="desk-col card card-cream calendar-card">
        <h2 className="h3">Takvim</h2>
        <CalendarPanel mode="AGENDA" />
      </aside>
    </div>
  );
}
