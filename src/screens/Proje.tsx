import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { PageCard, QuickAdd, type Page } from '../components/Pages';
import { flatten, moduleBlocks, PageView } from '../components/PageView';
import { BASICS } from '../modules';
import { addDays, DAY_SHORT, daysBetween, MONTHS, parse, today, weekdayIndex } from '../dates';
import { claude } from '../claude';
import { TravelPlan, type TravelView } from '../components/TravelPlan';
import { IrregularPlan } from '../components/IrregularPlan';
import {
  blocksOf, fmt, GROUPS, isLate, isLocked, lateDays, openStep, openSteps, projPct, RES_TYPES, sortSteps, STATUSES, stepPct, stepTasks, whereChip
} from '../projects';
import type { Decision, Project, ProjectGroup, Resource, Step, StepStatus, Task, World } from '../types';

// Proje ekranı (12 Ara, Tankut): Genel · Adımlar · Zaman çizelgesi · Notlar (notlar + kararlar + kaynaklar).
// Önce ana adımlar; sadece açık adım görevlere bölünür. Görevler Planla'ya atılabilir. Gün gün plan (seyahat) ve Bütçe korunur.

type Tab = 'genel' | 'adim' | 'zaman' | 'notlar' | 'gun' | 'butce' | 'dgider' | TravelView;
interface DayRow { id?: string; project_id: string; day: string; city: string | null; stay: string | null; items: { time: string; text: string }[] }
interface Budget { id: string; project_id: string; name: string; planned: number; spent: number; sort_order: number }

const fmtDate = (d: string) => `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()].slice(0, 3)}`;
const money = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' ₺';
const STAT_CLS: Record<StepStatus, string> = { 'Araştırılıyor': 'res', 'Planlandı': 'pl', 'Yapılıyor': 'do', 'Kontrol': 'ck', 'Tamam': 'ok' };

function DayCard({ row, onSave }: { row: DayRow; onSave: (r: DayRow) => void }) {
  const [r, setR] = useState(row);
  const [time, setTime] = useState('');
  const [text, setText] = useState('');
  useEffect(() => setR(row), [row]);
  const commit = (x: DayRow) => { setR(x); onSave(x); };
  return (
    <div className="jday">
      <div className="jday-l">
        <b>{fmtDate(r.day)} {DAY_SHORT[weekdayIndex(r.day)]}</b>
        <input className="jin" placeholder="Şehir" value={r.city || ''} onChange={(e) => setR({ ...r, city: e.target.value })} onBlur={() => onSave(r)} aria-label="Şehir" />
      </div>
      <div className="jday-r">
        {r.items.map((it, k) => (
          <div key={k} className="jact">
            <i className="mono">{it.time || '—'}</i><span>{it.text}</span>
            <button type="button" className="icon-btn" aria-label="Sil" onClick={() => commit({ ...r, items: r.items.filter((_, j) => j !== k) })}><Icon name="close" size={14} /></button>
          </div>
        ))}
        <form className="jadd" onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          commit({ ...r, items: [...r.items, { time, text: text.trim() }].sort((a, b) => (a.time || '99').localeCompare(b.time || '99')) });
          setText(''); setTime('');
        }}>
          <input type="time" className="jin jin-time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Saat" />
          <input className="jin" placeholder="+ Program ekle" value={text} onChange={(e) => setText(e.target.value)} aria-label="Program" />
        </form>
        <div className="jstay">
          <Icon name="home" size={13} />
          <input className="jin" placeholder="Konaklama" value={r.stay || ''} onChange={(e) => setR({ ...r, stay: e.target.value })} onBlur={() => onSave(r)} aria-label="Konaklama" />
          {!r.stay && r.city && <span className="pchip pchip-old">eksik</span>}
        </div>
      </div>
    </div>
  );
}

export const StatusTag = ({ s }: { s: StepStatus }) => <span className={'jst jst-' + STAT_CLS[s]}>{s}</span>;

