import { eventsOn, todayTasks, useStore } from '../store';
import { EventRow } from '../components/EventRow';
import { longDate, today } from '../dates';
import { TaskRow, WaitChip } from '../components/TaskRow';
import { WeatherChip } from '../components/WeatherChip';
import type { Task } from '../types';

export function Bugun({ onOpen, onDrawer }: { onOpen: (t: Task) => void; onDrawer: () => void }) {
  const { tasks, events, loading } = useStore();
  const todayEvents = eventsOn(events, today());
  const list = todayTasks(tasks).sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));
  const done = list.filter((t) => t.done_at).length;
  const waiting = tasks.filter((t) => t.bucket === 'waiting' && !t.done_at).sort((a, b) => (a.waiting_since || '').localeCompare(b.waiting_since || ''));
  const someday = tasks.filter((t) => t.bucket === 'someday' && !t.done_at).length;
  const inbox = tasks.filter((t) => t.bucket === 'inbox' && !t.done_at);

  return (
    <section className="screen">
      <header className="screen-head row-between">
        <div>
          <div className="eyebrow">{longDate(today()).toLocaleUpperCase('tr')}</div>
          <h1 className="h1">Bugün</h1>
        </div>
        <span className="mono muted">{done}/{list.length}</span>
      </header>
      <WeatherChip />

      {todayEvents.length > 0 && (
        <div className="events">
          <div className="events-head">İş takvimi</div>
          {todayEvents.map((e) => <EventRow key={e.id} event={e} />)}
        </div>
      )}

      <div className="list">
        {loading && <p className="muted">Yükleniyor…</p>}
        {!loading && list.length === 0 && <p className="empty">Bugün için iş yok. Hafta ekranından bir şey çekebilirsin.</p>}
        {list.map((t) => <TaskRow key={t.id} task={t} onOpen={onOpen} />)}
      </div>

      {inbox.length > 0 && (
        <div className="card">
          <div className="section-head"><h2 className="h3">Inbox · ayıklanacak</h2><span className="mono muted">{inbox.length}</span></div>
          {inbox.slice(0, 4).map((t) => (
            <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}>
              <span className="ellipsis">{t.title}</span>
            </button>
          ))}
        </div>
      )}

      <div className="card card-sand" id="cekmece">
        <div className="section-head">
          <h2 className="h3">Bekler çekmecesi</h2>
          <button type="button" className="text-btn" onClick={onDrawer}>Tümü ({waiting.length})</button>
        </div>
        {waiting.length === 0 && <p className="muted small">Bekleyen bir şey yok.</p>}
        {waiting.slice(0, 3).map((t) => (
          <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}>
            <span className="ellipsis">{t.title}</span>
            <WaitChip since={t.waiting_since} />
          </button>
        ))}
        <div className="card-foot">
          <span className="muted small">Someday: {someday} fikir</span>
        </div>
      </div>
    </section>
  );
}
