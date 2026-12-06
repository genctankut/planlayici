import type { Task } from '../types';
import { Icon } from './Icon';
import { firstUrl } from './LinkChip';
import { useStore } from '../store';
import { shortTime, today } from '../dates';

export function TaskRow({ task, onOpen, showDate, hideArea }: { task: Task; onOpen: (t: Task) => void; showDate?: boolean; hideArea?: boolean }) {
  const { toggleDone } = useStore();
  const done = !!task.done_at;
  const overdue = !done && task.scheduled_date && task.scheduled_date < today();
  const meta = [
    task.time_of_day ? shortTime(task.time_of_day) : null,
    hideArea ? null : task.area,
    overdue ? 'gecikti' : null,
    showDate && task.scheduled_date ? task.scheduled_date.slice(8, 10) + '.' + task.scheduled_date.slice(5, 7) : null
  ].filter(Boolean);
  return (
    <div className={'task' + (done ? ' is-done' : '')}>
      <button
        type="button"
        className="checkbox"
        aria-pressed={done}
        aria-label={done ? 'Geri al' : 'Tamamlandı'}
        onClick={() => toggleDone(task)}
      >
        {done && <Icon name="check" size={14} />}
      </button>
      <button type="button" className="task-body" onClick={() => onOpen(task)}>
        <span className="task-title">{task.title}</span>
        {(meta.length > 0 || task.recurrence_id) && (
          <span className={'task-meta' + (overdue ? ' is-late' : '')}>
            {meta.join(' · ')}
            {task.recurrence_id && <Icon name="repeat" size={13} label="Tekrarlayan" />}
          </span>
        )}
      </button>
      {(task.link || firstUrl(task.title)) && (
        <a className="icon-btn" href={(task.link || firstUrl(task.title))!} target="_blank" rel="noreferrer" aria-label="Linki aç" title="Linki aç"><Icon name="link" size={16} /></a>
      )}
    </div>
  );
}

export function WaitChip({ since }: { since: string | null }) {
  if (!since) return null;
  const d = Math.max(0, Math.round((new Date(today()).getTime() - new Date(since).getTime()) / 86400000));
  const tone = d >= 7 ? 'hot' : d >= 3 ? 'warm' : 'cool';
  return <span className={'chip chip-' + tone}>{d === 0 ? 'bugün' : `${d} gün`}</span>;
}
