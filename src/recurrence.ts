import type { Recurrence } from './types';
import { addDays, weekdayIndex } from './dates';

// Desteklenen kurallar: FREQ=DAILY | FREQ=WEEKLY;BYDAY=MO,SU | FREQ=MONTHLY;BYMONTHDAY=1 (-1 = son gün) | FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=15
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function parts(rrule: string): Record<string, string> {
  return Object.fromEntries(rrule.split(';').map((p) => p.split('=') as [string, string]));
}

export function matches(rrule: string, date: string): boolean {
  const p = parts(rrule);
  if (p.FREQ === 'DAILY') return true;
  if (p.FREQ === 'WEEKLY') {
    const days = (p.BYDAY || '').split(',');
    return days.includes(BYDAY[weekdayIndex(date)]);
  }
  if (p.FREQ === 'MONTHLY') {
    const md = Number(p.BYMONTHDAY || '1');
    if (md === -1) return addDays(date, 1).slice(8, 10) === '01';
    // 31'i olmayan ayda ayın son günü sayılır.
    const day = Number(date.slice(8, 10));
    return day === md || (day < md && addDays(date, 1).slice(8, 10) === '01');
  }
  if (p.FREQ === 'YEARLY') return Number(date.slice(5, 7)) === Number(p.BYMONTH || '1') && Number(date.slice(8, 10)) === Number(p.BYMONTHDAY || '1');
  return false;
}

export function datesToGenerate(r: Recurrence, from: string, horizon: number): string[] {
  const start = r.last_generated && r.last_generated >= from ? addDays(r.last_generated, 1) : from;
  const end = addDays(from, horizon);
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (matches(r.rrule, d)) out.push(d);
  return out;
}

export function describe(rrule: string): string {
  const p = parts(rrule);
  if (p.FREQ === 'DAILY') return 'Her gün';
  if (p.FREQ === 'MONTHLY') return p.BYMONTHDAY === '-1' ? 'Her ayın son günü' : `Her ayın ${p.BYMONTHDAY || 1}. günü`;
  if (p.FREQ === 'YEARLY') return `Her yıl ${p.BYMONTHDAY || 1} ${['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][Number(p.BYMONTH || '1') - 1]}`;
  const names = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  const days = (p.BYDAY || '').split(',').filter(Boolean);
  if (days.length === 7) return 'Her gün';
  if (days.length === 1) return `Her ${['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'][BYDAY.indexOf(days[0])]}`;
  return 'Her ' + days.map((d) => names[BYDAY.indexOf(d)]).join(', ');
}

export function weeklyRule(dayIdx: number[]): string {
  return `FREQ=WEEKLY;BYDAY=${dayIdx.sort().map((i) => BYDAY[i]).join(',')}`;
}
