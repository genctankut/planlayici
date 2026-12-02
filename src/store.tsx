import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { Bucket, Recurrence, Task, WorkEvent, World } from './types';
import { DEFAULT_WORLDS } from './types';
import { addDays, iso, parse, today } from './dates';
import { datesToGenerate } from './recurrence';

export interface Settings {
  calendar_ids: string[];
  weather_lat: number;
  weather_lon: number;
  weather_place: string;
}
const DEFAULT_SETTINGS: Settings = { calendar_ids: [], weather_lat: 41.0082, weather_lon: 28.9784, weather_place: 'İstanbul' };

export interface NewTask {
  title: string;
  bucket: Bucket;
  scheduled_date?: string | null;
  area?: string | null;
  link?: string | null;
  time_of_day?: string | null;
  project_id?: string | null;
  due_date?: string | null;
}

interface Store {
  tasks: Task[];
  recurrences: Recurrence[];
  events: WorkEvent[];
  worlds: World[];
  addWorld: (name: string) => Promise<void>;
  settings: Settings;
  loading: boolean;
  error: string | null;
  add: (t: NewTask) => Promise<Task | null>;
  update: (id: string, patch: Partial<Task>) => Promise<void>;
  toggleDone: (t: Task) => Promise<void>;
  remove: (id: string) => Promise<void>;
  addRecurrence: (r: { title: string; rrule: string; area: string | null; time_of_day: string | null }) => Promise<void>;
  removeRecurrence: (id: string) => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('store');
  return s;
};

const HORIZON = 13; // tekrarlayanlar 2 hafta ileriye üretilir

