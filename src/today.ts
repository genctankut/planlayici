// Bugün ekranlarının (masaüstü + telefon) ortak hesapları.
import type { Task, WorkEvent } from './types';
import { addDays, DAY_LONG, iso, parse, today, weekdayIndex } from './dates';
import { eventsOn, label, todayTasks } from './store';

export const WORK = 'İş';
export const isWork = (t: Task) => t.area === WORK;

export const hm = (s: string) => new Date(s).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
export const nowHM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// Sıra: bitenler sonda; elle sıralanmışlar (day_order, Bugün ve Planla'da sürükleyerek) önce; sonra saat.
export function sortTasks(list: Task[]): Task[] {
  return [...list].sort(
    (a, b) =>
      Number(!!a.done_at) - Number(!!b.done_at) ||
      (a.day_order ?? 1e12) - (b.day_order ?? 1e12) ||
      (a.time_of_day || '99').localeCompare(b.time_of_day || '99') ||
      a.created_at.localeCompare(b.created_at)
  );
}

// Takip edilen iş: payına düşeni yaptın, karşıdan cevap bekliyorsun (bucket 'waiting', kapanmamış).
export const isFollow = (t: Task) => t.bucket === 'waiting' && !t.done_at;

export function todayList(tasks: Task[]) {
  // Bugün "Takip et" denen işler kendi yerinde kalır (tikli, turuncu çerçeve); sonraki günler yalnızca Takip edilenler listesinde.
  const t0 = today();
  const follow = tasks.filter((x) => x.bucket === 'waiting' && x.waiting_since === t0);
  return sortTasks([...todayTasks(tasks), ...follow]);
}

// Bugün ekranında gezilen gün: bugünse gecikenler + takip edilenler dahil; başka günse yalnızca o güne planlananlar.
export function dayList(tasks: Task[], day: string) {
  if (day === today()) return todayList(tasks);
  return sortTasks(tasks.filter((x) => x.bucket === 'plan' && x.scheduled_date === day));
}

// Sıradaki toplantı (bugün, henüz başlamamış ya da sürüyor)
export function nextEvent(events: WorkEvent[]): { ev: WorkEvent; mins: number; live: boolean } | null {
  const now = Date.now();
  for (const ev of eventsOn(events, today())) {
    if (ev.all_day) continue;
    const s = new Date(ev.starts_at).getTime();
    const e = new Date(ev.ends_at || ev.starts_at).getTime();
    if (e > now) return { ev, mins: Math.round((s - now) / 60000), live: s <= now };
  }
  return null;
}

export function untilText(mins: number): string {
  if (mins < 60) return `${mins} dk sonra`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h} sa ${m} dk sonra` : `${h} sa sonra`;
}

// Kaçırma: iş dışındaki dünyalardan, bugün saati gelecek (ya da geçmiş ama yapılmamış) ilk iş
export function missAlert(tasks: Task[]): Task | null {
  const list = todayList(tasks).filter((t) => !t.done_at && !isFollow(t) && !isWork(t) && t.time_of_day);
  const n = nowHM();
  return list.find((t) => (t.time_of_day || '') >= n) || list[list.length - 1] || null;
}

export function dayTitle(d: string): string {
  const t = today();
  if (d === t) return 'Bugün';
  if (d === addDays(t, 1)) return 'Yarın';
  if (d === addDays(t, -1)) return 'Dün';
  return DAY_LONG[weekdayIndex(d)];
}

export interface DayItem {
  key: string;
  time: string;
  title: string;
  work: boolean;
  meet: boolean;
}

// Sonraki günler: toplantılar + planlı işler, saate göre
export function nextDays(tasks: Task[], events: WorkEvent[], count = 3, from = today()): { day: string; items: DayItem[] }[] {
  const t = from;
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(t, i + 1);
    const items: DayItem[] = [
      ...eventsOn(events, day).map((e) => ({ key: e.id, time: e.all_day ? '' : hm(e.starts_at), title: e.title, work: true, meet: true })),
      ...tasks
        .filter((x) => x.bucket === 'plan' && x.scheduled_date === day && !x.done_at)
        .map((x) => ({ key: x.id, time: x.time_of_day ? x.time_of_day.slice(0, 5) : '', title: label(x), work: isWork(x), meet: false }))
    ].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    return { day, items };
  });
}

export const shortDay = (d: string) => {
  const x = parse(d);
  return `${x.getDate()} ${['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'][x.getMonth()]}`;
};

export const isTodayIso = (s: string) => iso(new Date(s)) === today();
