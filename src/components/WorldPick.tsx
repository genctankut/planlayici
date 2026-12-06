import { useCallback } from 'react';
import { useStore } from '../store';
import { WORK } from '../today';
import type { Task } from '../types';
import { Icon } from './Icon';

// Bugün ekranında görevin dünyasını (İş ↔ diğer dünyalar) elle değiştirmek.
// Tankut'un elle seçtiği kesin kabul edilir: Claude onayı beklemez, Inbox'ta "yeni" görünmez.
const LAST = 'plan.lastLifeWorld';
export const lastLifeWorld = () => localStorage.getItem(LAST);

export function useMoveWorld() {
  const { update } = useStore();
  return useCallback((t: Task, area: string) => {
    if (area !== WORK) localStorage.setItem(LAST, area);
    return update(t.id, { area, needs_review: false, w_inbox: false, ...(t.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) });
  }, [update]);
}

export function WorldPick({ task, onlyLife, onClose }: { task: Task; onlyLife?: boolean; onClose: () => void }) {
  const { worlds } = useStore();
  const move = useMoveWorld();
  const last = lastLifeWorld();
  const list = worlds.filter((w) => !w.archived && (!onlyLife || w.name !== WORK));
  // İş başta, sonra en son kullanılan diğer dünya
  list.sort((a, b) => (a.name === WORK ? -1 : b.name === WORK ? 1 : a.name === last ? -1 : b.name === last ? 1 : 0));
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label="Dünyasını değiştir">
        <div className="sheet-head">
          <h2 className="h2">{onlyLife ? 'Hangi dünyaya?' : 'Nereye taşınsın?'}</h2>
          <button type="button" className="icon-btn" aria-label="Kapat" onClick={onClose}><Icon name="close" /></button>
        </div>
        <p className="muted small ellipsis">{task.claude_title || task.title}</p>
        <div className="chips">
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              className={'pill' + (task.area === w.name ? ' is-on' : '')}
              onClick={async () => { onClose(); if (task.area !== w.name || task.needs_review || task.w_inbox) await move(task, w.name); }}
            >
              {w.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
