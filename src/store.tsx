import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { claude, ClaudeError } from './claude';
import { supabase } from './supabase';
import type { Bucket, Recurrence, Task, WorkEvent, World } from './types';
import { DEFAULT_WORLDS, guessWorld, timeFromText } from './types';
import { addDays, iso, parse, today } from './dates';
import { datesToGenerate } from './recurrence';

export interface Settings {
  calendar_ids: string[];
  weather_lat: number;
  weather_lon: number;
  weather_place: string;
}
// Hava durumu: Ankara (Tankut Ankara'da yaşıyor, 6 Ara).
const DEFAULT_SETTINGS: Settings = { calendar_ids: [], weather_lat: 39.9334, weather_lon: 32.8597, weather_place: 'Ankara' };

export interface NewTask {
  title: string;
  bucket: Bucket;
  scheduled_date?: string | null;
  area?: string | null;
  link?: string | null;
  time_of_day?: string | null;
  project_id?: string | null;
  due_date?: string | null;
  plan_week?: string | null;
  w_plan?: boolean;
  step_id?: string | null;
  depends_on?: string | null;
  from_page_id?: string | null;
  kind?: 'task' | 'event';
  end_time?: string | null;
  all_day?: boolean;
}

interface Store {
  tasks: Task[];
  recurrences: Recurrence[];
  events: WorkEvent[];
  /** Çöpe atılan (gizlenen) toplantılar; events bunları içermez */
  hiddenEvents: HiddenEvent[];
  hideEvent: (e: WorkEvent) => Promise<void>;
  unhideEvent: (key: string) => Promise<void>;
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
  setRecurrenceTime: (id: string, time_of_day: string | null) => Promise<void>;
  reload: () => Promise<void>;
  /** Claude kapalıysa (anahtar yok / tavan doldu) nedeni; açıksa null */
  claudeOff: string | null;
  /** Claude'un şu an Inbox'u yerleştirip yerleştirmediği */
  classifying: boolean;
  classify: (ids?: string[]) => Promise<void>;
  /** Anahtar yoksa true (uygulamada anahtar kutusu görünür) */
  needsKey: boolean;
  claudeOn: () => void;
}

export interface HiddenEvent { ev_key: string; title: string | null; starts_at: string | null }
// Toplantı anahtarı: takvim her gün yeniden yazıldığı için kimlik değişir, başlık + başlangıç değişmez.
export const evKey = (e: WorkEvent) => `${e.title}|${new Date(e.starts_at).toISOString()}`;

const Ctx = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('store');
  return s;
};

const HORIZON = 13; // tekrarlayanlar 2 hafta ileriye üretilir

