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
}

export interface Project {
  id: string;
  world_id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  archived: boolean;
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
