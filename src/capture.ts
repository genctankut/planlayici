import type { NewTask } from './store';
import { addDays, today } from './dates';

export type CaptureDest = 'today' | 'week' | 'waiting' | 'someday' | 'inbox';

const TAGS: Record<string, CaptureDest | 'tomorrow'> = {
  '#bugün': 'today', '#bugun': 'today', '#yarın': 'tomorrow', '#yarin': 'tomorrow',
  '#hafta': 'week', '#bekler': 'waiting', '#someday': 'someday', '#inbox': 'inbox'
};

export function buildTask(raw: string, chosen: CaptureDest | null): NewTask | null {
  let text = raw.trim();
  let dest: CaptureDest | 'tomorrow' = chosen || 'inbox';
  for (const [tag, d] of Object.entries(TAGS)) {
    const re = new RegExp(`(^|\\s)${tag}(?=\\s|$)`, 'i');
    if (re.test(text)) {
      if (!chosen) dest = d;
      text = text.replace(re, ' ').trim();
    }
  }
  if (!text) return null;
  const url = text.match(/https?:\/\/\S+/)?.[0] ?? null;
  const title = text;
  switch (dest) {
    case 'today': return { title, bucket: 'plan', scheduled_date: today(), link: url };
    case 'tomorrow': return { title, bucket: 'plan', scheduled_date: addDays(today(), 1), link: url };
    case 'week': return { title, bucket: 'plan', scheduled_date: null, link: url };
    case 'waiting': return { title, bucket: 'waiting', link: url };
    case 'someday': return { title, bucket: 'someday', link: url };
    default: return { title, bucket: 'inbox', link: url };
  }
}
