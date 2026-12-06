import { useState } from 'react';
import { useStore } from '../store';
import { WaitChip } from '../components/TaskRow';
import { Icon } from '../components/Icon';
import { describe } from '../recurrence';
import { RepeatPick } from '../components/RepeatPick';
import { RoutineTime } from '../components/RoutineTime';
import { DAY_SHORT } from '../dates';
import type { Task } from '../types';

export function Cekmece({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, recurrences, addRecurrence, removeRecurrence } = useStore();
  const waiting = tasks.filter((t) => t.bucket === 'waiting' && !t.done_at).sort((a, b) => (a.waiting_since || '').localeCompare(b.waiting_since || ''));
  const someday = tasks.filter((t) => t.bucket === 'someday' && !t.done_at);
  const inbox = tasks.filter((t) => t.bucket === 'inbox' && !t.done_at);
  const [rTitle, setRTitle] = useState('');
  const [rRule, setRRule] = useState<string | null>(null);
  const [rTime, setRTime] = useState('');

  return (
    <section className="screen">
      <header className="screen-head">
        <div className="eyebrow">ÇEKMECE</div>
        <h1 className="h1">Bekleyenler ve sonrası</h1>
      </header>

      <div className="card card-sand">
        <div className="section-head"><h2 className="h3">Bekler</h2><span className="mono muted">{waiting.length}</span></div>
        {waiting.length === 0 && <p className="muted small">Bekleyen bir şey yok.</p>}
        {waiting.map((t) => (
          <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}>
            <span className="recent-text"><span className="ellipsis">{t.title}</span>{t.waiting_on && <span className="muted small">{t.waiting_on}</span>}</span>
            <WaitChip since={t.waiting_since} />
          </button>
        ))}
      </div>

      {inbox.length > 0 && (
        <div className="card">
          <div className="section-head"><h2 className="h3">Inbox</h2><span className="mono muted">{inbox.length}</span></div>
          {inbox.map((t) => (
            <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}><span className="ellipsis">{t.title}</span></button>
          ))}
        </div>
      )}

      <div className="card">
        <div className="section-head"><h2 className="h3">Someday</h2><span className="mono muted">{someday.length}</span></div>
        {someday.length === 0 && <p className="muted small">Bir gün yapılacaklar buraya.</p>}
        {someday.map((t) => (
          <button key={t.id} type="button" className="mini-row" onClick={() => onOpen(t)}><span className="ellipsis">{t.title}</span></button>
        ))}
      </div>

      <div className="card">
        <div className="section-head"><h2 className="h3">Tekrarlayanlar</h2><span className="mono muted">{recurrences.length}</span></div>
        {recurrences.map((r) => (
          <div key={r.id} className="mini-row">
            <span className="recent-text">
              <span className="ellipsis">{r.title}</span>
              <span className="muted small">{describe(r.rrule)}</span>
            </span>
            <RoutineTime r={r} />
            <button type="button" className="icon-btn" aria-label={`${r.title} tekrarını sil`} onClick={() => removeRecurrence(r.id)}><Icon name="trash" size={16} /></button>
          </div>
        ))}
        <form
          className="repeat-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rTitle.trim() || !rRule) return;
            await addRecurrence({ title: rTitle.trim(), rrule: rRule, area: null, time_of_day: rTime || null });
            setRTitle(''); setRTime('');
          }}
        >
          <label className="label" htmlFor="r-title">Yeni tekrarlayan iş</label>
          <input id="r-title" className="field" placeholder="Örn. Bold koşusu" value={rTitle} onChange={(e) => setRTitle(e.target.value)} />
          <RepeatPick onChange={setRRule} />
          <label className="row-field"><span className="label">Saat (isteğe bağlı)</span>
            <input type="time" className="field" value={rTime} onChange={(e) => setRTime(e.target.value)} />
          </label>
          <button className="btn btn-primary" disabled={!rTitle.trim() || !rRule}>Ekle</button>
        </form>
      </div>
    </section>
  );
}
