import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { addDays, daysBetween, today } from '../dates';
import { claude } from '../claude';
import { blocksOf, fmt, GROUPS, groupOf, isLate, lateDays, openStep, openSteps, projPct, sortSteps, stepPct } from '../projects';
import type { Project, ProjectGroup, Step, Task } from '../types';
import { Proje, StatusTag } from './Proje';

// Projeler ana ekranı (12 Ara, Tankut): Haftalık bakış şeridi + 4 grup (Devam eden, Sıradaki, Bekleyen, Tamamlanan).
// Yeni proje: 1 Amaç + bitti ölçüsü, 2 Dünya + tarih + ne zaman başlıyor, 3 ana adımlar (yaz ya da Claude önersin).

interface Wz { s: number; name: string; goal: string; done: string; world: string; start: string; end: string; grp: ProjectGroup; steps: { title: string; done_crit: string; due_date: string | null }[] }

export function Projeler({ onOpen }: { onOpen: (t: Task) => void }) {
  const { tasks, worlds } = useStore();
  const [projects, setProjects] = useState<Project[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  // Açılan projeler yığını: ana proje > alt proje (adım bağlantısıyla açılır), geri dönünce bir üst.
  const [stack, setStack] = useState<string[]>([]);
  const sel = stack.length ? stack[stack.length - 1] : null;
  const setSel = (id: string | null) => setStack(id ? [id] : []);
  const [wz, setWz] = useState<Wz | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [stepIn, setStepIn] = useState('');

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      supabase.from('plan_projects').select('*').eq('archived', false).order('created_at'),
      supabase.from('plan_project_steps').select('*').order('sort_order')
    ]);
    if (p.error || s.error) return setErr((p.error || s.error)!.message);
    setProjects((p.data || []) as Project[]);
    setSteps((s.data || []) as Step[]);
  }, []);
  useEffect(() => { load(); }, [load, sel]);

  const t0 = today();
  const live = worlds.filter((w) => !w.archived);
  const cur = projects.find((p) => p.id === sel);
  const curWorld = cur && worlds.find((w) => w.id === cur.world_id);
  const parent = stack.length > 1 ? projects.find((p) => p.id === stack[stack.length - 2]) : null;
  if (cur && curWorld) return <Proje key={cur.id} world={curWorld} project={cur} onOpen={onOpen} backLabel={parent ? parent.name : 'Projeler'} onBack={() => setStack((xs) => xs.slice(0, -1))} onChange={(np) => setProjects((ps) => ps.map((x) => (x.id === np.id ? np : x)))}
    others={projects} onOpenProject={(id) => setStack((xs) => [...xs, id])} />;

  // Bir adıma bağlı projeler (alt projeler) listede ayrı görünmez; ana projesinin içinden açılır.
  const childIds = new Set(steps.map((s) => s.link_project_id).filter(Boolean) as string[]);
  const shown = projects.filter((p) => !childIds.has(p.id));

  const stepsOf = (p: Project) => sortSteps(steps.filter((s) => s.project_id === p.id));
  const tasksOf = (p: Project) => tasks.filter((t) => t.project_id === p.id);
  const active = shown.filter((p) => groupOf(p) === 'devam');
  const allBlocks = shown.filter((p) => groupOf(p) === 'devam' || groupOf(p) === 'bekle').flatMap((p) => blocksOf(stepsOf(p), tasksOf(p)));

  const card = (p: Project) => {
    const st = stepsOf(p), ts = tasksOf(p), g = groupOf(p);
    const w = worlds.find((x) => x.id === p.world_id);
    const o = openStep(st), pct = projPct(st, ts);
    if (g === 'bitti') return (
      <button key={p.id} type="button" className="jpc jpc-mini" onClick={() => setSel(p.id)}><b>{p.name}</b>{p.done_on && <span className="jst jst-ok">{fmt(p.done_on)}</span>}</button>
    );
    let line: JSX.Element | null = null;
    if (g === 'sira' && p.start_date) line = <span className="jpc-d"><Icon name="week" size={13} /> Başlıyor: {fmt(p.start_date)} · {Math.max(0, daysBetween(t0, p.start_date))} gün</span>;
    else if (g === 'bekle') line = <span className="jpc-d jpc-w">‖ {p.wait_reason || 'Bekliyor'}</span>;
    else if (o && isLate(o)) line = <span className="jpc-d jpc-late"><Icon name="flag" size={13} /> {o.title}: {lateDays(o)} gün gecikti</span>;
    else if (o?.due_date) line = <span className="jpc-d"><Icon name="flag" size={13} /> {o.title} · {fmt(o.due_date)}</span>;
    return (
      <button key={p.id} type="button" className="jpc" onClick={() => setSel(p.id)}>
        <span className="jpc-w0">{w?.name}{p.end_date ? ' · bitiş ' + fmt(p.end_date) : ''}</span>
        <b className="jpc-n">{p.name}</b>
        {o ? <span className="jpc-s">Adım {st.indexOf(o) + 1}/{st.length}: <b>{o.title}</b> <StatusTag s={o.status} />{openSteps(st).length > 1 && <span className="muted"> +{openSteps(st).length - 1} açık adım</span>}</span> : <span className="jpc-s muted">{st.length ? 'Tüm adımlar tamam' : 'Ana adımlar yazılmadı'}</span>}
        <span className="jpc-p"><span className="pbar-tr"><i style={{ width: pct + '%' }} /></span><b>%{pct}</b></span>
        {line}
      </button>
    );
  };

  const create = async () => {
    if (!wz) return;
    const w = live.find((x) => x.name === wz.world) || live[0];
    if (!w) return setErr('Önce bir dünya aç.');
    const { data, error } = await supabase.from('plan_projects').insert({
      world_id: w.id, name: wz.name.trim() || 'Yeni proje', goal: wz.goal.trim() || null, done_crit: wz.done.trim() || null,
      start_date: wz.start || null, end_date: wz.end || null, status: wz.grp
    }).select().single();
    if (error) return setErr(error.message);
    const p = data as Project;
    if (wz.steps.length) {
      const rows = wz.steps.map((s, i) => ({ project_id: p.id, title: s.title, done_crit: s.done_crit || null, due_date: s.due_date, sort_order: i + 1, status: i === 0 ? 'Araştırılıyor' : 'Planlandı' }));
      const r = await supabase.from('plan_project_steps').insert(rows);
      if (r.error) setErr(r.error.message);
    }
    setWz(null);
    setProjects((ps) => [...ps, p]);
    setSel(p.id);
  };
  const suggest = async () => {
    if (!wz) return;
    setBusy(true); setErr(null);
    try {
      const r = await claude<{ steps: Wz['steps'] }>('project', { mode: 'steps', name: wz.name, goal: wz.goal, done_crit: wz.done, world: wz.world, start_date: wz.start || t0, end_date: wz.end || null, existing: wz.steps.map((s) => s.title) }, 'plan-project');
      setWz({ ...wz, steps: [...wz.steps, ...r.steps] });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="screen jprojs">
      <header className="jprojs-h">
        <h1 className="h1">Projeler</h1>
        <button type="button" className="btn btn-primary" onClick={() => setWz({ s: 0, name: '', goal: '', done: '', world: live[0]?.name || '', start: t0, end: '', grp: 'devam', steps: [] })}><Icon name="plus" size={15} /> Yeni proje</button>
      </header>
      {err && <p className="error">{err}</p>}

      {projects.length > 0 && (
        <section className="jweek" aria-label="Haftalık bakış">
          <div className="jweek-k">Haftalık bakış{new Date().getDay() === 0 ? ' · bugün Pazar' : ''}</div>
          <div className="jweek-t">{active.length} proje devam ediyor{allBlocks.length ? `, ${allBlocks.length} tıkanıklık var` : ', tıkanıklık yok'}</div>
          <ul>
            {active.map((p) => { const os = openSteps(stepsOf(p)); return <li key={p.id}>{p.name}: {os.length ? os.map((o, k) => <span key={o.id}>{k ? '; ' : 'açık adım '}<b>{o.title}</b>, %{stepPct(o, tasksOf(p))}{o.due_date ? ', ' + fmt(o.due_date) : ''}</span>) : 'adım yok'}</li>; })}
            {allBlocks.slice(0, 4).map((b, k) => <li key={'b' + k}>{b.text}</li>)}
            {shown.filter((p) => groupOf(p) === 'sira').map((p) => <li key={p.id}>Sırada: {p.name}{p.start_date ? ', ' + fmt(p.start_date) + ' başlıyor' : ''}</li>)}
          </ul>
        </section>
      )}

      <div className="jgroups">
        {GROUPS.map((g) => {
          const ps = shown.filter((p) => groupOf(p) === g.k);
          return (
            <section key={g.k} className={'jgroup jgroup-' + g.k}>
              <h2 className="jgroup-h"><i />{g.t}<small>{ps.length}</small></h2>
              <p className="muted small">{g.why}</p>
              {ps.map(card)}
              {!ps.length && <p className="jempty">Boş</p>}
            </section>
          );
        })}
      </div>

      {wz && (
        <div className="jscrim" onClick={() => setWz(null)}>
          <div className="jmodal" role="dialog" aria-modal="true" aria-label="Yeni proje" onClick={(e) => e.stopPropagation()}>
            <div className="jdots">{[0, 1, 2].map((i) => <i key={i} className={i <= wz.s ? 'is-on' : ''} />)}</div>
            {wz.s === 0 && (<>
              <h3 className="wbox-h">1. Amaç</h3>
              <label className="jfld">Proje adı<input className="field" autoFocus value={wz.name} onChange={(e) => setWz({ ...wz, name: e.target.value })} placeholder="ör. Madrid seyahati" /></label>
              <label className="jfld">Amaç, tek cümle<input className="field" value={wz.goal} onChange={(e) => setWz({ ...wz, goal: e.target.value })} placeholder="Neden yapıyorum?" /></label>
              <label className="jfld">Bitti ölçüsü<input className="field" value={wz.done} onChange={(e) => setWz({ ...wz, done: e.target.value })} placeholder="Ne olunca bitti diyeceğim?" /><small className="muted">Sonunda bununla kontrol edilir.</small></label>
            </>)}
            {wz.s === 1 && (<>
              <h3 className="wbox-h">2. Dünya ve tarih</h3>
              <div className="jfld">Dünya<div className="jchips">{live.map((w) => <button key={w.id} type="button" className={wz.world === w.name ? 'is-on' : ''} onClick={() => setWz({ ...wz, world: w.name })}>{w.name}</button>)}</div></div>
              <div className="jfld">Ne zaman başlıyor?<div className="jchips">{([['devam', 'Şimdi'], ['sira', 'Sonra, tarihli'], ['bekle', 'Bekliyor']] as [ProjectGroup, string][]).map(([k, l]) => <button key={k} type="button" className={wz.grp === k ? 'is-on' : ''} onClick={() => setWz({ ...wz, grp: k, start: k === 'devam' ? t0 : wz.start })}>{l}</button>)}</div></div>
              <div className="jrow2">
                <label className="jfld">Başlangıç<input type="date" className="field" value={wz.start} onChange={(e) => setWz({ ...wz, start: e.target.value })} /></label>
                <label className="jfld">Bitiş<input type="date" className="field" value={wz.end} onChange={(e) => setWz({ ...wz, end: e.target.value })} /></label>
              </div>
            </>)}
            {wz.s === 2 && (<>
              <h3 className="wbox-h">3. Ana adımlar</h3>
              <p className="muted small">Önce 3-7 büyük adım, sırayla. Görevlere bölme sonra, sadece açık adımda.</p>
              {wz.steps.map((s, i) => (
                <div key={i} className="jwst"><span>{i + 1}</span><span><b>{s.title}</b>{s.done_crit && <small>Tamam ölçüsü: {s.done_crit}</small>}</span>
                  <input type="date" className="field jmini-sel" value={s.due_date || ''} aria-label="Adım tarihi" onChange={(e) => setWz({ ...wz, steps: wz.steps.map((x, j) => (j === i ? { ...x, due_date: e.target.value || null } : x)) })} />
                  <button type="button" className="icon-btn" aria-label="Adımı çıkar" onClick={() => setWz({ ...wz, steps: wz.steps.filter((_, j) => j !== i) })}><Icon name="close" size={13} /></button></div>
              ))}
              {!wz.steps.length && <p className="jempty">Henüz adım yok.</p>}
              <form className="jaddstep" onSubmit={(e) => { e.preventDefault(); if (!stepIn.trim()) return; const last = wz.steps[wz.steps.length - 1]?.due_date || wz.start || t0; setWz({ ...wz, steps: [...wz.steps, { title: stepIn.trim(), done_crit: '', due_date: addDays(last, 14) }] }); setStepIn(''); }}>
                <input className="field" value={stepIn} onChange={(e) => setStepIn(e.target.value)} placeholder="Adım yaz" aria-label="Adım" />
                <button className="btn btn-ghost bbtn-sm">Ekle</button>
              </form>
              <button type="button" className="btn btn-ghost bbtn-sm" disabled={busy} onClick={suggest}><Icon name="spark" size={13} /> {busy ? 'Claude düşünüyor…' : 'Claude önersin'}</button>
            </>)}
            <div className="jacts jacts-end">
              <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => (wz.s ? setWz({ ...wz, s: wz.s - 1 }) : setWz(null))}>{wz.s ? 'Geri' : 'Vazgeç'}</button>
              {wz.s < 2
                ? <button type="button" className="btn btn-primary bbtn-sm" disabled={wz.s === 0 && !wz.name.trim()} onClick={() => setWz({ ...wz, s: wz.s + 1 })}>İleri</button>
                : <button type="button" className="btn btn-primary bbtn-sm" onClick={create}>Projeyi oluştur</button>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
