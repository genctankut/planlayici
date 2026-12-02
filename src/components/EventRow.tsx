import { useState } from 'react';
import type { WorkEvent } from '../types';

const hm = (s: string) => new Date(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

export function eventTime(e: WorkEvent): string {
  if (e.all_day) return 'Tüm gün';
  return e.ends_at ? `${hm(e.starts_at)}–${hm(e.ends_at)}` : hm(e.starts_at);
}

// İş takviminden gelen toplantı: işaretlenmez, sadece görünür. Dokununca katılımcılar açılır.
export function EventRow({ event }: { event: WorkEvent }) {
  const [open, setOpen] = useState(false);
  const past = new Date(event.ends_at || event.starts_at).getTime() < Date.now();
  return (
    <button type="button" className={'event' + (past ? ' is-past' : '')} onClick={() => setOpen(!open)} aria-expanded={open}>
      <span className="event-time mono">{eventTime(event)}</span>
      <span className="event-body">
        <span className="event-title">{event.title}</span>
        {event.attendees && <span className={'event-people' + (open ? ' is-open' : '')}>{event.attendees}</span>}
      </span>
    </button>
  );
}

export function WeekEvent({ event }: { event: WorkEvent }) {
  return (
    <div className="week-event" title={event.attendees || undefined}>
      <span className="mono">{event.all_day ? 'Gün' : hm(event.starts_at)}</span> {event.title}
    </div>
  );
}