export function StoreProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;
  const [recurrences, setRecurrences] = useState<Recurrence[]>([]);
  const [allEvents, setEvents] = useState<WorkEvent[]>([]);
  const [hiddenEvents, setHidden] = useState<HiddenEvent[]>([]);
  const events = useMemo(() => {
    if (!hiddenEvents.length) return allEvents;
    const h = new Set(hiddenEvents.map((x) => x.ev_key));
    return allEvents.filter((e) => !h.has(evKey(e)));
  }, [allEvents, hiddenEvents]);
  const hideEvent = useCallback(async (e: WorkEvent) => {
    const row = { ev_key: evKey(e), title: e.title, starts_at: e.starts_at };
    setHidden((l) => (l.some((x) => x.ev_key === row.ev_key) ? l : [row, ...l]));
    const { error: er } = await supabase.from('plan_event_hides').upsert(row, { onConflict: 'user_id,ev_key' });
    if (er) setError(er.message);
  }, []);
  const unhideEvent = useCallback(async (key: string) => {
    setHidden((l) => l.filter((x) => x.ev_key !== key));
    const { error: er } = await supabase.from('plan_event_hides').delete().eq('ev_key', key);
    if (er) setError(er.message);
  }, []);
  const [worlds, setWorlds] = useState<World[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claudeOff, setClaudeOff] = useState<string | null>(null);
  const [classifying, setClassifying] = useState(false);
  const [needsKey, setNeedsKey] = useState(false);
  const tried = useRef(new Set<string>());
  const offRef = useRef(false);
  const reloadRef = useRef<() => Promise<void>>(async () => {});

  // Inbox'a düşenleri Claude'a yerleştirt (sunucuda). Anahtar yoksa sessizce kapanır; gece işi yine ayıklar.
  const classify = useCallback(async (ids?: string[]) => {
    if (offRef.current) return;
    ids?.forEach((id) => tried.current.add(id));
    setClassifying(true);
    try {
      const r = await claude<{ done: unknown[] }>('classify', ids ? { task_ids: ids } : {});
      if (r.done?.length) await reloadRef.current();
    } catch (e) {
      if (e instanceof ClaudeError && (e.code === 'no_key' || e.code === 'cap' || e.code === 'auth')) {
        offRef.current = true;
        setClaudeOff(e.message);
        if (e.code === 'no_key') setNeedsKey(true);
      }
    } finally {
      setClassifying(false);
    }
  }, []);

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
    const [rec, set, ev, wl, hd] = await Promise.all([
      supabase.from('plan_recurrences').select('*').order('created_at'),
      supabase.from('plan_settings').select('*').maybeSingle(),
      supabase
        .from('plan_events')
        .select('id,title,starts_at,ends_at,all_day,attendees')
        .gte('starts_at', parse(addDays(today(), -14)).toISOString())
        .order('starts_at'),
      supabase.from('plan_worlds').select('id,name,sort_order,archived').order('sort_order'),
      supabase.from('plan_event_hides').select('ev_key,title,starts_at').order('created_at', { ascending: false })
    ]);
    setEvents((ev.data || []) as WorkEvent[]);
    setHidden((hd.data || []) as HiddenEvent[]);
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
    const all = (t.data || []) as Task[];
    setTasks(all);
    setRecurrences(recs);
    const pending = all.filter((x) => x.bucket === 'inbox' && !x.done_at && !x.claude_at && !tried.current.has(x.id)).map((x) => x.id);
    if (pending.length && !offRef.current) void classify(pending);
    if (set.data) {
      const st = { ...DEFAULT_SETTINGS, ...(set.data as Partial<Settings>) };
      // Eski varsayılan İstanbul kaldıysa Ankara'ya çevir ve kaydet.
      if (st.weather_place === 'İstanbul' && Math.abs(st.weather_lat - 41.0082) < 0.001) {
        Object.assign(st, { weather_lat: DEFAULT_SETTINGS.weather_lat, weather_lon: DEFAULT_SETTINGS.weather_lon, weather_place: 'Ankara' });
        void supabase.from('plan_settings').update({ weather_lat: st.weather_lat, weather_lon: st.weather_lon, weather_place: 'Ankara' }).eq('weather_place', 'İstanbul');
      }
      setSettings(st);
    }
    setLoading(false);
  }, [generate, classify]);
  reloadRef.current = reload;

  // Açılışta Claude hazır mı? (anahtar sunucuda; burada yalnızca var/yok bilgisi gelir)
  useEffect(() => {
    claude<{ ready: boolean }>('status').then((r) => {
      if (!r.ready) { offRef.current = true; setClaudeOff('Claude anahtarı henüz eklenmedi.'); setNeedsKey(true); }
    }).catch(() => {});
  }, []);

  const claudeOn = useCallback(() => {
    offRef.current = false;
    tried.current.clear();
    setClaudeOff(null);
    setNeedsKey(false);
    void reloadRef.current();
  }, []);

  useEffect(() => {
    reload();
    const onVis = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [reload]);

  const add = useCallback(async (n: NewTask) => {
    // Başlıkta saat yazılıysa (ör. "20:30 RTS Hyrox") saati alana al; tarihliyse takvime girer.
    const tt = n.scheduled_date && !n.time_of_day && !n.all_day ? timeFromText(n.title) : null;
    const row = {
      title: tt ? tt.title : n.title,
      bucket: n.bucket,
      scheduled_date: n.scheduled_date ?? null,
      area: n.area ?? (n.bucket === 'inbox' ? null : guessWorld(n.title, worlds.map((w) => w.name))),
      link: n.link ?? null,
      time_of_day: n.time_of_day ?? (tt ? tt.time : null),
      ...(n.plan_week ? { plan_week: n.plan_week } : {}),
      ...(n.w_plan ? { w_plan: true } : {}),
      ...(n.project_id ? { project_id: n.project_id, due_date: n.due_date ?? null } : {}),
      ...(n.step_id ? { step_id: n.step_id } : {}),
      ...(n.depends_on ? { depends_on: n.depends_on } : {}),
      ...(n.from_page_id ? { from_page_id: n.from_page_id } : {}),
      ...(n.kind === 'event' ? { kind: 'event', end_time: n.end_time ?? null, all_day: !!n.all_day } : {}),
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
    if (row.bucket === 'inbox') void classify([(data as Task).id]);
    return data as Task;
  }, [classify, worlds]);

  const update = useCallback(async (id: string, patch0: Partial<Task>) => {
    // Başlık değişti ya da güne kondu, saat alanı boş ama başlıkta saat var: saati al.
    let patch = patch0;
    const cur = tasksRef.current.find((t) => t.id === id);
    if (cur && (patch.title !== undefined || patch.scheduled_date) && !('time_of_day' in patch) && !cur.time_of_day) {
      const tt = timeFromText(patch.title ?? cur.title);
      if (tt && (patch.scheduled_date ?? cur.scheduled_date)) patch = { ...patch, title: tt.title, time_of_day: tt.time };
    }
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

  // Rutinin saatini değiştir: kural + gelecekteki yapılmamış kopyalar birlikte güncellenir (takvim aktarımı da yeni saati alır).
  const setRecurrenceTime = useCallback(
    async (id: string, time_of_day: string | null) => {
      const { error } = await supabase.from('plan_recurrences').update({ time_of_day }).eq('id', id);
      if (error) return setError(error.message);
      await supabase.from('plan_tasks').update({ time_of_day, day_part: null, day_order: null }).eq('recurrence_id', id).is('done_at', null).gte('scheduled_date', today());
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
    () => ({ tasks, recurrences, events, hiddenEvents, hideEvent, unhideEvent, worlds, addWorld, settings, loading, error, add, update, toggleDone, remove, addRecurrence, setRecurrenceTime, removeRecurrence, reload, claudeOff, classifying, classify, needsKey, claudeOn }),
    [tasks, recurrences, events, hiddenEvents, hideEvent, unhideEvent, worlds, addWorld, settings, loading, error, add, update, toggleDone, remove, addRecurrence, setRecurrenceTime, removeRecurrence, reload, claudeOff, classifying, classify, needsKey, claudeOn]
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
      // Biten iş yalnızca kendi gününde (üstü çizili) görünür; geçmiş günden bugün bitirilen iş ekrandan kalkar.
      // Bitmemiş geçmiş işler "gecikti" etiketiyle bugüne taşınır.
      (x.done_at || x.kind === 'event' ? x.scheduled_date === t : x.scheduled_date <= t)
  );
}

// Gecikenler: önceki günlere planlanmış, hâlâ yapılmamış işler (en eskisi üstte)
export function lateTasks(tasks: Task[]): Task[] {
  const t = today();
  return tasks
    .filter((x) => x.bucket === 'plan' && x.scheduled_date != null && x.scheduled_date < t && !x.done_at && x.kind !== 'event')
    .sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!) || (a.time_of_day || '99').localeCompare(b.time_of_day || '99'));
}

// Ekranda gösterilecek başlık: Claude kısa başlık çıkardıysa o
export const label = (x: Task) => x.claude_title || x.title;

// Bir güne düşen iş etkinlikleri (yerel gün)
export function eventsOn(events: WorkEvent[], day: string): WorkEvent[] {
  return events.filter((e) => iso(new Date(e.starts_at)) === day);
}
