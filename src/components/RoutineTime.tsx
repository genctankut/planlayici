import { useEffect, useState } from 'react';
import { useStore } from '../store';
import type { Recurrence } from '../types';

// Mevcut rutinin saatini yerinde düzenler. Boş = saatsiz.
export function RoutineTime({ r }: { r: Recurrence }) {
  const { setRecurrenceTime } = useStore();
  const cur = r.time_of_day ? r.time_of_day.slice(0, 5) : '';
  const [v, setV] = useState(cur);
  useEffect(() => setV(cur), [cur]);
  const commit = (x: string) => { if (x !== cur) void setRecurrenceTime(r.id, x || null); };
  return (
    <span className="rtime">
      <input type="time" className="rtime-in" aria-label={`${r.title} saati`} value={v}
        onChange={(e) => setV(e.target.value)} onBlur={(e) => commit(e.target.value)} />
      {v && <button type="button" className="rtime-x" aria-label="Saati kaldır" onClick={() => { setV(''); commit(''); }}>×</button>}
    </span>
  );
}
