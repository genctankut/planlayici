import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { Icon } from '../components/Icon';
import { pageLabel, PageCard, PageSheet, QuickAdd, type Folder, type Page } from '../components/Pages';
import { NewPagePicker } from '../components/NewPage';
import { firstUrl, LinkChip } from '../components/LinkChip';
import type { Module } from '../modules';
import { daysBetween, iso, MONTHS, parse, today, DAY_SHORT } from '../dates';
import { describe, weeklyRule } from '../recurrence';
import type { Project, Task, World } from '../types';
import { Proje } from './Proje';
import { ago, claude, ClaudeError, loadClaude, type WorldBrief } from '../claude';

// Dünya ekranı: solda dünyalar; açık dünyanın altında sayfaları (Notion gibi), kullanıcının açtığı klasörler ve projeler.
// Sağda seçili dünyanın Kaynak / Plan / Çekmece sekmeleri. Hazır klasör açılmaz; klasörü kullanıcı açar.
const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
type Tab = 'kaynak' | 'plan' | 'cekmece';

const age = (t: Task) => daysBetween(iso(new Date([t.created_at, t.updated_at].filter(Boolean).sort().pop()!)), today());

export function Dunya({ onOpen }: { onOpen: (t: Task) => void }) {
  const { worlds, tasks, recurrences, update, remove, add, addWorld, addRecurrence, removeRecurrence, claudeOff } = useStore();
  const [wid, setWid] = useState<string | null>(() => { try { return localStorage.getItem('dunya-secili'); } catch { return null; } });
  const world: World | undefined = worlds.find((w) => w.id === wid) || worlds[0];
  const [openSide, setOpenSide] = useState(true);
  const [fold, setFold] = useState<string>(''); // '' = ana sayfa
  const [projects, setProjects] = useState<Project[]>([]);
  const [pid, setPid] = useState<string | null>(null);
  const [newProject, setNewProject] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('kaynak');
  const [folders, setFolders] = useState<Folder[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [edit, setEdit] = useState<Page | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null | false>(false); // false = kapalı, null = klasörsüz, id = klasör
  const [shut, setShut] = useState<Set<string>>(new Set()); // kapalı klasörler
  const [newWorld, setNewWorld] = useState<string | null>(null);
  const [changeId, setChangeId] = useState<string | null>(null);
  const [toTable, setToTable] = useState<string | null>(null);
  const [rTitle, setRTitle] = useState('');
  const [rDays, setRDays] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [wb, setWb] = useState<WorldBrief | null>(null);
  const [wbBusy, setWbBusy] = useState(false);
  const [q, setQ] = useState('');
  const [qa, setQa] = useState<{ q: string; a: string } | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => { if (world) try { localStorage.setItem('dunya-secili', world.id); } catch { /* yok */ } }, [world]);

  const load = useCallback(async (w: World) => {
    setErr(null);
    const [f, p, pr] = await Promise.all([
      supabase.from('plan_folders').select('*').eq('world_id', w.id).order('sort_order'),
      supabase.from('plan_pages').select('*').eq('world_id', w.id).is('project_id', null).order('updated_at', { ascending: false }),
      supabase.from('plan_projects').select('*').eq('world_id', w.id).eq('archived', false).order('created_at')
    ]);
    setProjects((pr.data || []) as Project[]);
    if (f.error || p.error) return setErr((f.error || p.error)!.message);
    const fs = (f.data || []) as Folder[];
    setFolders(fs.sort((a, b) => a.sort_order - b.sort_order));
    setPages((p.data || []) as Page[]);
  }, []);

  useEffect(() => { if (world) load(world); }, [world?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    setWb(null); setQa(null); setQ('');
    if (world) loadClaude<WorldBrief>('world', world.name).then((b) => live && setWb(b));
    return () => { live = false; };
  }, [world?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshBrief = async () => {
    if (!world) return;
    setWbBusy(true); setErr(null);
    try { setWb(await claude<WorldBrief>('world', { world: world.name })); }
    catch (e) { setErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.'); }
    finally { setWbBusy(false); }
  };
  const askClaude = async () => {
    const question = q.trim();
    if (!question || !world) return;
    setAsking(true); setErr(null);
    try {
      const r = await claude<{ answer: string }>('ask', { question, world: world.name });
      setQa({ q: question, a: r.answer }); setQ('');
    } catch (e) { setErr(e instanceof ClaudeError ? e.message : 'Claude şu an cevap veremedi.'); }
    finally { setAsking(false); }
  };

  const open = tasks.filter((t) => !t.done_at && world && t.area === world.name);
  const review = open.filter((t) => t.needs_review || t.w_inbox).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const planDated = open.filter((t) => t.bucket === 'plan' && t.scheduled_date && !t.recurrence_id).sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!));
  const planLoose = open.filter((t) => t.bucket === 'plan' && !t.scheduled_date && !t.needs_review && !t.w_inbox);
  const drawer = open.filter((t) => t.bucket === 'someday' && !t.needs_review && !t.w_inbox && !t.project_id).sort((a, b) => age(b) - age(a));
  const routines = recurrences.filter((r) => world && r.area === world.name);
  const archive = folders.find((f) => f.is_archive);
  const visiblePages = pages.filter((p) => !archive || p.folder_id !== archive.id);
  const newPages = pages.filter((p) => p.claude_new);
  const foundDates = (wb?.dates || []).filter((d) => !open.some((t) => t.scheduled_date === d.date && t.title === d.title));

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (!t.done_at && t.area && t.bucket !== 'inbox') m.set(t.area, (m.get(t.area) || 0) + 1);
    return m;
  }, [tasks]);

  const months = useMemo(() => {
    const t0 = parse(today());
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(t0.getFullYear(), t0.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return { key, label: MONTH_SHORT[d.getMonth()] + (d.getMonth() === 0 || i === 0 ? ' ' + String(d.getFullYear()).slice(2) : ''), items: planDated.filter((t) => t.scheduled_date!.startsWith(key)) };
    });
  }, [planDated]);

  const project = projects.find((x) => x.id === pid) || null;
  if (!world) return <section className="screen"><p className="muted">Dünyalar yükleniyor…</p></section>;

  const newPage = async (m: Module, folder: string | null) => {
    setPicker(false);
    if (m.go === 'plan') { setTab('plan'); setPid(null); return; }
    const { data, error } = await supabase.from('plan_pages')
      .insert({ world_id: world.id, folder_id: folder, title: m.id === 'note' ? 'Yeni not' : m.title, kind: m.kind, module: m.id, items: m.items || [], body: m.body || null })
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    setEdit(data as Page);
  };
  const savePage = async (p: Page) => {
    const patch = { title: p.title.trim() || 'Adsız', folder_id: p.folder_id, body: p.body, url: p.url, items: p.items, pinned: p.pinned, claude_new: !!p.claude_new, updated_at: new Date().toISOString() };
    setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from('plan_pages').update(patch).eq('id', p.id);
    if (error) setErr(error.message);
  };
  const deletePage = async (p: Page) => {
    setEdit(null);
    setPages((ps) => ps.filter((x) => x.id !== p.id));
    await supabase.from('plan_pages').delete().eq('id', p.id);
  };
  const toggleCheck = async (p: Page, k: number) => {
    const items = p.items.map((i, j) => (j === k ? { ...i, done: !i.done } : i));
    await savePage({ ...p, items });
  };
  const addFolder = async (name: string) => {
    const { data, error } = await supabase.from('plan_folders').insert({ world_id: world.id, name, sort_order: folders.filter((f) => !f.is_archive).length }).select().single();
    if (error) return setErr(error.message);
    setFolders((fs) => [...fs, data as Folder].sort((a, b) => a.sort_order - b.sort_order));
  };

  // Klasörü kaldırınca içindeki sayfalar silinmez, klasörsüz olur.
  const deleteFolder = async (f: Folder) => {
    setPages((ps) => ps.map((p) => (p.folder_id === f.id ? { ...p, folder_id: null } : p)));
    setFolders((fs) => fs.filter((x) => x.id !== f.id));
    setFold('');
    const u = await supabase.from('plan_pages').update({ folder_id: null }).eq('folder_id', f.id);
    if (u.error) return setErr(u.error.message);
    const d = await supabase.from('plan_folders').delete().eq('id', f.id);
    if (d.error) setErr(d.error.message);
  };

  const addProject = async (name: string) => {
    setPicker(false);
    const { data, error } = await supabase.from('plan_projects').insert({ world_id: world.id, name }).select().single();
    if (error) return setErr(error.message);
    setProjects((ps) => [...ps, data as Project]);
    setPid((data as Project).id);
  };

  // Dünya gelen kutusu: Claude'un bu dünyaya attıkları. Sonrasını Tankut yönlendirir.
  const done = (t: Task, patch: Partial<Task> = {}) => update(t.id, { w_inbox: false, needs_review: false, ...patch });
  const textOf = (t: Task) => t.claude_title || t.title;
  const toPage = async (t: Task) => {
    const url = t.link || firstUrl(t.title);
    const body = [t.claude_note, t.title !== textOf(t) ? t.title : '', t.notes].filter(Boolean).join('\n\n') || null;
    const { data, error } = await supabase.from('plan_pages')
      .insert({ world_id: world.id, folder_id: fold || null, title: textOf(t).slice(0, 120), kind: url ? 'link' : 'note', module: url ? 'link' : 'note', url, body })
      .select().single();
    if (error) return setErr(error.message);
    setPages((ps) => [data as Page, ...ps]);
    await remove(t.id);
    setEdit(data as Page);
  };
  const intoPage = async (t: Task, p: Page) => {
    const url = t.link || firstUrl(t.title);
    const item = p.kind === 'table' ? { t: textOf(t), v: url || t.notes || '' } : { t: textOf(t) + (url ? ' ' + url : ''), done: false };
    const np = p.kind === 'note' || p.kind === 'link'
      ? { ...p, body: [p.body, textOf(t) + (url ? '\n' + url : '')].filter(Boolean).join('\n\n') }
      : { ...p, items: [...p.items, item] };
    await savePage(np);
    await remove(t.id);
    setToTable(null);
  };
  const dm = (d: string) => `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()]}`;

  const sideItem = (p: Page) => (
    <button key={p.id} type="button" className={'wpage' + (edit?.id === p.id ? ' is-on' : '')} onClick={() => setEdit(p)} title={pageLabel(p)}>
      <Icon name={p.kind === 'link' ? 'link' : p.kind === 'checklist' ? 'check' : 'more'} size={13} /> <span className="ellipsis">{p.title}</span>
    </button>
  );
  const pageCard = (p: Page) => <PageCard key={p.id} p={p} onOpen={setEdit} onToggle={toggleCheck} />;

  const folderObj = folders.find((f) => f.id === fold);
  const statusLines: string[] = [];
  if (planDated[0]) statusLines.push(`Sıradaki tarihli iş: ${planDated[0].title} (${parse(planDated[0].scheduled_date!).getDate()} ${MONTHS[parse(planDated[0].scheduled_date!).getMonth()]})`);
  if (planLoose.length) statusLines.push(`${planLoose.length} iş planlanmayı bekliyor; Haftalık Planlama'da bu dünyaya basınca görünür.`);
  const old = drawer.filter((t) => age(t) >= 60).length;
  if (old) statusLines.push(`Çekmecede ${old} iş 60 günü geçti.`);
  if (routines.length) statusLines.push(`${routines.length} rutin zamanı gelince haftana düşüyor.`);
  if (!statusLines.length) statusLines.push('Bu dünyada bekleyen bir şey yok.');

  return (
    <div className="wapp">
      <nav className="wside" aria-label="Dünyalar">
        <span className="wside-h">Dünyalar</span>
        {worlds.map((w) => {
          const on = w.id === world.id;
          return (
            <div key={w.id} className="wside-grp">
              <button
                type="button"
                className={'wb' + (on ? ' is-on' : '')}
                aria-expanded={on ? openSide : undefined}
                onClick={() => {
                  if (on) setOpenSide(!openSide);
                  else { setWid(w.id); setOpenSide(true); }
                  setFold(''); setTab('kaynak'); setPid(null);
                }}
              >
                {on && <Icon name={openSide ? 'down' : 'right'} size={14} />}
                <span className="ellipsis">{w.name}</span>
                {(counts.get(w.name) || 0) > 0 && <span className="wb-c">{counts.get(w.name)}</span>}
              </button>
              {on && openSide && (
                <div className="wsub">
                  <button type="button" className={fold === '' && tab === 'kaynak' ? 'is-on' : ''} onClick={() => { setFold(''); setTab('kaynak'); setPid(null); }}><Icon name="home" size={14} /> Ana sayfa</button>
                  {pages.filter((p) => !p.folder_id).map(sideItem)}
                  {folders.map((f) => {
                    const closed = shut.has(f.id);
                    const inside = pages.filter((p) => p.folder_id === f.id);
                    return (
                      <div key={f.id} className="wtree">
                        <button type="button" className={fold === f.id && tab === 'kaynak' && !pid ? 'is-on' : ''} aria-expanded={!closed}
                          onClick={() => { setFold(f.id); setTab('kaynak'); setPid(null); setShut((s) => { const n = new Set(s); if (fold === f.id) { if (n.has(f.id)) n.delete(f.id); else n.add(f.id); } else n.delete(f.id); return n; }); }}>
                          <Icon name={closed ? 'right' : 'down'} size={12} /><Icon name={f.is_archive ? 'archive' : 'folder'} size={14} /> <span className="ellipsis">{f.name}</span> <small className="wsub-tag">{inside.length || ''}</small>
                        </button>
                        {!closed && <div className="wtree-in">
                          {inside.map(sideItem)}
                          <button type="button" className="wsub-add" onClick={() => setPicker(f.id)}><Icon name="plus" size={13} /> Sayfa</button>
                        </div>}
                      </div>
                    );
                  })}
                  {projects.map((pr) => (
                    <button key={pr.id} type="button" className={pid === pr.id ? 'is-on' : ''} onClick={() => setPid(pr.id)}>
                      <Icon name="project" size={14} /> <span className="ellipsis">{pr.name}</span> <small className="wsub-tag">proje</small>
                    </button>
                  ))}
                  <button type="button" className="wsub-add" onClick={() => setPicker(null)}><Icon name="plus" size={14} /> Sayfa</button>
                  {newProject === null ? (
                    <button type="button" className="wsub-add" onClick={() => setNewProject('')}><Icon name="plus" size={14} /> Proje</button>
                  ) : (
                    <form onSubmit={(e) => { e.preventDefault(); if (newProject.trim()) addProject(newProject.trim()); setNewProject(null); }}>
                      <input className="pc-edit" autoFocus value={newProject} placeholder="Proje adı" onChange={(e) => setNewProject(e.target.value)} onBlur={() => !newProject.trim() && setNewProject(null)} />
                    </form>
                  )}
                  {newFolder === null ? (
                    <button type="button" className="wsub-add" onClick={() => setNewFolder('')}><Icon name="plus" size={14} /> Klasör</button>
                  ) : (
                    <form onSubmit={(e) => { e.preventDefault(); if (newFolder.trim()) addFolder(newFolder.trim()); setNewFolder(null); }}>
                      <input className="pc-edit" autoFocus value={newFolder} placeholder="Klasör adı" onChange={(e) => setNewFolder(e.target.value)} onBlur={() => !newFolder.trim() && setNewFolder(null)} />
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {newWorld === null ? (
          <button type="button" className="wb wb-add" onClick={() => setNewWorld('')}><Icon name="plus" size={14} /> Yeni dünya</button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (newWorld.trim()) addWorld(newWorld); setNewWorld(null); }}>
            <input className="pc-edit" autoFocus value={newWorld} placeholder="Dünya adı" onChange={(e) => setNewWorld(e.target.value)} onBlur={() => !newWorld.trim() && setNewWorld(null)} />
          </form>
        )}
      </nav>

      {project ? (
        <Proje key={project.id} world={world} project={project} onOpen={onOpen} onChange={(np) => setProjects((ps) => ps.map((x) => (x.id === np.id ? np : x)))} onBack={() => setPid(null)} />
      ) : (
      <main className="wmain">
        <h1 className="h1">{world.name}</h1>

        <div className="wclaude">
          <div className="wclaude-h">
            <Icon name="spark" size={14} /> {wb ? <>Claude · bu dünyada şimdi <small>{ago(wb.generated_at)}</small></> : 'Bu dünyada şimdi'}
            <button type="button" className="text-btn" disabled={wbBusy || !!claudeOff} onClick={refreshBrief}>{wbBusy ? 'Claude bakıyor…' : wb ? 'Güncelle' : 'Claude baksın'}</button>
          </div>
          <ul>{(wb?.status.length ? wb.status : statusLines).map((s) => <li key={s}>{s}</li>)}</ul>
          <form className="wask" onSubmit={(e) => { e.preventDefault(); askClaude(); }}>
            <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder={claudeOff ? 'Claude henüz açık değil' : `Claude'a sor (ör. Son bakım ne zamandı?)`} aria-label="Claude'a sor" disabled={!!claudeOff} />
            <button className="btn btn-primary" disabled={asking || !q.trim() || !!claudeOff} aria-label="Sor">{asking ? '…' : <Icon name="send" size={16} />}</button>
          </form>
          {asking && <p className="muted small">Claude notlarına bakıyor…</p>}
          {qa && <div className="wask-a"><div className="wask-q">{qa.q}</div>{qa.a}</div>}
        </div>

        {(review.length > 0 || newPages.length > 0) && (
          <div className="wnew winbox">
            <h4 className="wkh">Gelen kutusu · {review.length + newPages.length} <span>Claude buraya attı, sen yerleştir</span></h4>
            {review.map((t) => {
              const url = t.link || firstUrl(t.title);
              return (
                <div key={t.id} className="wnew-i winbox-i">
                  <div className="winbox-top">
                    <button type="button" className="ellipsis wnew-t text-btn" onClick={() => onOpen(t)} title="Düzenle">{textOf(t)}</button>
                    {t.scheduled_date && <span className="pchip">Planda · {dm(t.scheduled_date)}{t.time_of_day ? ' ' + t.time_of_day.slice(0, 5) : ''}</span>}
                  </div>
                  {url && <LinkChip url={url} />}
                  {t.claude_note && <small className="muted">{t.claude_note}</small>}
                  {changeId === t.id ? (
                    <div className="pchips">
                      {worlds.map((w) => (
                        <button key={w.id} type="button" className="pchip-btn" onClick={() => { update(t.id, { area: w.name, needs_review: false }); setChangeId(null); }}>{w.name}</button>
                      ))}
                    </div>
                  ) : toTable === t.id ? (
                    <div className="pchips">
                      {pages.length === 0 && <small className="muted">Bu dünyada sayfa yok; "Sayfa yap" de.</small>}
                      {pages.slice(0, 20).map((p) => (
                        <button key={p.id} type="button" className="pchip-btn" onClick={() => intoPage(t, p)}>{p.title} <small>· {pageLabel(p)}</small></button>
                      ))}
                      <button type="button" className="text-btn" onClick={() => setToTable(null)}>Vazgeç</button>
                    </div>
                  ) : (
                    <div className="winbox-act">
                      <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => toPage(t)}>Sayfa yap</button>
                      <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setToTable(t.id)}>Sayfaya / tabloya ekle</button>
                      {!t.scheduled_date && <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => done(t, { bucket: 'plan', scheduled_date: null })}>Plana</button>}
                      <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => done(t, t.scheduled_date ? {} : { bucket: 'someday' })}>{t.scheduled_date ? 'Tamam' : 'Çekmece'}</button>
                      <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setChangeId(t.id)}>Başka dünya</button>
                      <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => onOpen(t)}>Düzenle</button>
                    </div>
                  )}
                </div>
              );
            })}
            {newPages.map((p) => (
              <div key={p.id} className="wnew-i">
                <button type="button" className="ellipsis wnew-t text-btn" onClick={() => setEdit(p)}>{p.title} <small className="muted">· {pageLabel(p)}</small></button>
                <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => savePage({ ...p, claude_new: false })}><Icon name="check" size={13} /> Tamam</button>
              </div>
            ))}
          </div>
        )}

        <div className="wtabs" role="tablist">
          {([['kaynak', 'Kaynak', visiblePages.length], ['plan', 'Plan', planDated.length + planLoose.length + routines.length], ['cekmece', 'Çekmece', drawer.length]] as [Tab, string, number][]).map(([k, l, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={'wtab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>{l} <small>{n}</small></button>
          ))}
        </div>

        {err && <p className="error">{err}</p>}

        {tab === 'kaynak' && (
          <section className="wsec">
            <button type="button" className="btn btn-primary wnew-btn" onClick={() => setPicker(fold || null)}><Icon name="plus" size={16} /> Yeni sayfa</button>
            <div className="wfold-m chips">
              <button type="button" className={'pill pill-sm' + (fold === '' ? ' is-on' : '')} onClick={() => setFold('')}>Ana sayfa</button>
              {folders.map((f) => (
                <button key={f.id} type="button" className={'pill pill-sm' + (fold === f.id ? ' is-on' : '')} onClick={() => setFold(f.id)}>{f.name}</button>
              ))}
              {projects.map((pr) => (
                <button key={pr.id} type="button" className="pill pill-sm" onClick={() => setPid(pr.id)}><Icon name="project" size={13} /> {pr.name}</button>
              ))}
            </div>
            {fold === '' ? (
              <>
                <h4 className="wkh"><Icon name="pin" size={13} /> Sabitlenenler</h4>
                <div className="wgrid">
                  {visiblePages.filter((p) => p.pinned).map(pageCard)}
                  {!visiblePages.some((p) => p.pinned) && <p className="muted small">Bir sayfayı açıp iğneye basınca burada durur.</p>}
                </div>
                <h4 className="wkh">Son eklenenler</h4>
                <div className="wgrid">
                  {visiblePages.filter((p) => !p.pinned).slice(0, 9).map(pageCard)}
                </div>
              </>
            ) : (
              <>
                <h4 className="wkh"><Icon name={folderObj?.is_archive ? 'archive' : 'folder'} size={14} /> {folderObj?.name} {folderObj?.is_archive && <span>Ana sayfada görünmez</span>}
                  <button type="button" className="text-btn wfold-del" onClick={() => folderObj && deleteFolder(folderObj)}>Klasörü kaldır</button></h4>
                <div className="wgrid">
                  {pages.filter((p) => p.folder_id === fold).map(pageCard)}
                  {!pages.some((p) => p.folder_id === fold) && <p className="muted small">Bu klasör boş.</p>}
                </div>
              </>
            )}
            <div className="wnewpg">
              <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => setPicker(fold || null)}><Icon name="plus" size={13} /> Yeni sayfa{folderObj ? ` (${folderObj.name})` : ''}</button>
            </div>
          </section>
        )}

        {tab === 'plan' && (
          <section className="wsec">
            <div className="wbox">
              <h3 className="wbox-h">Yıl şeridi</h3>
              <div className="wmonths">
                {months.map((m, i) => (
                  <div key={m.key} className={'wmo' + (i === 0 ? ' is-cur' : '')}>
                    <b>{m.label}{i === 0 ? ' · şimdi' : ''}</b>
                    {m.items.map((t) => <button key={t.id} type="button" className="wmo-ev" onClick={() => onOpen(t)}>{parse(t.scheduled_date!).getDate()} · {t.title}</button>)}
                  </div>
                ))}
              </div>
              <QuickAdd withDate placeholder="+ Tarihli iş (ör. Muayene randevusu)" onAdd={(t, d) => add({ title: t, bucket: 'plan', area: world.name, scheduled_date: d })} />
              <p className="muted small">Tarihi gelen işler Bugün ve Haftalık Planlama'da görünür.</p>
            </div>

            {foundDates.length > 0 && (
              <div className="wbox">
                <h3 className="wbox-h"><Icon name="spark" size={13} /> Claude'un notlarda bulduğu tarihler</h3>
                <p className="muted small">Kaynak'taki notlardan çıkardı. Plana eklemek ister misin?</p>
                {foundDates.map((d) => (
                  <div key={d.date + d.title} className="wit">
                    <span className="wit-x"><b>{d.title}</b><span>{parse(d.date).getDate()} {MONTHS[parse(d.date).getMonth()]} {parse(d.date).getFullYear()} · {d.source}</span></span>
                    <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => add({ title: d.title, bucket: 'plan', area: world.name, scheduled_date: d.date })}>Plana ekle</button>
                  </div>
                ))}
              </div>
            )}

            <div className="wplan">
              <div className="wbox">
                <h3 className="wbox-h">Rutinler</h3>
                <p className="muted small">Zamanı gelince kendiliğinden haftana düşer.</p>
                {routines.map((r) => (
                  <div key={r.id} className="wit">
                    <span className="wit-x"><b><Icon name="repeat" size={12} /> {r.title}</b><span>{describe(r.rrule)}{r.time_of_day ? ' · ' + r.time_of_day.slice(0, 5) : ''}</span></span>
                    <button type="button" className="icon-btn" aria-label={`${r.title} rutinini sil`} onClick={() => removeRecurrence(r.id)}><Icon name="trash" size={15} /></button>
                  </div>
                ))}
                <form className="wroutine" onSubmit={async (e) => {
                  e.preventDefault();
                  if (!rTitle.trim() || !rDays.length) return;
                  await addRecurrence({ title: rTitle.trim(), rrule: weeklyRule(rDays), area: world.name, time_of_day: null });
                  setRTitle(''); setRDays([]);
                }}>
                  <input className="baddrow-in" placeholder="+ Rutin (ör. Araç yıkama)" value={rTitle} onChange={(e) => setRTitle(e.target.value)} />
                  <div className="chips">
                    {DAY_SHORT.map((d, i) => (
                      <button key={d} type="button" className={'pill pill-sm' + (rDays.includes(i) ? ' is-on' : '')} onClick={() => setRDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>{d}</button>
                    ))}
                  </div>
                  {rTitle.trim() && <button className="btn btn-ghost bbtn-sm" disabled={!rDays.length}>Rutini ekle</button>}
                </form>
              </div>

              <div className="wbox">
                <h3 className="wbox-h">Planlanacaklar</h3>
                <p className="muted small">Tarihi yok. Haftalık Planlama'da güne sürüklersin.</p>
                {planLoose.map((t) => (
                  <div key={t.id} className="wit">
                    <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b></button>
                    <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'someday' })}>Çekmeceye</button>
                  </div>
                ))}
                <QuickAdd placeholder="+ İş ekle" onAdd={(t) => add({ title: t, bucket: 'plan', area: world.name })} />
              </div>
            </div>
          </section>
        )}

        {tab === 'cekmece' && (
          <section className="wsec">
            <div className="wbox">
              <h3 className="wbox-h">Bir gün yapılacaklar</h3>
              {drawer.length === 0 && <p className="muted small">Çekmece boş.</p>}
              {drawer.map((t) => (
                <div key={t.id} className="wit">
                  <button type="button" className="wit-x" onClick={() => onOpen(t)}><b>{t.title}</b><span>{age(t)} gündür bekliyor</span></button>
                  {age(t) >= 60 && <span className="pchip pchip-old">60+ gün</span>}
                  <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => update(t.id, { bucket: 'plan', scheduled_date: null })}>Haftaya al</button>
                </div>
              ))}
              <QuickAdd placeholder="+ Çekmeceye at" onAdd={(t) => add({ title: t, bucket: 'someday', area: world.name })} />
            </div>
          </section>
        )}
      </main>
      )}

      {picker !== false && (
        <NewPagePicker
          where={(picker && folders.find((f) => f.id === picker)?.name) || world.name}
          onPick={(m) => newPage(m, picker || null)}
          onProject={addProject}
          onClose={() => setPicker(false)}
        />
      )}

      {edit && (
        <PageSheet
          key={edit.id}
          page={pages.find((p) => p.id === edit.id) || edit}
          folders={folders}
          onSave={savePage}
          onDelete={deletePage}
          onClose={() => setEdit(null)}
        />
      )}
    </div>
  );
}

