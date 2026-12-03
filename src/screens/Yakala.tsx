import { useRef, useState } from 'react';
import { useStore } from '../store';
import { buildTask, type CaptureDest } from '../capture';
import { Icon } from '../components/Icon';
import type { Task } from '../types';

const DESTS: [CaptureDest, string][] = [
  ['today', 'Bugün'],
  ['week', 'Bu hafta'],
  ['waiting', 'Bekler'],
  ['someday', 'Someday'],
  ['inbox', 'Inbox']
];
const LABEL: Record<string, string> = { inbox: 'Inbox', waiting: 'Bekler', someday: 'Someday' };

function where(t: Task): string {
  if (t.bucket !== 'plan') return LABEL[t.bucket];
  return t.scheduled_date ? 'Plan' : 'Bu hafta';
}

export function Yakala({ onOpen }: { onOpen: (t: Task) => void }) {
  const { add, tasks } = useStore();
  const [text, setText] = useState('');
  const [dest, setDest] = useState<CaptureDest | null>(null);
  const [flash, setFlash] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  const save = async () => {
    const t = buildTask(text, dest);
    if (!t) return;
    setText('');
    setDest(null);
    await add(t);
    setFlash(true);
    setTimeout(() => setFlash(false), 1200);
    ref.current?.focus();
  };

  const recent = [...tasks].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);

  return (
    <section className="screen">
      <header className="screen-head">
        <div className="eyebrow">YAKALA</div>
        <h1 className="h1">Aklındakini bırak</h1>
      </header>
      <label htmlFor="yakala" className="label">Not</label>
      <textarea
        id="yakala"
        ref={ref}
        className="field field-lg"
        rows={3}
        placeholder="Örn. Pazar 15:00 Afitap Armada"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
        }}
      />
      <div className="label">Nereye?</div>
      <div className="chips">
        {DESTS.map(([d, l]) => (
          <button key={d} type="button" className={'pill' + (dest === d ? ' is-on' : '')} onClick={() => setDest(dest === d ? null : d)}>
            {l}
          </button>
        ))}
      </div>
      <p className="muted small">Seçmezsen Inbox'a gider, Claude hemen yerine koyar.</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={save} disabled={!text.trim()}>
        <Icon name={flash ? 'check' : 'plus'} size={18} /> {flash ? 'Yakalandı' : 'Yakala'}
      </button>

      <div className="section-head">
        <h2 className="h2">Son yakalananlar</h2>
      </div>
      <ul className="plain-list">
        {recent.map((t) => (
          <li key={t.id}>
            <button type="button" className="recent" onClick={() => onOpen(t)}>
              <span className="recent-text">
                <span className="ellipsis">{t.title}</span>
                <span className="muted small">{t.source === 'notion' ? 'Notion Inbox' : t.source === 'claude' ? 'Claude' : 'Yakala'}</span>
              </span>
              <span className="chip chip-cool">{where(t)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
