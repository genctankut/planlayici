// Tarihler hep yerel gün olarak 'YYYY-MM-DD' tutulur.
export function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function today(): string {
  return iso(new Date());
}
export function addDays(s: string, n: number): string {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}
export function mondayOf(s: string): string {
  const d = parse(s);
  const wd = (d.getDay() + 6) % 7; // Pzt=0
  d.setDate(d.getDate() - wd);
  return iso(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
}
export const DAY_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const DAY_LONG = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export function weekdayIndex(s: string): number {
  return (parse(s).getDay() + 6) % 7;
}
export function longDate(s: string): string {
  const d = parse(s);
  return `${DAY_LONG[weekdayIndex(s)]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function shortTime(t: string | null): string {
  return t ? t.slice(0, 5) : '';
}
// Planla ekranının açılış haftası: Pazar 17:00'den sonra (İstanbul saati) gelecek hafta, yoksa bu hafta.
export function planWeekStart(now: Date = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(now)
      .map((x) => [x.type, x.value])
  );
  const day = `${p.year}-${p.month}-${p.day}`;
  const mon = mondayOf(day);
  return p.weekday === 'Sun' && Number(p.hour) >= 17 ? addDays(mon, 7) : mon;
}
