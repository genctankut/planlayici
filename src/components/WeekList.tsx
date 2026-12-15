import { useState } from 'react';
import type { Task } from '../types';
import { label, useStore } from '../store';
import { addDays, mondayOf, today } from '../dates';
import { buildTask } from '../capture';
import { dayTitle, isWork, shortDay, WORK } from '../today';
import { FollowList, modeClass } from './TaskModes';
import { Icon } from './Icon';

// Bu haftaki işler: yarından haftanın sonuna (Pazar) kadar planlı işler tek listede.
// Pazar günü bakılıyorsa gelecek haftanın tamamı. Takip edilenler en üstte.
export function weekRange(from = today()): [string, string] {
  let end = addDays(mondayOf(from), 6);
  if (end <= from) end = addDays(end, 7);
  return [addDays(from, 1), end];
}

export function weekTasks(tasks: Task[], from = today()): Task[] {
  const [a, b] = weekRange(from);
  return tasks
    .filter((t) => t.bucket === 'plan' && !t.done_at && !!t.scheduled_date && t.scheduled_date >= a && t.scheduled_date <= b)
    .sort(
      (x, y) =>
        x.scheduled_date!.localeCompare(y.scheduled_date!) ||
        (x.time_of_day || '99').localeCompare(y.time_of_day || '99')
    );
}

// "Bu hafta bir ara": Planla'da haftaya konmuş ama günü belli olmayan işler (bu hafta ve listenin kapsadığı hafta).
export function someWeekTasks(tasks: Task[], from = today()): Task[] {
  const weeks = new Set([mondayOf(from), mondayOf(weekRange(from)[1])]);
  return tasks.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !!t.plan_week && weeks.has(t.plan_week) && (!t.done_at || t.done_at.slice(0, 10) === today()));
}

export function WeekList({ onOpen, day, tap }: { onOpen: (t: Task) => void; day?: string; tap?: (t: Task) => boolean }) {
  const { tasks, toggleDone } = useStore();
  const from = day || today();
  const list = weekTasks(tasks, from);
  const some = someWeekTasks(tasks, from);
  let last = '';
  return (
    <div className="bweek-wrap">
      {from === today() && <FollowList className="bweek-follow" />}
      <section className="bpanel bweek" aria-label="Bu haftaki işler">
        <h2 className="bpanel-h">Bu haftaki işler <span className="bpanel-n">{list.length}</span></h2>
        {list.length === 0 && <p className="muted small">Hafta sonuna kadar planlı iş yok.</p>}
        <div className="bweek-list">
          {list.map((t) => {
            const head = t.scheduled_date !== last;
            last = t.scheduled_date!;
            return (
              <div key={t.id} style={{ display: 'contents' }}>
                {head && <h3 className="bweek-d">{dayTitle(t.scheduled_date!)} <small>{shortDay(t.scheduled_date!)}</small></h3>}
                <button type="button" className={'bweek-i' + modeClass(t)} onClick={() => !(tap && tap(t)) && onOpen(t)}>
                  <span className="mono bweek-t">{t.time_of_day ? t.time_of_day.slice(0, 5) : '—'}</span>
                  <span className="ellipsis">{label(t)}</span>
                  <span className={'bchip ' + (isWork(t) ? 'bchip-work' : 'bchip-life')}>{t.area || 'Dünya'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>
      <section className="bpanel bweek bsome" aria-label="Bu hafta bir ara">
        <h2 className="bpanel-h">Bu hafta bir ara <span className="bpanel-n">{some.filter((t) => !t.done_at).length}</span></h2>
        {some.length === 0 && <p className="muted small">Günü belli olmayan iş yok.</p>}
        <div className="bweek-list">
          {some.map((t) => (
            <div key={t.id} className={'bsome-i' + (t.done_at ? ' is-done' : '')}>
              <button type="button" className={'checkbox' + (t.done_at ? ' is-on' : '')} aria-pressed={!!t.done_at} aria-label={t.done_at ? 'Geri al' : 'Tamamlandı'} onClick={() => toggleDone(t)}>
                {t.done_at && <Icon name="check" size={14} />}
              </button>
              <button type="button" className={'bweek-i' + modeClass(t)} onClick={() => !(tap && tap(t)) && onOpen(t)}>
                <span className="ellipsis">{label(t)}</span>
                <span className={'bchip ' + (isWork(t) ? 'bchip-work' : 'bchip-life')}>{t.area || 'Dünya'}</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// İş saatinde (hafta içi 08–17) yazılan büyük ihtimalle iştir; değilse diğer dünyalar.
export const guessWork = (d = new Date()) => d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() >= 8 && d.getHours() < 17;

// İkiye bölünmüş hızlı giriş: sol yarı Inbox'a, sağ yarı doğrudan bugüne (İş ya da Diğer).
export function SplitCapture({ day, inputRef }: { day: string; inputRef?: React.Ref<HTMLInputElement> }) {
  const { add } = useStore();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [work, setWork] = useState(guessWork());
  const [flash, setFlash] = useState<string | null>(null);
  const isToday = day === today();
  const say = (m: string) => { setFlash(m); window.setTimeout(() => setFlash(null), 1800); };

  const toInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = buildTask(a, null);
    if (!t) return;
    setA('');
    await add(t);
    say(t.bucket === 'inbox' ? "Inbox'a gitti" : 'Kaydedildi');
  };
  const toToday = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = buildTask(b, 'today');
    if (!t) return;
    setB('');
    await add({ ...t, scheduled_date: day, area: work ? WORK : null });
    say((isToday ? 'Bugüne' : 'O güne') + (work ? ' · İş' : ' · Diğer') + ' eklendi');
  };

  return (
    <div className="bsplit">
      <form className="bcapture bsplit-in" onSubmit={toInbox} autoComplete="off">
        <Icon name="drawer" size={16} />
        <input ref={inputRef} value={a} onChange={(e) => setA(e.target.value)} placeholder="Inbox'a at… (Enter)" aria-label="Inbox'a at" />
        <kbd>Ctrl K</kbd>
        <button className="btn btn-primary" disabled={!a.trim()}>Inbox</button>
      </form>
      <form className="bcapture bsplit-today" onSubmit={toToday} autoComplete="off">
        <Icon name="sun" size={16} />
        <input value={b} onChange={(e) => setB(e.target.value)} placeholder={(isToday ? 'Bugüne' : 'Bu güne') + ' hızlı ekle… (Enter)'} aria-label="Bugüne ekle" />
        <div className="bsplit-seg" role="group" aria-label="Dünya">
          <button type="button" className={work ? 'is-on' : ''} aria-pressed={work} onClick={() => setWork(true)}>İş</button>
          <button type="button" className={!work ? 'is-on' : ''} aria-pressed={!work} onClick={() => setWork(false)}>Diğer</button>
        </div>
        <button className="btn btn-primary" disabled={!b.trim()}>{isToday ? 'Bugün' : 'Ekle'}</button>
      </form>
      {flash && <div className="bsplit-ok" role="status">{flash}</div>}
    </div>
  );
}
