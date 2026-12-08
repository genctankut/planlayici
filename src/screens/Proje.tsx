import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { KIND_LABEL, PageCard, QuickAdd, type Kind, type Page } from '../components/Pages';
import { flatten, moduleBlocks, PageView } from '../components/PageView';
import { BASICS } from '../modules';
import { addDays, DAY_SHORT, daysBetween, MONTHS, parse, today, weekdayIndex } from '../dates';
import type { Project, Task, World } from '../types';

// Proje ekranı (ör. Seyahat > Japonya 2027): Genel bakış, Görevler panosu, Gün gün plan, Bütçe, Notlar, Çekmece.

type Tab = 'genel' | 'gorev' | 'gun' | 'butce' | 'notlar' | 'cekmece';
interface DayRow { id?: string; project_id: string; day: string; city: string | null; stay: string | null; items: { time: string; text: string }[] }
interface Budget { id: string; project_id: string; name: string; planned: number; spent: number; sort_order: number }

const fmtDate = (d: string) => `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()].slice(0, 3)}`;
const money = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' ₺';
const lane = (t: Task): 'todo' | 'doing' | 'done' => (t.done_at ? 'done' : t.project_stage === 'doing' ? 'doing' : 'todo');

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

export function Proje({ world, project, onOpen, onChange, onBack }: { world: World; project: Project; onOpen: (t: Task) => void; onChange: (p: Project) => void; onBack: () => void }) {
  const { tasks, add, update } = useStore();
  const [tab, setTab] = useState<Tab>('genel');
  const [days, setDays] = useState<DayRow[]>([]);
  const [budget, setBudget] = useState<Budget[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<Page | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [d, b, p] = await Promise.all([
      supabase.from('plan_project_days').select('*').eq('project_id', project.id).order('day'),
      supabase.from('plan_project_budget').select('*').eq('project_id', project.id).order('sort_order'),
      supabase.from('plan_pages').select('*').eq('project_id', project.id).order('updated_at', { ascending: false })
    ]);
    const e = d.error || b.error || p.error;
    if (e) return setErr(e.message);
    setDays((d.data || []) as DayRow[]);
    setBudget(((b.data || []) as Budget[]).map((x) => ({ ...x, planned: Number(x.planned), spent: Number(x.spent) })));
    setPages((p.data || []) as Page[]);
  }, [project.id]);
  useEffect(() => { load(); }, [load]);

  const pt = tasks.filter((t) => t.project_id === project.id);
  const active = pt.filter((t) => t.bucket !== 'someday');
  const drawer = pt.filter((t) => t.bucket === 'someday' && !t.done_at);
  const doneN = active.filter((t) => t.done_at).length;
  const pct = active.length ? Math.round((doneN / active.length) * 100) : 0;
  const openTasks = active.filter((t) => !t.done_at);
  const withDue = openTasks.filter((t) => t.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const t0 = today();
  const countdown = project.start_date ? daysBetween(t0, project.start_date) : null;
  const length = project.start_date && project.end_date ? daysBetween(project.start_date, project.end_date) + 1 : null;
  const plannedSum = budget.reduce((n, b) => n + b.planned, 0);
  const spentSum = budget.reduce((n, b) => n + b.spent, 0);

  const saveProject = async (patch: Partial<Project>) => {
    onChange({ ...project, ...patch });
    const { error } = await supabase.from('plan_projects').update(patch).eq('id', project.id);
    if (error) setErr(error.message);
  };
  const toWeek = (t: Task) => update(t.id, { bucket: 'plan', scheduled_date: null, area: world.name, w_plan: true });
  const move = (t: Task, to: 'todo' | 'doing' | 'done') => {
    if (to === 'done') update(t.id, { done_at: new Date().toISOString() });
    else update(t.id, { done_at: null, project_stage: to });
  };
  const addTask = (title: string, due: string | null, stage: 'todo' | 'doing' = 'todo') =>
    add({ title, bucket: 'project', area: world.name, project_id: project.id, due_date: due }).then((t) => {
      if (t && stage !== 'todo') update(t.id, { project_stage: stage });
    });

  const saveDay = async (r: DayRow) => {
    const row = { project_id: project.id, day: r.day, city: r.city || null, stay: r.stay || null, items: r.items };
    setDays((ds) => [...ds.filter((x) => x.day !== r.day), { ...r }].sort((a, b) => a.day.localeCompare(b.day)));
    const { error } = await supabase.from('plan_project_days').upsert(row, { onConflict: 'project_id,day' });
    if (error) setErr(error.message);
  };
  const tripDays: DayRow[] = [];
  if (project.start_date && project.end_date && length && length > 0 && length <= 90) {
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

  const newPage = async (kind: Kind) => {
    const { data, error } = await supabase.from('plan_pages')
      .insert((() => { const blocks = moduleBlocks(BASICS.find((b) => b.id === kind)!, false); const f = flatten(blocks); return { world_id: world.id, project_id: project.id, title: '', kind, module: kind, blocks, items: f.items, body: f.body || null }; })())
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

  const status: string[] = [];
  if (withDue[0]) status.push(`Sıradaki son tarih: ${withDue[0].title} (${fmtDate(withDue[0].due_date!)}).`);
  const missingStay = tripDays.filter((d) => d.city && !d.stay).length;
  if (missingStay) status.push(`${missingStay} gece için konaklama eksik.`);
  const over = budget.filter((b) => b.planned > 0 && b.spent > b.planned);
  if (over.length) status.push(`${over.map((b) => b.name).join(', ')} kalemi planı aştı.`);
  if (plannedSum > 0) status.push(`Bütçe planın %${Math.round((spentSum / plannedSum) * 100)}'inde.`);
  if (!status.length) status.push(openTasks.length ? `${openTasks.length} açık görev var.` : 'Görev ekleyerek başla.');

  const lanes: ['todo' | 'doing' | 'done', string][] = [['todo', 'Yapılacak'], ['doing', 'Sürüyor'], ['done', 'Bitti']];

  if (edit) return <PageView key={edit.id} page={pages.find((p) => p.id === edit.id) || edit} folders={[]} where={`${world.name} / ${project.name}`} onSave={savePage} onDelete={deletePage} onClose={() => setEdit(null)} />;
  return (
    <div className="wmain">
      <div className="jhead">
        <button type="button" className="jcrumb" onClick={onBack}><Icon name="left" size={12} /> {world.name} · Proje</button>
        <h1 className="h1">{project.name}</h1>
        <div className="jmeta">
          <label className="jdate"><Icon name="week" size={14} />
            <input type="date" value={project.start_date || ''} onChange={(e) => saveProject({ start_date: e.target.value || null })} aria-label="Başlangıç" />
            –
            <input type="date" value={project.end_date || ''} onChange={(e) => saveProject({ end_date: e.target.value || null })} aria-label="Bitiş" />
            {length && length > 0 && <span>· {length} gün</span>}
          </label>
          {countdown !== null && countdown > 0 && <span className="jpill">{countdown} gün kaldı</span>}
          <div className="jprog"><span className="pbar-tr"><i style={{ width: pct + '%' }} /></span><b>%{pct} tamam</b></div>
        </div>
      </div>

      <div className="wstatus">
        <span className="wk">Bu projede şimdi</span>
        <ul>{status.map((s) => <li key={s}>{s}</li>)}</ul>
      </div>

      <div className="wtabs jtabs" role="tablist">
        {([['genel', 'Genel bakış', null], ['gorev', 'Görevler', openTasks.length], ['gun', 'Gün gün plan', tripDays.length || null], ['butce', 'Bütçe', null], ['notlar', 'Notlar', pages.length], ['cekmece', 'Çekmece', drawer.length]] as [Tab, string, number | null][]).map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'wtab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>{l}{n ? <small>{n}</small> : null}</button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}

      {tab === 'genel' && (
        <section className="wplan">
          <div className="wbox">
            <h3 className="wbox-h">Sıradaki işler</h3>
            {openTasks.length === 0 && <p className="muted small">Açık görev yok.</p>}
            {[...withDue, ...openTasks.filter((t) => !t.due_date)].slice(0, 6).map((t) => (
              <div key={t.id} className="wit">
                <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b>{t.due_date && <span>{fmtDate(t.due_date)}{t.due_date <= addDays(t0, 7) ? ' · yakın' : ''}</span>}</button>
                {t.bucket === 'project' ? <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => toWeek(t)}>Haftaya al</button> : <span className="pchip">Haftada</span>}
              </div>
            ))}
          </div>
          <div className="wbox">
            <h3 className="wbox-h">Proje takvimi</h3>
            {[...withDue.map((t) => ({ k: t.id, d: t.due_date!, x: t.title })), ...(project.start_date ? [{ k: 's', d: project.start_date, x: 'Başlangıç' }] : []), ...(project.end_date ? [{ k: 'e', d: project.end_date, x: 'Bitiş' }] : [])]
              .sort((a, b) => a.d.localeCompare(b.d))
              .map((r) => <div key={r.k} className="jrow"><span className="mono jrow-d">{fmtDate(r.d)}</span><span className="ellipsis">{r.x}</span></div>)}
            {!withDue.length && !project.start_date && <p className="muted small">Görevlere son tarih ekleyince burada sıralanır.</p>}
          </div>
          <div className="wbox">
            <h3 className="wbox-h">Bütçe özeti</h3>
            {plannedSum === 0 ? <p className="muted small">Bütçe sekmesinden kalem ekle.</p> : (
              <div className="pbar jbar"><span>Harcanan</span><span className="pbar-tr"><i style={{ width: Math.min(100, (spentSum / plannedSum) * 100) + '%' }} /></span><span className="pbar-v">{money(spentSum)} / {money(plannedSum)}</span></div>
            )}
          </div>
        </section>
      )}

      {tab === 'gorev' && (
        <section className="jboard">
          {lanes.map(([k, h]) => {
            const items = active.filter((t) => lane(t) === k).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'));
            return (
              <div key={k} className="jlane">
                <h3 className="jlane-h">{h}<span>{items.length}</span></h3>
                {items.map((t) => (
                  <div key={t.id} className={'jtk' + (k === 'done' ? ' is-done' : '')}>
                    <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b></button>
                    <div className="pmeta-row">
                      {t.due_date && <span className={'pchip' + (!t.done_at && t.due_date <= addDays(t0, 7) ? ' pchip-old' : '')}>{fmtDate(t.due_date)}</span>}
                      {t.bucket === 'plan' && !t.done_at && <span className="pchip pchip-claude">{t.scheduled_date ? 'Takvimde ' + fmtDate(t.scheduled_date) : 'Haftada'}</span>}
                    </div>
                    <div className="pacts">
                      {k !== 'todo' && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => move(t, k === 'done' ? 'doing' : 'todo')}>← Geri</button>}
                      {k !== 'done' && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => move(t, k === 'todo' ? 'doing' : 'done')}>{k === 'todo' ? 'Başla →' : 'Bitti'}</button>}
                      {k !== 'done' && t.bucket === 'project' && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => toWeek(t)}>Haftaya al</button>}
                    </div>
                  </div>
                ))}
                {k !== 'done' && <QuickAdd withDate placeholder="+ Görev" onAdd={(title, d) => addTask(title, d, k)} />}
              </div>
            );
          })}
        </section>
      )}

      {tab === 'gun' && (
        <section className="wsec">
          {tripDays.length === 0 ? (
            <p className="muted">Gün gün plan için yukarıdan başlangıç ve bitiş tarihini seç (en çok 90 gün).</p>
          ) : (
            tripDays.map((d) => <DayCard key={d.day} row={d} onSave={saveDay} />)
          )}
        </section>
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

      {tab === 'notlar' && (
        <section className="wsec">
          <div className="wgrid">
            {pages.map((p) => <PageCard key={p.id} p={p} onOpen={setEdit} onToggle={(pg, k) => savePage({ ...pg, items: pg.items.map((i, j) => (j === k ? { ...i, done: !i.done } : i)) })} />)}
            {!pages.length && <p className="muted small">Gidilecek yerler, valiz listesi, otel karşılaştırması, linkler…</p>}
          </div>
          <div className="wnewpg">
            <span className="muted small">Yeni sayfa:</span>
            {(['note', 'checklist', 'table', 'link'] as Kind[]).map((k) => (
              <button key={k} type="button" className="btn btn-ghost bbtn-sm" onClick={() => newPage(k)}><Icon name="plus" size={13} /> {KIND_LABEL[k]}</button>
            ))}
          </div>
        </section>
      )}

      {tab === 'cekmece' && (
        <section className="wbox">
          <h3 className="wbox-h">Belki yaparız</h3>
          {drawer.map((t) => (
            <div key={t.id} className="wit">
              <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b></button>
              <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'project', project_stage: 'todo' })}>Plana al</button>
            </div>
          ))}
          {!drawer.length && <p className="muted small">Çekmece boş.</p>}
          <QuickAdd placeholder="+ Belki yaparız" onAdd={(title) => add({ title, bucket: 'someday', area: world.name, project_id: project.id })} />
        </section>
      )}

    </div>
  );
}