export function Proje({ world, project, onOpen, onChange, onBack, backLabel, others, onOpenProject }: { world: World; project: Project; onOpen: (t: Task) => void; onChange: (p: Project) => void; onBack: () => void; backLabel?: string; others?: Project[]; onOpenProject?: (id: string) => void }) {
  const { tasks, add, update } = useStore();
  const [tab, setTab] = useState<Tab>(project.travel ? 'takvim' : project.irregular ? 'dgider' : 'genel');
  const [steps, setSteps] = useState<Step[]>([]);
  const [days, setDays] = useState<DayRow[]>([]);
  const [budget, setBudget] = useState<Budget[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<Page | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [closing, setClosing] = useState<Step | null>(null);
  const [critOk, setCritOk] = useState(false);
  const [editStep, setEditStep] = useState<string | null>(null);
  const [sugg, setSugg] = useState<{ title: string; done_crit: string; due_date: string | null; on: boolean }[] | null>(null);
  const [showDrawer, setShowDrawer] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2200); };

  const load = useCallback(async () => {
    const [s, d, b, p] = await Promise.all([
      supabase.from('plan_project_steps').select('*').eq('project_id', project.id).order('sort_order'),
      supabase.from('plan_project_days').select('*').eq('project_id', project.id).order('day'),
      supabase.from('plan_project_budget').select('*').eq('project_id', project.id).order('sort_order'),
      supabase.from('plan_pages').select('*').eq('project_id', project.id).order('updated_at', { ascending: false })
    ]);
    const e = s.error || d.error || b.error || p.error;
    if (e) return setErr(e.message);
    setSteps((s.data || []) as Step[]);
    setDays((d.data || []) as DayRow[]);
    setBudget(((b.data || []) as Budget[]).map((x) => ({ ...x, planned: Number(x.planned), spent: Number(x.spent) })));
    setPages((p.data || []) as Page[]);
  }, [project.id]);
  useEffect(() => { load(); }, [load]);

  const t0 = today();
  const pt = tasks.filter((t) => t.project_id === project.id);
  const drawer = pt.filter((t) => t.bucket === 'someday' && !t.done_at);
  const ordered = sortSteps(steps);
  const open = openStep(steps);
  const openIdx = open ? ordered.indexOf(open) : -1;
  const opens = openSteps(steps);
  const pct = projPct(steps, pt);
  const blocks = blocksOf(steps, pt);
  const group: ProjectGroup = project.status || 'devam';
  const decisions: Decision[] = project.decisions || [];
  const resources: Resource[] = project.resources || [];
  const loose = pt.filter((t) => !t.step_id && t.bucket !== 'someday' && !t.done_at);
  const length = project.start_date && project.end_date ? daysBetween(project.start_date, project.end_date) + 1 : null;
  const plannedSum = budget.reduce((n, b) => n + b.planned, 0);
  const spentSum = budget.reduce((n, b) => n + b.spent, 0);

  const saveProject = async (patch: Partial<Project>) => {
    onChange({ ...project, ...patch });
    const { error } = await supabase.from('plan_projects').update(patch).eq('id', project.id);
    if (error) setErr(error.message);
  };
  const saveStep = async (s: Step, patch: Partial<Step>) => {
    setSteps((xs) => xs.map((x) => (x.id === s.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_project_steps').update(patch).eq('id', s.id);
    if (error) setErr(error.message);
  };
  const addStep = async (title: string, done_crit: string | null, due_date: string | null) => {
    const last = ordered[ordered.length - 1];
    const { data, error } = await supabase.from('plan_project_steps')
      .insert({ project_id: project.id, title, done_crit, due_date, status: open ? 'Planlandı' : 'Araştırılıyor', sort_order: (last?.sort_order ?? 0) + 1 })
      .select().single();
    if (error) { setErr(error.message); return; }
    setSteps((xs) => [...xs, data as Step]);
  };
  const delStep = async (s: Step) => {
    setSteps((xs) => xs.filter((x) => x.id !== s.id));
    for (const t of stepTasks(s, pt)) update(t.id, { step_id: null });
    await supabase.from('plan_project_steps').delete().eq('id', s.id);
  };
  /** Adım sırası: adımı yeni yerine koyar, sıra 1..n olarak kaydedilir. Görev bağımlılığı ters düşerse uyarır. */
  const placeStep = (s: Step, to: number) => {
    const from = ordered.indexOf(s);
    if (from < 0 || to < 0 || to >= ordered.length || to === from) return;
    const next = [...ordered];
    next.splice(from, 1);
    next.splice(to, 0, s);
    next.forEach((x, k) => { if (x.sort_order !== k + 1) saveStep(x, { sort_order: k + 1 }); });
    const pos = new Map(next.map((x, k) => [x.id, k]));
    const clash = pt.find((t) => {
      const dep = t.depends_on && pt.find((x) => x.id === t.depends_on);
      return t.step_id && dep && dep.step_id && (pos.get(dep.step_id) ?? -1) > (pos.get(t.step_id) ?? -1);
    });
    if (clash) flash(`Dikkat: “${clash.title}”, sonraki bir adımdaki göreve bağlı`);
  };
  const moveStep = (s: Step, dir: -1 | 1) => placeStep(s, ordered.indexOf(s) + dir);
  const [dragStep, setDragStep] = useState<string | null>(null);
  const [overStep, setOverStep] = useState<string | null>(null);
  const dragProps = (s: Step, i: number) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { setDragStep(s.id); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', s.id); } catch { /* yok */ } },
    onDragOver: (e: React.DragEvent) => { if (dragStep) { e.preventDefault(); setOverStep(s.id); } },
    onDragLeave: () => setOverStep((x) => (x === s.id ? null : x)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const d = ordered.find((x) => x.id === dragStep); if (d) placeStep(d, i); setDragStep(null); setOverStep(null); },
    onDragEnd: () => { setDragStep(null); setOverStep(null); }
  });
  const arrows = (s: Step, i: number) => (
    <span className="jarrows">
      <button type="button" className="icon-btn" aria-label="Yukarı taşı" title="Yukarı taşı" disabled={i === 0} onClick={() => moveStep(s, -1)}>↑</button>
      <button type="button" className="icon-btn" aria-label="Aşağı taşı" title="Aşağı taşı" disabled={i === ordered.length - 1} onClick={() => moveStep(s, 1)}>↓</button>
    </span>
  );
  /** Tarih kaydırma: bu adım ve sonrakiler aynı gün kadar kayar (proje bitişi de). */
  const shift = (s: Step, all: boolean) => {
    const target = addDays(t0, 3);
    const delta = s.due_date ? daysBetween(s.due_date, target) : 0;
    if (!all) return saveStep(s, { due_date: target });
    ordered.slice(ordered.indexOf(s)).forEach((x) => x.due_date && saveStep(x, { due_date: addDays(x.due_date, delta) }));
    if (project.end_date) saveProject({ end_date: addDays(project.end_date, delta) });
    flash(`${ordered.length - ordered.indexOf(s)} adım ${delta} gün kaydırıldı`);
  };

  const addTask = async (title: string, step: Step | null, extra: Partial<Task> = {}) => {
    const t = await add({ title, bucket: 'project', area: world.name, project_id: project.id, step_id: step?.id ?? null, due_date: extra.due_date ?? null, from_page_id: extra.from_page_id ?? null, depends_on: extra.depends_on ?? null });
    if (step && step.status === 'Planlandı') saveStep(step, { status: 'Yapılıyor' });
    return t;
  };
  const toPlan = (t: Task) => { update(t.id, { bucket: 'plan', scheduled_date: null, plan_week: null, w_plan: true, area: t.area || world.name }); flash(`“${t.title}” Planla'ya gitti`); };
  const toggle = (t: Task) => update(t.id, { done_at: t.done_at ? null : new Date().toISOString() });

  const closeStep = async () => {
    if (!closing) return;
    const s = closing;
    setClosing(null); setCritOk(false);
    for (const t of stepTasks(s, pt)) if (!t.done_at && t.bucket === 'project') update(t.id, { bucket: 'someday' });
    await saveStep(s, { status: 'Tamam', done_at: new Date().toISOString() });
    const nx = ordered[ordered.indexOf(s) + 1];
    if (nx && nx.status === 'Planlandı') saveStep(nx, { status: 'Araştırılıyor' });
    if (!nx) { saveProject({ status: 'bitti', done_on: t0 }); flash('Tüm adımlar bitti, proje Tamamlanan’a geçti'); }
    else flash(`Açık adım artık: ${nx.title}`);
  };

  const askSteps = async () => {
    setBusy('steps'); setErr(null);
    try {
      const r = await claude<{ steps: { title: string; done_crit: string; due_date: string | null }[] }>('project', { mode: 'steps', name: project.name, goal: project.goal, done_crit: project.done_crit, world: world.name, start_date: project.start_date, end_date: project.end_date, existing: ordered.map((s) => s.title) }, 'plan-project');
      setSugg(r.steps.map((s) => ({ ...s, on: true })));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const askTasks = async (s: Step) => {
    setBusy('tasks'); setErr(null);
    try {
      const r = await claude<{ tasks: { title: string; due_date: string | null }[] }>('project', { mode: 'tasks', name: project.name, goal: project.goal, world: world.name, step: { title: s.title, done_crit: s.done_crit, due_date: s.due_date }, existing: stepTasks(s, pt).map((t) => t.title) }, 'plan-project');
      for (const x of r.tasks) await addTask(x.title, s, { due_date: x.due_date });
      flash(`${r.tasks.length} görev eklendi`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  const saveDay = async (r: DayRow) => {
    const row = { project_id: project.id, day: r.day, city: r.city || null, stay: r.stay || null, items: r.items };
    setDays((ds) => [...ds.filter((x) => x.day !== r.day), { ...r }].sort((a, b) => a.day.localeCompare(b.day)));
    const { error } = await supabase.from('plan_project_days').upsert(row, { onConflict: 'project_id,day' });
    if (error) setErr(error.message);
  };
  const tripDays: DayRow[] = [];
  if (project.start_date && project.end_date && length && length > 0 && length <= 30) {
    for (let i = 0; i < length; i++) {
      const d = addDays(project.start_date, i);
      tripDays.push(days.find((x) => x.day === d) || { project_id: project.id, day: d, city: null, stay: null, items: [] });
    }
  }
  const addBudget = async (name: string) => {
    const { data, error } = await supabase.from('plan_project_budget').insert({ project_id: project.id, name, sort_order: budget.length }).select().single();
    if (error) return setErr(error.message);
    setBudget((b) => [...b, { ...(data as Budget), planned: 0, spent: 0 }]);
  };
  const saveBudget = async (b: Budget) => {
    setBudget((bs) => bs.map((x) => (x.id === b.id ? b : x)));
    await supabase.from('plan_project_budget').update({ name: b.name, planned: b.planned, spent: b.spent }).eq('id', b.id);
  };
  const delBudget = async (b: Budget) => {
    setBudget((bs) => bs.filter((x) => x.id !== b.id));
    await supabase.from('plan_project_budget').delete().eq('id', b.id);
  };

  const newPage = async () => {
    const blocks = moduleBlocks(BASICS.find((b) => b.id === 'note')!, false);
    const f = flatten(blocks);
    const { data, error } = await supabase.from('plan_pages')
      .insert({ world_id: world.id, project_id: project.id, title: '', kind: 'note', module: 'note', blocks, items: f.items, body: f.body || null })
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    setEdit(data as Page);
  };
  const savePage = async (p: Page) => {
    const patch = { title: p.title.trim(), body: p.body, url: p.url, items: p.items, blocks: p.blocks ?? null, pinned: p.pinned, updated_at: new Date().toISOString() };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    await supabase.from('plan_pages').update(patch).eq('id', p.id);
  };
  const deletePage = async (p: Page) => {
    setEdit(null);
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    await supabase.from('plan_pages').delete().eq('id', p.id);
  };
  /** Göreve bağlı not: varsa açılır, yoksa görev adıyla yeni not açılır ve göreve bağlanır. */
  const taskNote = async (t: Task) => {
    const ex = t.from_page_id && pages.find((x) => x.id === t.from_page_id);
    if (ex) return setEdit(ex);
    const blocks = moduleBlocks(BASICS.find((b) => b.id === 'note')!, false);
    const f = flatten(blocks);
    const { data, error } = await supabase.from('plan_pages')
      .insert({ world_id: world.id, project_id: project.id, title: t.title, kind: 'note', module: 'note', blocks, items: f.items, body: f.body || null })
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    await update(t.id, { from_page_id: (data as Page).id });
    setEdit(data as Page);
  };

  if (edit) return (
    <PageView key={edit.id} page={pages.find((p) => p.id === edit.id) || edit} folders={[]} where={`${world.name} / ${project.name}`}
      onSave={savePage} onDelete={deletePage} onClose={() => setEdit(null)}
      onTask={(text) => addTask(text, open, { from_page_id: edit.id })}
      links={pt.filter((t) => t.from_page_id === edit.id).map((t) => ({ label: 'Görev: ' + t.title, onClick: () => { setTab('adim'); onOpen(t); } }))} />
  );

  const taskRow = (t: Task, list: Task[], i: number) => {
    const lk = isLocked(t, pt);
    const dep = t.depends_on ? pt.find((x) => x.id === t.depends_on) : null;
    const prev = i > 0 ? list[i - 1] : null;
    return (
      <div key={t.id} className={'jtk2' + (t.done_at ? ' is-done' : '') + (lk ? ' is-lock' : '')}>
        <button type="button" className="jchk" aria-label={t.done_at ? 'Geri al' : 'Bitti'} disabled={lk} onClick={() => toggle(t)}>{t.done_at && <Icon name="check" size={13} />}</button>
        <button type="button" className="jtk2-x" onClick={() => onOpen(t)}>{t.title}</button>
        <span className="jtk2-m">
          {lk && dep && <span className="pchip jlock"><Icon name="lock" size={11} /> Önce: {dep.title}</span>}
          <button type="button" className={'pchip-btn jfrom' + (t.from_page_id ? '' : ' jfrom-new')} title={t.from_page_id ? 'Bağlı notu aç' : 'Bu göreve not aç'} onClick={() => taskNote(t)}><Icon name="note" size={11} /> {t.from_page_id ? 'Not' : '+ Not'}</button>
          <span className={'pchip' + (t.scheduled_date === t0 ? ' jtoday' : '')}>{whereChip(t)}</span>
          {!t.done_at && t.bucket === 'project' && !lk && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => toPlan(t)}>Planla’ya at</button>}
          {!t.done_at && prev && !t.depends_on && <button type="button" className="icon-btn" title="Öncekine bağla: o bitmeden bu başlamasın" aria-label="Öncekine bağla" onClick={() => update(t.id, { depends_on: prev.id })}><Icon name="lock" size={13} /></button>}
          {!t.done_at && t.depends_on && <button type="button" className="icon-btn" title="Bağı kaldır" aria-label="Bağı kaldır" onClick={() => update(t.id, { depends_on: null })}><Icon name="unlock" size={13} /></button>}
        </span>
      </div>
    );
  };

  /** Alt proje: adım başka bir projeye bağlıysa o projeyi açan düğme. */
  const linked = (s: Step) => {
    const lp = s.link_project_id && others?.find((x) => x.id === s.link_project_id);
    if (!lp || !onOpenProject) return null;
    return <div className="jacts"><button type="button" className="btn btn-primary bbtn-sm" onClick={() => onOpenProject(lp.id)}><Icon name="project" size={13} /> {lp.name} · aç</button></div>;
  };
  const stepEditor = (s: Step) => (
    <div className="jsted">
      <label>Adım<input className="field" defaultValue={s.title} onBlur={(e) => e.target.value.trim() && saveStep(s, { title: e.target.value.trim() })} /></label>
      <label>Tamam ölçüsü<input className="field" defaultValue={s.done_crit || ''} placeholder="Ne olunca bu adım bitti?" onBlur={(e) => saveStep(s, { done_crit: e.target.value.trim() || null })} /></label>
      <label>Tarih<input type="date" className="field" value={s.due_date || ''} onChange={(e) => saveStep(s, { due_date: e.target.value || null })} /></label>
      {others && others.length > 1 && <label>Bağlı proje<select className="field" value={s.link_project_id || ''} onChange={(e) => saveStep(s, { link_project_id: e.target.value || null })}>
        <option value="">Yok</option>
        {others.filter((x) => x.id !== project.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></label>}
      <div className="jacts">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => moveStep(s, -1)}>Yukarı</button>
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => moveStep(s, 1)}>Aşağı</button>
        <button type="button" className="btn btn-ghost bbtn-sm is-danger" onClick={() => { if (window.confirm(`“${s.title}” adımı silinsin mi? Görevleri projede kalır.`)) delStep(s); }}>Adımı sil</button>
        <button type="button" className="btn btn-primary bbtn-sm" onClick={() => setEditStep(null)}>Tamam</button>
      </div>
    </div>
  );

  const stepCard = (s: Step, i: number) => {
    const done = s.status === 'Tamam';
    const isOpen = opens.includes(s);
    const ts = stepTasks(s, pt);
    const sp = stepPct(s, pt);
    const editing = editStep === s.id;
    if (!isOpen) return (
      <div key={s.id} className={'jstp' + (done ? ' is-done' : ' is-fut') + (overStep === s.id ? ' is-over' : '')} {...dragProps(s, i)}>
        <span className="jnum">{done ? <Icon name="check" size={14} /> : i + 1}</span>
        <div className="jsc">
          <div className="jsh"><b className="jst-t">{s.title}</b><StatusTag s={s.status} />{s.due_date && <span className="jsd">{fmt(s.due_date)}</span>}
            {arrows(s, i)}<button type="button" className="icon-btn" aria-label="Adımı düzenle" onClick={() => setEditStep(editing ? null : s.id)}><Icon name="more" size={15} /></button></div>
          {linked(s)}
          {!done && !s.link_project_id && <p className="jcrit">Henüz açılmadı{s.done_crit ? ' · Tamam ölçüsü: ' + s.done_crit : ''}</p>}
          {!done && !s.link_project_id && <span className="jacts"><button type="button" className="btn btn-ghost bbtn-sm" onClick={() => saveStep(s, { status: 'Yapılıyor' })}><Icon name="unlock" size={13} /> Bu adımı da aç</button></span>}
          {done && s.done_crit && <p className="jcrit"><Icon name="check" size={12} /> {s.done_crit}</p>}
          {done && ts.length > 0 && <p className="jcrit">{ts.filter((t) => t.done_at).length} görev yapıldı</p>}
          {editing && stepEditor(s)}
        </div>
      </div>
    );
    return (
      <div key={s.id} className={'jstp is-open' + (overStep === s.id ? ' is-over' : '')} {...dragProps(s, i)}>
        <span className="jnum">{i + 1}</span>
        <div className="jsc">
          <span className="jopen-k">Açık adım</span>
          <div className="jsh">
            <b className="jst-t">{s.title}</b>
            <select className={'jst jst-' + STAT_CLS[s.status]} value={s.status} aria-label="Durum" onChange={(e) => saveStep(s, { status: e.target.value as StepStatus })}>
              {STATUSES.filter((x) => x !== 'Tamam').map((x) => <option key={x}>{x}</option>)}
            </select>
            {s.due_date && <span className={'jsd' + (isLate(s) ? ' is-late' : '')}>{fmt(s.due_date)}</span>}
            {arrows(s, i)}<button type="button" className="icon-btn" aria-label="Adımı düzenle" onClick={() => setEditStep(editing ? null : s.id)}><Icon name="more" size={15} /></button>
          </div>
          {editing && stepEditor(s)}
          {linked(s)}
          {s.done_crit && <p className="jcrit"><Icon name="flag" size={12} /> <b>Tamam ölçüsü:</b> {s.done_crit}</p>}
          <div className="jsp"><span className="pbar-tr"><i style={{ width: sp + '%' }} /></span><b>Adım %{sp}</b><span className="muted small">{ts.filter((t) => t.done_at).length}/{ts.length} görev</span></div>
          {isLate(s) && (
            <div className="jslip">
              <span><b>{lateDays(s)} gün gecikti.</b> Yeni tarih {fmt(addDays(t0, 3))} olursa sonraki {ordered.length - i - 1} adım da aynı kadar kayar.</span>
              <span className="jacts"><button type="button" className="btn btn-primary bbtn-sm" onClick={() => shift(s, true)}>Hepsini kaydır</button><button type="button" className="btn btn-ghost bbtn-sm" onClick={() => shift(s, false)}>Sadece bu adım</button></span>
            </div>
          )}
          {group === 'bekle' && <div className="jslip jslip-w"><span><b>Proje bekliyor{project.wait_reason ? ': ' + project.wait_reason : ''}.</b></span><button type="button" className="btn btn-primary bbtn-sm" onClick={() => saveProject({ status: 'devam' })}>Devam ettir</button></div>}
          <div className="jtasks">{ts.length ? ts.map((t, k) => taskRow(t, ts, k)) : <p className="muted small">Bu adım henüz görevlere bölünmedi.</p>}</div>
          <QuickAdd withDate placeholder="+ Bu adıma görev" onAdd={(title, d) => addTask(title, s, { due_date: d })} />
          <div className="jacts">
            <button type="button" className="btn btn-ghost bbtn-sm" disabled={busy === 'tasks'} onClick={() => askTasks(s)}><Icon name="spark" size={13} /> {busy === 'tasks' ? 'Claude düşünüyor…' : ts.length ? 'Claude görev önersin' : 'Claude görevlere bölsün'}</button>
            <button type="button" className="btn btn-primary bbtn-sm" onClick={() => { setClosing(s); setCritOk(false); }}><Icon name="check" size={13} /> Adımı kapat</button>
          </div>
          <p className="muted small">Görev Planla’ya atılınca Planla’da “Planlanacaklar”da görünür; tarih verirsen Bugün’e ve takvime düşer.</p>
        </div>
      </div>
    );
  };

  const addStepForm = (
    <form className="jaddstep" onSubmit={(e) => {
      e.preventDefault();
      const f = e.currentTarget, g = (n: string) => (f.elements.namedItem(n) as HTMLInputElement);
      if (!g('t').value.trim()) return;
      addStep(g('t').value.trim(), g('c').value.trim() || null, g('d').value || null);
      g('t').value = ''; g('c').value = ''; g('d').value = '';
    }}>
      <input name="t" className="field" placeholder="+ Ana adım (ör. Uçak ve otel)" aria-label="Adım" />
      <input name="c" className="field" placeholder="Tamam ölçüsü" aria-label="Tamam ölçüsü" />
      <input name="d" type="date" className="field" aria-label="Adım tarihi" />
      <button className="btn btn-ghost bbtn-sm">Ekle</button>
    </form>
  );

  const gantt = () => {
    const first = project.start_date || ordered.find((s) => s.due_date)?.due_date || t0;
    const last = [project.end_date, ...ordered.map((s) => s.due_date)].filter(Boolean).sort().pop() || addDays(first, 30);
    const a = parse(first), b = parse(last);
    const s0 = new Date(a.getFullYear(), a.getMonth(), 1), s1 = new Date(b.getFullYear(), b.getMonth() + 1, 1);
    const ms: string[] = []; const c = new Date(s0);
    while (c < s1) { ms.push(MONTHS[c.getMonth()].slice(0, 3)); c.setMonth(c.getMonth() + 1); }
    const pos = (d: string) => Math.max(0, Math.min(100, (100 * (parse(d).getTime() - s0.getTime())) / (s1.getTime() - s0.getTime())));
    const tl = pos(t0);
    let prev = first;
    return (
      <section className="wbox jgantt">
        <h3 className="wbox-h">Zaman çizelgesi</h3>
        <div className="jgr jgm"><span /><span className="jgms">{ms.map((m, k) => <span key={k}>{m}</span>)}</span></div>
        {ordered.map((s) => {
          const from = prev, to = s.due_date || prev;
          prev = to;
          const x = pos(from), y = pos(to);
          return (
            <div key={s.id} className="jgr">
              <span className="jgl" title={s.title}>{s.title}</span>
              <span className="jgt">
                <i className={'jgb jst-' + STAT_CLS[s.status]} style={{ left: x + '%', width: Math.max(1.5, y - x) + '%' }} />
                {s.due_date && <span className="jgd" style={{ left: y + '%' }} />}
                {tl > 0 && tl < 100 && <span className="jgn" style={{ left: tl + '%' }} />}
              </span>
            </div>
          );
        })}
        {project.end_date && <div className="jgr"><span className="jgl">Bitiş</span><span className="jgt"><span className="jgd jgd-end" style={{ left: pos(project.end_date) + '%' }} /></span></div>}
        {!ordered.length && <p className="muted small">Adımlara tarih verince burada yatay çizelge çıkar.</p>}
        <p className="muted small">Her adım bir öncekine bağlı: biri kayarsa sonrakiler de kayar. ◆ adım bitişleri; kırmızı çizgi bugün.</p>
      </section>
    );
  };

  const tabs: [Tab, string, number | null][] = [
    ...(project.travel ? [['takvim', 'Takvim', null], ['tatiller', 'Tatiller', project.travel.trips.length || null], ['tbutce', 'Bütçe', null]] as [Tab, string, number | null][] : []),
    ...(project.irregular ? [['dgider', 'Giderler', project.irregular.items.length || null]] as [Tab, string, number | null][] : []),
    ...(project.travel || project.irregular ? [] : [['genel', 'Genel', null], ['adim', 'Adımlar', steps.length || null], ['zaman', 'Zaman çizelgesi', null]] as [Tab, string, number | null][]),
    ['notlar', 'Notlar', pages.length + resources.length + decisions.length || null],
    ...(tripDays.length && !project.travel ? [['gun', 'Gün gün plan', tripDays.length] as [Tab, string, number]] : []),
    ...((plannedSum > 0 || budget.length) && !project.travel ? [['butce', 'Bütçe', null] as [Tab, string, null]] : [])
  ];

  return (
    <div className="wmain jproj">
      <div className="jhead">
        <button type="button" className="jcrumb" onClick={onBack}><Icon name="left" size={12} /> {backLabel || world.name + ' · Proje'}</button>
        <div className="jtitle-row">
          <h1 className="h1">{project.name}</h1>
          <label className="jgrp">Grup
            <select className="field" value={group} onChange={(e) => { const g = e.target.value as ProjectGroup; saveProject({ status: g, ...(g === 'bitti' ? { done_on: t0 } : {}) }); }}>
              {GROUPS.map((g) => <option key={g.k} value={g.k}>{g.t}</option>)}
            </select>
          </label>
        </div>
        <div className="jmeta">
          <span className="jworld">{world.name} dünyası</span>
          {!project.irregular && <label className="jdate"><Icon name="week" size={14} />
            <input type="date" value={project.start_date || ''} onChange={(e) => saveProject({ start_date: e.target.value || null })} aria-label="Başlangıç" />
            –
            <input type="date" value={project.end_date || ''} onChange={(e) => saveProject({ end_date: e.target.value || null })} aria-label="Bitiş" />
          </label>}
          {project.end_date && group !== 'bitti' && !project.travel && <span className="jpill">Bitişe {daysBetween(t0, project.end_date)} gün</span>}
          {group === 'sira' && project.start_date && project.start_date > t0 && <span className="jpill">{daysBetween(t0, project.start_date)} gün sonra başlıyor</span>}
        </div>
        {!project.travel && !project.irregular && <div className="jbig">
          <div><span className="muted small">Proje ilerlemesi</span><div className="jbig-r"><span className="pbar-tr"><i style={{ width: pct + '%' }} /></span><b>%{pct}</b></div></div>
          {opens.map((o) => <div key={o.id}><span className="muted small">Açık adım: {o.title}</span><div className="jbig-r"><span className="pbar-tr jbar-s"><i style={{ width: stepPct(o, pt) + '%' }} /></span><b>%{stepPct(o, pt)}</b></div></div>)}
          {steps.length > 0 && <span className="muted small">{steps.filter((x) => x.status === 'Tamam').length}/{steps.length} adım bitti</span>}
        </div>}
      </div>

      <div className="wtabs jtabs" role="tablist">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'wtab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>{l}{n ? <small>{n}</small> : null}</button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
      {toast && <div className="jtoast" role="status">{toast}</div>}

      {project.travel && (tab === 'takvim' || tab === 'tatiller' || tab === 'tbutce') && (
        <TravelPlan travel={project.travel} view={tab} onSave={(tr) => saveProject({ travel: tr })} />
      )}

      {project.irregular && tab === 'dgider' && <IrregularPlan data={project.irregular} onSave={(d) => saveProject({ irregular: d })} />}

      {tab === 'genel' && (
        <section className="jgenel">
          <div className="jgoal">
            <label className="wbox"><span className="muted small">Amaç (tek cümle)</span><input className="jin jin-b" defaultValue={project.goal || ''} placeholder="Bu projeyi neden yapıyorum?" onBlur={(e) => e.target.value !== (project.goal || '') && saveProject({ goal: e.target.value.trim() || null })} /></label>
            <label className="wbox"><span className="muted small">Bitti ölçüsü</span><input className="jin jin-b" defaultValue={project.done_crit || ''} placeholder="Ne olunca bitti diyeceğim?" onBlur={(e) => e.target.value !== (project.done_crit || '') && saveProject({ done_crit: e.target.value.trim() || null })} /></label>
            {group === 'bekle' && <label className="wbox"><span className="muted small">Neyi bekliyor?</span><input className="jin jin-b" defaultValue={project.wait_reason || ''} placeholder="ör. Mart ikramiyesi" onBlur={(e) => saveProject({ wait_reason: e.target.value.trim() || null })} /></label>}
          </div>
          <div className="jcols">
            <div className="wbox">
              <h3 className="wbox-h">{opens.length > 1 ? `Açık adımlar (${opens.length})` : 'Açık adım'}</h3>
              {open ? (<>
                {opens.map((o) => (<div key={o.id} className="jgen-step">
                  <div className="jsh"><b className="jst-t">{o.title}</b><StatusTag s={o.status} />{o.due_date && <span className={'jsd' + (isLate(o) ? ' is-late' : '')}>{fmt(o.due_date)}</span>}</div>
                  {stepTasks(o, pt).filter((t) => !t.done_at && !isLocked(t, pt)).slice(0, 3).map((t) => <div key={t.id} className="jli"><Icon name="check" size={12} /> <span>{t.title}</span><span className="pchip">{whereChip(t)}</span></div>)}
                </div>))}
                <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setTab('adim')}>Adımlara git</button>
              </>) : steps.length ? <p className="muted small">Tüm adımlar tamam.</p> : (
                <><p className="muted small">Önce 3-7 ana adım yaz; görevlere bölme sonra.</p><button type="button" className="btn btn-primary bbtn-sm" onClick={() => setTab('adim')}>Ana adımları yaz</button></>
              )}
            </div>
            <div className="wbox">
              <h3 className="wbox-h">Tıkanıklıklar <small className="muted">{blocks.length || ''}</small></h3>
              {blocks.length ? blocks.map((b, k) => <div key={k} className={'jli jli-' + b.kind}><Icon name={b.kind === 'late' ? 'flag' : 'lock'} size={12} /> <span>{b.text}</span></div>) : <p className="muted small">Yok, yol açık.</p>}
            </div>
            <div className="wbox">
              <h3 className="wbox-h">Karar günlüğü <small className="muted">{decisions.length || ''}</small></h3>
              {decisions.slice(-3).reverse().map((d, k) => <div key={k} className="jdec"><small>{fmt(d.date)}</small><b>{d.what}</b>{d.why && <span>Neden: {d.why}</span>}</div>)}
              {!decisions.length && <p className="muted small">Henüz karar yok. Notlar sekmesinden ekle.</p>}
            </div>
            {plannedSum > 0 && <div className="wbox"><h3 className="wbox-h">Bütçe</h3><div className="pbar jbar"><span>Harcanan</span><span className="pbar-tr"><i style={{ width: Math.min(100, (spentSum / plannedSum) * 100) + '%' }} /></span><span className="pbar-v">{money(spentSum)} / {money(plannedSum)}</span></div></div>}
          </div>
        </section>
      )}

      {tab === 'adim' && (
        <section className="jsteps">
          {ordered.map((s, i) => stepCard(s, i))}
          {!ordered.length && !sugg && (
            <div className="wbox">
              <h3 className="wbox-h">Ana adımlar</h3>
              <p className="muted small">Projeyi 3-7 büyük adıma ayır. Her adıma bir “tamam ölçüsü” ve tarih ver. Sadece sıradaki adım görevlere bölünür.</p>
              <button type="button" className="btn btn-primary bbtn-sm" disabled={busy === 'steps'} onClick={askSteps}><Icon name="spark" size={13} /> {busy === 'steps' ? 'Claude düşünüyor…' : 'Claude adım önersin'}</button>
            </div>
          )}
          {sugg && (
            <div className="wbox">
              <h3 className="wbox-h">Claude’un önerdiği adımlar</h3>
              {sugg.map((s, k) => (
                <label key={k} className="jsug"><input type="checkbox" checked={s.on} onChange={() => setSugg(sugg.map((x, j) => (j === k ? { ...x, on: !x.on } : x)))} />
                  <span><b>{s.title}</b><small>Tamam ölçüsü: {s.done_crit}{s.due_date ? ' · ' + fmt(s.due_date) : ''}</small></span></label>
              ))}
              <div className="jacts">
                <button type="button" className="btn btn-primary bbtn-sm" onClick={async () => { for (const s of sugg.filter((x) => x.on)) await addStep(s.title, s.done_crit || null, s.due_date); setSugg(null); }}>Seçilenleri ekle</button>
                <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setSugg(null)}>Vazgeç</button>
              </div>
            </div>
          )}
          {addStepForm}
          {loose.length > 0 && (
            <div className="wbox">
              <h3 className="wbox-h">Adıma bağlı olmayan görevler</h3>
              {loose.map((t) => (
                <div key={t.id} className="jtk2">
                  <button type="button" className="jchk" aria-label="Bitti" onClick={() => toggle(t)} />
                  <button type="button" className="jtk2-x" onClick={() => onOpen(t)}>{t.title}</button>
                  <span className="jtk2-m">
                    <span className="pchip">{whereChip(t)}</span>
                    {ordered.length > 0 && <select className="jmini-sel" value="" aria-label="Adıma bağla" onChange={(e) => e.target.value && update(t.id, { step_id: e.target.value })}><option value="">Adıma bağla…</option>{ordered.filter((s) => s.status !== 'Tamam').map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>}
                    {t.bucket === 'project' && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => toPlan(t)}>Planla’ya at</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {drawer.length > 0 && (
            <div className="wbox">
              <button type="button" className="jdrawer" onClick={() => setShowDrawer(!showDrawer)}><Icon name="drawer" size={14} /> Çekmece: kapanan adımlardan kalanlar ({drawer.length}) <Icon name={showDrawer ? 'down' : 'right'} size={12} /></button>
              {showDrawer && drawer.map((t) => (
                <div key={t.id} className="wit">
                  <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b></button>
                  <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'project', step_id: open?.id ?? null })}>Açık adıma al</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'zaman' && gantt()}

      {tab === 'notlar' && (
        <section className="jnotes">
          <div className="wbox">
            <div className="jsec-h"><h3 className="wbox-h">Notlar</h3><button type="button" className="btn btn-primary bbtn-sm" onClick={newPage}><Icon name="plus" size={13} /> Yeni not</button></div>
            <p className="muted small">Notta bir satırın solundaki tutamaca dokun: “Görev yap” o satırı açık adıma görev yapar. Görevdeki “Not” düğmesi göreve bağlı notu açar; nottaki “Görev:” seni göreve geri götürür.</p>
            <div className="wgrid">
              {pages.map((p) => {
                const lt = pt.filter((t) => t.from_page_id === p.id);
                return (
                  <div key={p.id} className="jpg-w">
                    <PageCard p={p} onOpen={setEdit} onToggle={(pg, k) => savePage({ ...pg, items: pg.items.map((i, j) => (j === k ? { ...i, done: !i.done } : i)) })} />
                    {lt.map((t) => <button key={t.id} type="button" className="pchip-btn jpg-t" onClick={() => onOpen(t)}><Icon name="check" size={11} /> Görev: {t.title}</button>)}
                  </div>
                );
              })}
            </div>
            {!pages.length && <p className="muted small">Toplantı notu, araştırma, liste, tablo… Notlar ekranındaki aynı bloklar.</p>}
          </div>
          <div className="wbox">
            <h3 className="wbox-h">Kararlar</h3>
            {decisions.map((d, k) => (
              <div key={k} className="jdec"><small>{fmt(d.date)}</small><b>{d.what}</b>{d.why && <span>Neden: {d.why}</span>}
                <button type="button" className="icon-btn jdec-x" aria-label="Kararı sil" onClick={() => saveProject({ decisions: decisions.filter((_, j) => j !== k) })}><Icon name="close" size={13} /></button></div>
            ))}
            <form className="jaddstep" onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget, g = (n: string) => (f.elements.namedItem(n) as HTMLInputElement);
              if (!g('w').value.trim()) return;
              saveProject({ decisions: [...decisions, { what: g('w').value.trim(), why: g('y').value.trim(), date: t0 }] });
              g('w').value = ''; g('y').value = '';
            }}>
              <input name="w" className="field" placeholder="+ Karar (ne seçildi?)" aria-label="Karar" />
              <input name="y" className="field" placeholder="Neden?" aria-label="Neden" />
              <button className="btn btn-ghost bbtn-sm">Ekle</button>
            </form>
          </div>
          <div className="wbox">
            <h3 className="wbox-h">Kaynaklar</h3>
            {RES_TYPES.map((ty) => {
              const xs = resources.map((r, k) => ({ r, k })).filter(({ r }) => r.type === ty);
              if (!xs.length) return null;
              return (
                <div key={ty} className="jres-g"><small className="muted">{ty}</small>
                  {xs.map(({ r, k }) => (
                    <div key={k} className="jres">
                      <span className={'jres-i jres-' + ty.toLowerCase().replace('ü', 'u')}>{ty.slice(0, 2)}</span>
                      {r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <span>{r.title}</span>}
                      {r.url && <small className="muted ellipsis">{r.url.replace(/^https?:\/\//, '').split('/')[0]}</small>}
                      <button type="button" className="icon-btn" aria-label="Kaynağı sil" onClick={() => saveProject({ resources: resources.filter((_, j) => j !== k) })}><Icon name="close" size={13} /></button>
                    </div>
                  ))}
                </div>
              );
            })}
            <form className="jaddstep" onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget, g = (n: string) => (f.elements.namedItem(n) as HTMLInputElement);
              const v = g('u').value.trim(); if (!v) return;
              const isUrl = /^https?:\/\//i.test(v);
              const type = g('ty').value || (/github\.com/i.test(v) ? 'GitHub' : /figma\.com/i.test(v) ? 'Figma' : 'Link');
              saveProject({ resources: [...resources, { type, title: g('n').value.trim() || (isUrl ? v.replace(/^https?:\/\//i, '').split('/').slice(0, 3).join('/') : v), url: isUrl ? v : '' }] });
              g('u').value = ''; g('n').value = '';
            }}>
              <select name="ty" className="field jmini-sel" aria-label="Tür" defaultValue=""><option value="">Tür (otomatik)</option>{RES_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
              <input name="u" className="field" placeholder="+ Link yapıştır ya da ad yaz" aria-label="Link" />
              <input name="n" className="field" placeholder="Ad (isteğe bağlı)" aria-label="Ad" />
              <button className="btn btn-ghost bbtn-sm">Ekle</button>
            </form>
          </div>
        </section>
      )}

      {tab === 'gun' && (
        <section className="wsec">{tripDays.map((d) => <DayCard key={d.day} row={d} onSave={saveDay} />)}</section>
      )}

      {tab === 'butce' && (
        <section className="wbox">
          <h3 className="wbox-h">Bütçe</h3>
          <div className="jtbl-wrap">
            <table className="jtbl">
              <thead><tr><th>Kalem</th><th className="n">Plan</th><th className="n">Harcanan</th><th>Durum</th><th /></tr></thead>
              <tbody>
                {budget.map((b) => (
                  <tr key={b.id}>
                    <td><input className="jin" defaultValue={b.name} onBlur={(e) => saveBudget({ ...b, name: e.target.value || b.name })} aria-label="Kalem" /></td>
                    <td className="n"><input className="jin n" inputMode="numeric" defaultValue={b.planned || ''} onBlur={(e) => saveBudget({ ...b, planned: Number(e.target.value.replace(/\D/g, '')) || 0 })} aria-label="Plan" /></td>
                    <td className="n"><input className="jin n" inputMode="numeric" defaultValue={b.spent || ''} onBlur={(e) => saveBudget({ ...b, spent: Number(e.target.value.replace(/\D/g, '')) || 0 })} aria-label="Harcanan" /></td>
                    <td><div className={'jmini' + (b.planned > 0 && b.spent > b.planned ? ' is-over' : '')}><i style={{ width: (b.planned ? Math.min(100, (b.spent / b.planned) * 100) : 0) + '%' }} /></div></td>
                    <td><button type="button" className="icon-btn" aria-label="Kalemi sil" onClick={() => delBudget(b)}><Icon name="trash" size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>Toplam</td><td className="n">{money(plannedSum)}</td><td className="n">{money(spentSum)}</td><td /><td /></tr></tfoot>
            </table>
          </div>
          <QuickAdd placeholder="+ Kalem (ör. Uçak)" onAdd={(n) => addBudget(n)} />
        </section>
      )}

      {closing && (
        <div className="jscrim" onClick={() => setClosing(null)}>
          <div className="jmodal" role="dialog" aria-modal="true" aria-label="Adımı kapat" onClick={(e) => e.stopPropagation()}>
            <h3 className="wbox-h">“{closing.title}” kapansın mı?</h3>
            {closing.done_crit && <p className="jcrit"><Icon name="flag" size={12} /> <b>Tamam ölçüsü:</b> {closing.done_crit}</p>}
            {stepTasks(closing, pt).some((t) => !t.done_at && t.bucket === 'project') && <p className="muted small">{stepTasks(closing, pt).filter((t) => !t.done_at && t.bucket === 'project').length} açık görev Çekmece’ye gider (Planla’dakiler yerinde kalır).</p>}
            <label className="jsug"><input type="checkbox" checked={critOk} onChange={() => setCritOk(!critOk)} /> <span>Evet, ölçü karşılandı</span></label>
            <div className="jacts">
              <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setClosing(null)}>Vazgeç</button>
              <button type="button" className="btn btn-primary bbtn-sm" disabled={!critOk} onClick={closeStep}>Kapat, sıradaki adımı aç</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
