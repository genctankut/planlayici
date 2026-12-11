import { daysBetween, MONTHS, parse, today } from './dates';
import type { Project, ProjectGroup, Step, StepStatus, Task } from './types';

// Projeler: ana adımlar, açık adım, yüzdeler, tıkanıklıklar (ekranlar ortak kullanır).
export const STATUSES: StepStatus[] = ['Araştırılıyor', 'Planlandı', 'Yapılıyor', 'Kontrol', 'Tamam'];
export const GROUPS: { k: ProjectGroup; t: string; why: string }[] = [
  { k: 'devam', t: 'Devam eden', why: 'Şu an üzerinde çalıştıkların' },
  { k: 'sira', t: 'Sıradaki', why: 'Başlama tarihi belli, sırada' },
  { k: 'bekle', t: 'Bekleyen', why: 'Bir şeyi bekliyor, durdu' },
  { k: 'bitti', t: 'Tamamlanan', why: 'Bitti ölçüsü karşılandı' }
];
export const RES_TYPES = ['Link', 'GitHub', 'Figma', 'Doküman', 'Dosya'];

export const groupOf = (p: Project): ProjectGroup => p.status || 'devam';
export const fmt = (d: string) => `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()].slice(0, 3)}${d.slice(0, 4) !== today().slice(0, 4) ? ' ' + d.slice(0, 4) : ''}`;
export const sortSteps = (xs: Step[]) => [...xs].sort((a, b) => a.sort_order - b.sort_order);
export const stepTasks = (s: Step, tasks: Task[]) => tasks.filter((t) => t.step_id === s.id && t.bucket !== 'someday');
export function stepPct(s: Step, tasks: Task[]): number {
  if (s.status === 'Tamam') return 100;
  const ts = stepTasks(s, tasks);
  return ts.length ? Math.round((100 * ts.filter((t) => t.done_at).length) / ts.length) : 0;
}
/** Proje yüzdesi: adımlar eşit ağırlıklı; adımı yoksa görevlerden. */
export function projPct(steps: Step[], tasks: Task[]): number {
  if (steps.length) return Math.round(steps.reduce((n, s) => n + stepPct(s, tasks), 0) / steps.length);
  const act = tasks.filter((t) => t.bucket !== 'someday');
  return act.length ? Math.round((100 * act.filter((t) => t.done_at).length) / act.length) : 0;
}
export const openStep = (steps: Step[]): Step | null => sortSteps(steps).find((s) => s.status !== 'Tamam') || null;
/** Açık adımlar: sıradaki (ilk bitmemiş) adım + Tankut'un elle açtığı (Yapılıyor/Kontrol) adımlar. Aynı anda birden çok adım ilerleyebilir. */
export const openSteps = (steps: Step[]): Step[] => {
  const first = openStep(steps);
  return sortSteps(steps).filter((s) => s.status !== 'Tamam' && (s === first || s.status === 'Yapılıyor' || s.status === 'Kontrol'));
};
export const isLate = (s: Step) => s.status !== 'Tamam' && !!s.due_date && s.due_date < today();
export const lateDays = (s: Step) => (s.due_date ? -daysBetween(today(), s.due_date) : 0);
export const isLocked = (t: Task, all: Task[]) => !!t.depends_on && !t.done_at && !!all.find((x) => x.id === t.depends_on && !x.done_at);

export interface Block { kind: 'late' | 'stuck' | 'lock'; text: string }
/** Tıkanıklıklar: geciken adım, Beklemede (bekleyen) görev, bitmemiş göreve bağlı görev. */
export function blocksOf(steps: Step[], tasks: Task[]): Block[] {
  const out: Block[] = [];
  steps.forEach((s) => { if (isLate(s)) out.push({ kind: 'late', text: `${s.title}: ${lateDays(s)} gün gecikti, sonraki adımlar kayabilir` }); });
  tasks.filter((t) => !t.done_at).forEach((t) => {
    if (t.bucket === 'waiting') out.push({ kind: 'stuck', text: `${t.title} bekliyor${t.waiting_on ? ': ' + t.waiting_on : ''}` });
    const dep = t.depends_on ? tasks.find((x) => x.id === t.depends_on) : null;
    if (dep && !dep.done_at && dep.bucket === 'waiting') out.push({ kind: 'lock', text: `${t.title}, bekleyen “${dep.title}” görevini bekliyor` });
  });
  return out;
}
/** Görev nerede: Planla'ya atılmış mı, takvimde mi, sadece projede mi. */
export function whereChip(t: Task): string {
  if (t.done_at) return 'Bitti';
  if (t.scheduled_date) return (t.scheduled_date === today() ? 'Bugün' : fmt(t.scheduled_date)) + (t.time_of_day ? ' ' + t.time_of_day.slice(0, 5) : '');
  if (t.bucket === 'plan') return 'Planla’da';
  if (t.bucket === 'waiting') return 'Bekliyor';
  return t.due_date ? 'Son: ' + fmt(t.due_date) : 'Projede';
}
