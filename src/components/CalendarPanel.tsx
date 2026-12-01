import { useStore } from '../store';

export function CalendarPanel({ mode = 'DAY' }: { mode?: 'DAY' | 'AGENDA' | 'WEEK' }) {
  const { settings } = useStore();
  if (!settings.calendar_ids.length) {
    return <p className="muted small">Takvim henüz bağlanmadı.</p>;
  }
  const src = settings.calendar_ids.map((id) => `src=${encodeURIComponent(id)}`).join('&');
  const url = `https://calendar.google.com/calendar/embed?${src}&ctz=Europe%2FIstanbul&mode=${mode}&showTitle=0&showNav=0&showPrint=0&showTabs=0&showCalendars=0&showTz=0&hl=tr&bgcolor=%23FBF7F0`;
  return <iframe className="calendar-frame" title="Takvim" src={url} loading="lazy" />;
}