export function StoreProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [recurrences, setRecurrences] = useState<Recurrence[]>([]);
  const [events, setEvents] = useState<WorkEvent[]>([]);
  const [worlds, setWorlds] = useState<World[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const generate = useCallback(async (recs: Recurrence[]) => {
    const from = today();
    for (const r of recs.filter((x) => x.active)) {
      const dates = datesToGenerate(r, from, HORIZON);
      if (dates.length) {
        const rows = dates.map((d) => ({
          title: r.title,
          area: r.area,
          bucket: 'plan' as Bucket,
          scheduled_date: d,
          time_of_day: r.time_of_day,
          recurrence_id: r.id,
          source: 'app'
        }));
        // Aynı gün için ikinci kopya veritabanındaki tekil dizinle reddedilir; o hata yok sayılır.
        for (const row of rows) await supabase.from('plan_tasks').insert(row);
      }
      const last = addDays(from, HORIZON);
      if (r.last_generated !== last) await supabase.from('plan_recurrences').update({ last_generated: last }).eq('id', r.id);
    }
  }, []);

  const reload = useCallback(async () => {
    setError(null);
    const since = addDays(today(), -14);
    const [rec, set, ev, wl] = await Promise.all([
      supabase.from('plan_recurrences').select('*').order('created_at'),
      supabase.from('plan_settings').select('*').maybeSingle(),
      supabase
        .from('plan_events')
        .select('id,title,starts_at,ends_at,all_day,attendees')
        .gte('starts_at', parse(addDays(today(), -14)).toISOString())
        .order('starts_at'),
      supabase.from('plan_worlds').select('id,name,sort_order,archived').order('sort_order')
    ]);
    setEvents((ev.data || []) as WorkEvent[]);
    let ws = (wl.data || []) as World[];
    if (!wl.error && ws.length === 0) {
      const seeded = await supabase
        .from('plan_worlds')
        .insert(DEFAULT_WORLDS.map((name, i) => ({ name, sort_order: i })))
        .select('id,name,sort_order,archived');
      ws = (seeded.data || []) as World[];
    }
    setWorlds(ws.filter((w) => !w.archived));
    if (rec.error) {
      setError(rec.error.message);
      setLoading(false);
      return;
    }
    const recs = (rec.data || []) as Recurrence[];
    await generate(recs);
    const t = await supabase
      .from('plan_tasks')
      .select('*')
      .or(`done_at.is.null,done_at.gte.${since}`)
      .order('sort_order')
      .order('created_at');
    if (t.error) setError(t.error.message);
    setTasks((t.data || []) as Task[]);
    setRecurrences(recs);
    if (set.data) setSettings({ ...DEFAULT_SETTINGS, ...(set.data as Partial<Settings>) });
    setLoading(false);
  }, [generate]);

  useEffect(() => {
    reload();
    const onVis = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [reload]);

  const add = useCallback(async (n: NewTask) => {
    const row = {
      title: n.title,
      bucket: n.bucket,
      scheduled_date: n.scheduled_date ?? null,
      area: n.area ?? null,
      link: n.link ?? null,
      time_of_day: n.time_of_day ?? null,
      ...(n.project_id ? { project_id: n.project_id, due_date: n.due_date ?? null } : {}),
      waiting_since: n.bucket === 'waiting' ? today() : null,
      sort_order: Date.now() / 1e6,
      source: 'app'
    };
    const { data, error } = await supabase.from('plan_tasks').insert(row).select().single();
    if (error) {
      setError(error.message);
      return null;
    }
    setTasks((ts) => [...ts, data as Task]);
    return data as Task;
  }, []);

  const update = useCallback(async (id: string, patch: Partial<Task>) => {
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    const { error } = await supabase.from('plan_tasks').update(patch).eq('id', id);
    if (error) setError(error.message);
  }, []);

  const toggleDone = useCallback(
    (t: Task) => update(t.id, { done_at: t.done_at ? null : new Date().toISOString() }),
    [update]
  );

  const remove = useCallback(async (id: string) => {
    setTasks((ts) => ts.filter((t) => t.id !== id));
    const { error } = await supabase.from('plan_tasks').delete().eq('id', id);
    if (error) setError(error.message);
  }, []);

  const addRecurrence = useCallback(
    async (r: { title: string; rrule: string; area: string | null; time_of_day: string | null }) => {
      const { error } = await supabase.from('plan_recurrences').insert(r);
      if (error) return setError(error.message);
      await reload();
    },
    [reload]
  );

  const removeRecurrence = useCallback(
    async (id: string) => {
      // Gelecekteki, yapılmamış kopyaları da sil
      await supabase.from('plan_tasks').delete().eq('recurrence_id', id).is('done_at', null).gte('scheduled_date', today());
      const { error } = await supabase.from('plan_recurrences').delete().eq('id', id);
      if (error) setError(error.message);
      await reload();
    },
    [reload]
  );

  const addWorld = useCallback(async (name: string) => {
    const n = name.trim();
    if (!n) return;
    const { data, error } = await supabase
      .from('plan_worlds')
      .insert({ name: n, sort_order: Date.now() / 1e9 })
      .select('id,name,sort_order,archived')
      .single();
    if (error) return setError(error.message);
    setWorlds((ws) => [...ws, data as World]);
  }, []);

  const value = useMemo(
    () => ({ tasks, recurrences, events, worlds, addWorld, settings, loading, error, add, update, toggleDone, remove, addRecurrence, removeRecurrence, reload }),
    [tasks, recurrences, events, worlds, addWorld, settings, loading, error, add, update, toggleDone, remove, addRecurrence, removeRecurrence, reload]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Yardımcı seçiciler
export function todayTasks(tasks: Task[]): Task[] {
  const t = today();
  return tasks.filter(
    (x) =>
      x.bucket === 'plan' &&
      x.scheduled_date != null &&
      (x.done_at ? iso(new Date(x.done_at)) === t || x.scheduled_date === t : x.scheduled_date <= t)
  );
}

// Bir güne düşen iş etkinlikleri (yerel gün)
export function eventsOn(events: WorkEvent[], day: string): WorkEvent[] {
  return events.filter((e) => iso(new Date(e.starts_at)) === day);
}
