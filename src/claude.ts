import { supabase } from './supabase';

// Claude ucu (Supabase edge function "plan-claude"). Anahtar sunucuda; uygulama yalnızca oturumla çağırır.
export class ClaudeError extends Error {
  constructor(public code: string, msg: string) { super(msg); }
}

export async function claude<T = unknown>(action: string, payload: Record<string, unknown> = {}, fn = 'plan-claude'): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body: { action, ...payload } });
  if (error) {
    let code = 'server', msg = 'Claude şu an cevap veremedi.';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const j = await ctx.json();
        code = j.error || code;
        msg = j.message || msg;
      }
    } catch { /* gövde okunamadı */ }
    throw new ClaudeError(code, msg);
  }
  return data as T;
}

export interface WeekBrief { summary: string[]; suggestions: { task_id: string; day: string; reason: string }[]; generated_at: string }
export interface WorldBrief { status: string[]; dates: { title: string; date: string; source: string }[]; generated_at: string }

export async function loadClaude<T>(kind: string, key: string): Promise<T | null> {
  const { data } = await supabase.from('plan_claude').select('body').eq('kind', kind).eq('key', key).maybeSingle();
  return (data?.body as T) ?? null;
}

export function ago(ts: string): string {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 2) return 'az önce';
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} saat önce`;
  return `${Math.round(h / 24)} gün önce`;
}
