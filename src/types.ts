export type DayPart = 'morning' | 'work' | 'evening';

export type Bucket = 'inbox' | 'plan' | 'waiting' | 'someday' | 'project';

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  link: string | null;
  area: string | null;
  bucket: Bucket;
  scheduled_date: string | null;
  time_of_day: string | null;
  waiting_since: string | null;
  waiting_on: string | null;
  done_at: string | null;
  sort_order: number;
  recurrence_id: string | null;
  source: 'app' | 'notion' | 'claude' | 'shortcut';
  created_at: string;
  updated_at?: string;
  needs_review: boolean;
  claude_title: string | null;
  project_id?: string | null;
  project_stage?: 'todo' | 'doing';
  due_date?: string | null;
  claude_at?: string | null;
  claude_note?: string | null;
  w_inbox?: boolean;
  plan_week?: string | null; // "bu hafta bir ara": haftanın pazartesisi, gün belli değil
  w_plan?: boolean; // Dünya'da Plan'a atıldı, güne yerleşmeyi bekliyor
  day_part?: DayPart | null; // hafta içi bölüm (saat yoksa); saat varsa saat belirler
  day_order?: number | null; // gün içinde elle sıra
  quick?: boolean; // "5 dk işi" işareti (Bugün)
  step_id?: string | null; // projenin ana adımı
  depends_on?: string | null; // bu görev bitmeden başlanamaz
  from_page_id?: string | null; // doğduğu not
  kind?: 'task' | 'event'; // event: takvim etkinliği (tik yok, Google'a süresiyle gider)
  end_time?: string | null; // etkinlik bitiş saati
  all_day?: boolean; // tüm gün etkinlik
}

export interface Project {
  id: string;
  world_id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  archived: boolean;
  goal?: string | null;
  done_crit?: string | null;
  status?: ProjectGroup;
  wait_reason?: string | null;
  done_on?: string | null;
  decisions?: Decision[];
  resources?: Resource[];
  travel?: import('./travel').Travel | null;
  irregular?: import('./irregular').Irregular | null;
}
export type ProjectGroup = 'devam' | 'sira' | 'bekle' | 'bitti';
export interface Decision { what: string; why: string; date: string }
export interface Resource { type: string; title: string; url: string }
export type StepStatus = 'Araştırılıyor' | 'Planlandı' | 'Yapılıyor' | 'Kontrol' | 'Tamam';
export interface Step {
  id: string;
  project_id: string;
  title: string;
  status: StepStatus;
  due_date: string | null;
  done_crit: string | null;
  sort_order: number;
  done_at: string | null;
  /** Bu adım başka bir projeye bağlı (alt proje). */
  link_project_id?: string | null;
}

export interface World {
  id: string;
  name: string;
  sort_order: number;
  archived: boolean;
}

export interface Recurrence {
  id: string;
  title: string;
  area: string | null;
  rrule: string;
  time_of_day: string | null;
  active: boolean;
  last_generated: string | null;
}

export interface WorkEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  attendees: string | null;
}

// İlk açılışta dünya yoksa bunlar eklenir (sonra uygulamadan yenisi açılabilir).
export const DEFAULT_WORLDS = ['İş', 'Ev', 'Aile', 'Araba', 'Bold Union', 'Seyahat', 'Spor', 'Alışveriş', 'Uygulamalar', 'Stil', 'Instagram'];

// Kısaltmalar: başlıkta geçen kelime dünyayı belli eder (ör. "Bold post at" → Bold Union).
// Dünyası seçilmeden eklenen işlere uygulanır; Claude sınıflandırmasında da aynı kural var.
export const WORLD_ALIASES: { world: string; re: RegExp }[] = [
  { world: 'Bold Union', re: /(^|[^\p{L}])bold([^\p{L}]|$)/iu }
];
export function guessWorld(text: string, worlds: string[]): string | null {
  const hit = WORLD_ALIASES.find((a) => a.re.test(text) && worlds.includes(a.world));
  return hit ? hit.world : null;
}

// Başlıkta yazılı saat: "20:30 RTS Hyrox", "Nakış'a yaz. saat 09:00", "saat 9'da", "saat 14.15".
// Saati alır, başlıktan çıkarır. "14.12" gibi tarihle karışmasın diye noktalı saat yalnız "saat" kelimesiyle.
export function timeFromText(text: string): { time: string; title: string } | null {
  const pats: RegExp[] = [
    /(?:\bsaat\s*|\bsa\.?\s*)?(?<![\d.:/])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])(?:'?\s?(?:de|da|te|ta|den|dan)\b)?/iu,
    /\bsaat\s*([01]?\d|2[0-3])\.([0-5]\d)(?!\d)(?:'?\s?(?:de|da|te|ta|den|dan)\b)?/iu,
    /\bsaat\s*([01]?\d|2[0-3])(?![\d.:])(?:'?\s?(?:de|da|te|ta|den|dan)\b)?/iu
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (!m) continue;
    const time = `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`;
    const title = (text.slice(0, m.index) + ' ' + text.slice(m.index! + m[0].length))
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,;:!?])/g, '$1')
      .replace(/^[\s.,;:\-–]+|[\s.,;:\-–]+$/g, '')
      .trim();
    return { time, title: title || text.trim() };
  }
  return null;
}

// Görev / takvim etkinliği (15 Ara 2026)
export const isEvent = (t: Pick<Task, 'kind'>) => t.kind === 'event';
const hhmm = (s: string) => s.slice(0, 5);
export function plusHour(tm: string): string {
  const [h, m] = tm.split(':').map(Number);
  const x = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
}
export function evLabel(t: Pick<Task, 'all_day' | 'time_of_day' | 'end_time'>): string {
  if (t.all_day || !t.time_of_day) return 'Tüm gün';
  return t.end_time ? `${hhmm(t.time_of_day)}–${hhmm(t.end_time)}` : hhmm(t.time_of_day);
}
