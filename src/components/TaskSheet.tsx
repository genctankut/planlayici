import { useEffect, useState } from 'react';
import type { Bucket, Task } from '../types';
import { useStore } from '../store';
import { addDays, today, DAY_SHORT } from '../dates';
import { weeklyRule } from '../recurrence';
import { Icon } from './Icon';
import { firstUrl, LinkChip } from './LinkChip';
import { supabase } from '../supabase';

type Dest = 'today' | 'tomorrow' | 'pool' | 'waiting' | 'someday' | 'inbox';

function currentDest(t: Task): Dest | null {
  if (t.bucket === 'waiting') return 'waiting';
  if (t.bucket === 'someday') return 'someday';
  if (t.bucket === 'inbox') return 'inbox';
  if (!t.scheduled_date) return 'pool';
  if (t.scheduled_date <= today()) return 'today';
  if (t.scheduled_date === addDays(today(), 1)) return 'tomorrow';
  return null;
}

export function destPatch(d: Dest, t?: Task): Partial<Task> {
  return { ...destPatch0(d, t), w_inbox: false };
}
function destPatch0(d: Dest, t?: Task): Partial<Task> {
  const keepWait = t?.bucket === 'waiting' ? t.waiting_since : today();
  switch (d) {
    case 'today': return { bucket: 'plan', scheduled_date: today() };
    case 'tomorrow': return { bucket: 'plan', scheduled_date: addDays(today(), 1) };
    case 'pool': return { bucket: 'plan', scheduled_date: null };
    case 'waiting': return { bucket: 'waiting', scheduled_date: null, waiting_since: keepWait };
    case 'someday': return { bucket: 'someday', scheduled_date: null };
    case 'inbox': return { bucket: 'inbox' as Bucket, scheduled_date: null };
  }
}

const DESTS: [Dest, string][] = [
  ['today', 'Bugün'],
  ['tomorrow', 'Yarın'],
  ['pool', 'Bu hafta'],
  ['waiting', 'Bekler'],
  ['someday', 'Someday'],
  ['inbox', 'Inbox']
];

export function TaskSheet({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { update, remove, addRecurrence, worlds } = useStore();
  const [title, setTitle] = useState('');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [showRepeat, setShowRepeat] = useState(false);

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setRepeatDays([]);
      setShowRepeat(false);
    }
  }, [task]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    if (task) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, onClose]);

  if (!task) return null;
  const dest = currentDest(task);

  const saveTitle = () => {
    const v = title.trim();
    if (v && v !== task.title) update(task.id, { title: v });
  };

  return (
    <div className="sheet-backdrop" onClick={() => { saveTitle(); onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="İşi düzenle" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <label htmlFor="sheet-title" className="label">İş</label>
          <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => { saveTitle(); onClose(); }}>
            <Icon name="close" />
          </button>
        </div>
        <textarea id="sheet-title" className="field" rows={2} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
        {(task.link || firstUrl(task.title)) && (
          <LinkChip url={(task.link || firstUrl(task.title))!} />
        )}

        {task.claude_note && (
          <div className="claude-note"><Icon name="spark" size={14} /> <span>{task.claude_note}</span></div>
        )}
        {task.claude_title && task.claude_title !== task.title && (
          <button type="button" className="text-btn" onClick={() => { setTitle(task.claude_title!); update(task.id, { title: task.claude_title!, claude_title: null }); }}>
            Claude'un başlığını kullan: “{task.claude_title}”
          </button>
        )}

        <div className="label">Nereye?</div>
        <div className="chips">
          {DESTS.map(([d, l]) => (
            <button key={d} type="button" className={'pill' + (dest === d ? ' is-on' : '')} onClick={() => update(task.id, destPatch(d, task))}>
              {l}
            </button>
          ))}
        </div>

        {task.bucket === 'plan' && (
          <label className="row-field">
            <span className="label">Gün</span>
            <input type="date" className="field" value={task.scheduled_date || ''} onChange={(e) => update(task.id, { scheduled_date: e.target.value || null })} />
          </label>
        )}

        {task.bucket === 'waiting' && (
          <label className="row-field">
            <span className="label">Kimden / neyi bekliyorum</span>
            <input className="field" defaultValue={task.waiting_on || ''} onBlur={(e) => update(task.id, { waiting_on: e.target.value || null })} />
          </label>
        )}

        <div className="label">Dünya</div>
        <div className="chips">
          {worlds.map(({ name: a }) => (
            <button key={a} type="button" className={'pill pill-sm' + (task.area === a ? ' is-on' : '')} onClick={() => update(task.id, { area: task.area === a ? null : a })}>
              {a}
            </button>
          ))}
        </div>

        {!task.recurrence_id && (
          <div className="repeat-box">
            {!showRepeat ? (
              <button type="button" className="text-btn" onClick={() => setShowRepeat(true)}>
                <Icon name="repeat" size={16} /> Tekrarlayan yap
              </button>
            ) : (
              <>
                <div className="label">Hangi günler tekrarlasın?</div>
                <div className="chips">
                  {DAY_SHORT.map((d, i) => (
                    <button key={d} type="button" className={'pill pill-sm' + (repeatDays.includes(i) ? ' is-on' : '')}
                      onClick={() => setRepeatDays((r) => (r.includes(i) ? r.filter((x) => x !== i) : [...r, i]))}>
                      {d}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-primary" disabled={!repeatDays.length}
                  onClick={async () => {
                    await addRecurrence({ title: task.title, area: task.area, rrule: weeklyRule(repeatDays), time_of_day: task.time_of_day });
                    await remove(task.id);
                    onClose();
                  }}>
                  Tekrarı kaydet
                </button>
              </>
            )}
          </div>
        )}

        {worlds.some((w) => w.name === task.area) && (
          <button type="button" className="text-btn" onClick={async () => {
            // Görev değil de saklanacak bir bilgiyse: dünyanın Notlar bölümüne not olur.
            const w = worlds.find((x) => x.name === task.area)!;
            const url = task.link || firstUrl(task.title);
            const t = title.trim() || task.title;
            const head = task.claude_title || t;
            const body = [head !== t ? t : '', task.claude_note, task.notes].filter(Boolean).join('\n\n') || null;
            const { error } = await supabase.from('plan_pages').insert({ world_id: w.id, title: head.slice(0, 120), kind: url ? 'link' : 'note', module: url ? 'link' : 'note', url, body });
            if (!error) { await remove(task.id); onClose(); }
          }}>
            Nota çevir ({task.area} › Notlar)
          </button>
        )}

        <button type="button" className="btn btn-ghost danger" onClick={() => { remove(task.id); onClose(); }}>
          <Icon name="trash" size={16} /> Sil
        </button>
      </div>
    </div>
  );
}
