import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { addDays, today } from '../dates';

// Bugün ekranında gün değiştirme: ‹ önceki gün · sonraki gün ›, başka gündeyken "Bugüne dön".
export function DayNav({ day, setDay, children }: { day: string; setDay: (d: string) => void; children?: ReactNode }) {
  const t0 = today();
  return (
    <div className="daynav" role="group" aria-label="Gün değiştir">
      <button type="button" className="icon-btn" aria-label="Önceki gün" title="Önceki gün" onClick={() => setDay(addDays(day, -1))}><Icon name="left" /></button>
      {children}
      <button type="button" className="icon-btn" aria-label="Sonraki gün" title="Sonraki gün" onClick={() => setDay(addDays(day, 1))}><Icon name="right" /></button>
      {day !== t0 && <button type="button" className="text-btn daynav-back" onClick={() => setDay(t0)}>Bugüne dön</button>}
    </div>
  );
}
