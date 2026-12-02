export type Bucket = 'inbox' | 'plan' | 'waiting' | 'someday';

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

export const AREAS = ['İş', 'Ev', 'Aile', 'Bold Union', 'Spor', 'Seyahat', 'Uygulamalar'];
