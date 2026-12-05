import { label, lateTasks, useStore } from '../store';
import { Icon } from '../components/Icon';
import { isWork, shortDay } from '../today';
import type { Task } from '../types';

// Gecikenler: önceki günlerden kalan, yapılmamış işler. Kutuya dokununca kapanır ve listeden kalkar.
export function Gecikenler({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, toggleDone, loading } = useStore();
  const list = lateTasks(tasks);
  return (
    <section className="screen">
      <header className="screen-head">
        <div className="eyebrow">GECİKENLER</div>
        <h1 className="h1">{list.length ? `${list.length} iş gecikti` : 'Geciken iş yok'}</h1>
        <p className="muted small">Yaptığını işaretle, listeden kalkar. Başka güne almak için işe dokun.</p>
      </header>
      <div className="pflow">
        {loading && <p className="muted">Yükleniyor…</p>}
        {list.map((t) => (
          <div key={t.id} className="prow">
            <span className="prow-tm mono">{shortDay(t.scheduled_date!)}{t.time_of_day && <small>{t.time_of_day.slice(0, 5)}</small>}</span>
            <button type="button" className="prow-x" onClick={() => onOpen(t)} title={t.claude_title ? t.title : undefined}>
              <b>{label(t)}</b>
              {t.area && (
                <span className="prow-meta">
                  <span className={'bchip ' + (isWork(t) ? 'bchip-work' : 'bchip-life')}>{t.area}</span>
                </span>
              )}
            </button>
            <button type="button" className="checkbox" aria-label="Tamamlandı" onClick={() => toggleDone(t)}>
              <Icon name="check" size={14} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
