import { useEffect, useState } from 'react';
import { isEvent, plusHour, type Bucket, type Task } from '../types';
import { useStore } from '../store';
import { addDays, today, DAY_SHORT, DAY_LONG, MONTHS, mondayOf, planWeekStart, parse, weekdayIndex } from '../dates';
import { useSide } from '../side';
import { RepeatPick } from './RepeatPick';
import { Icon } from './Icon';
import { firstUrl, LinkChip } from './LinkChip';
import { supabase } from '../supabase';
import { type Block } from './PageView';
import { taskToPage } from '../toPage';

type Dest = 'today' | 'tomorrow' | 'pool' | 'waiting' | 'someday' | 'inbox';

function currentDest(t: Task): Dest | null {
  if (t.bucket === 'waiting') return 'waiting';
  if (t.bucket === 'someday') return 'someday';
  if (t.bucket === 'inbox') return 'inbox';
  if (!t.scheduled_date) return 'pool';
  if (t.scheduled_date <= today()) return 'today';
  if (t.scheduled_date === addDays(today(), 1)) return 'tomorrow';
  return null;
}

export function destPatch(d: Dest, t?: Task): Partial<Task> {
  return { ...destPatch0(d, t), w_inbox: false };
}
function destPatch0(d: Dest, t?: Task): Partial<Task> {
  const keepWait = t?.bucket === 'waiting' ? t.waiting_since : today();
  switch (d) {
    case 'today': return { bucket: 'plan', scheduled_date: today() };
    case 'tomorrow': return { bucket: 'plan', scheduled_date: addDays(today(), 1) };
    case 'pool': return { bucket: 'plan', scheduled_date: null };
    case 'waiting': return { bucket: 'waiting', scheduled_date: null, waiting_since: keepWait };
    case 'someday': return { bucket: 'someday', scheduled_date: null };
    case 'inbox': return { bucket: 'inbox' as Bucket, scheduled_date: null };
  }
}

const DESTS: [Dest, string][] = [
  ['today', 'Bugün'],
  ['tomorrow', 'Yarın'],
  ['pool', 'Bu hafta'],
  ['waiting', 'Bekler'],
  ['someday', 'Someday'],
  ['inbox', 'Inbox']
];

// Telefonda "Nereye?": görevin haftasının Pzt–Paz günleri + Planla / Bekler / Bir gün / Inbox (9 Ara, Tankut)
const PHONE_DESTS: [Dest, string][] = [
  ['pool', 'Planla'],
  ['waiting', 'Bekler'],
  ['someday', 'Bir gün'],
  ['inbox', 'Inbox']
];

function remindText(d: string, tm: string): string {
  const t0 = today();
  const day = d === t0 ? 'Bugün' : d === addDays(t0, 1) ? 'Yarın' : `${parse(d).getDate()} ${MONTHS[parse(d).getMonth()]} ${DAY_LONG[weekdayIndex(d)]}`;
  return `${day} ${tm}`;
}

export function TaskSheet({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { update, remove, addRecurrence, worlds, toggleDone } = useStore();
  const { wide } = useSide();
  const [title, setTitle] = useState('');
  const [repeatRule, setRepeatRule] = useState<string | null>(null);
  const [showRepeat, setShowRepeat] = useState(false);
  const [time, setTime] = useState('');
  const [remind, setRemind] = useState(false);
  const [rDay, setRDay] = useState('');
  const [rTime, setRTime] = useState('');
  const [lists, setLists] = useState<{ id: string; title: string; world: string; blocks: Block[] }[] | null>(null);

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setTime(task.time_of_day ? task.time_of_day.slice(0, 5) : '');
      setRepeatRule(null);
      setShowRepeat(false);
      setLists(null);
      setRemind(false);
      setRDay(task.scheduled_date || addDays(today(), 1));
      setRTime(task.time_of_day ? task.time_of_day.slice(0, 5) : '08:30');
    }
  }, [task]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    if (task) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, onClose]);

  if (!task) return null;
  const dest = currentDest(task);
  const ev = isEvent(task);
  // Görev ↔ etkinlik. Etkinliğe çevrilen işin günü yoksa bugün; saati yoksa tüm gün; bitiş başlangıç + 1 saat.
  const toEvent = () => {
    const tm = task.time_of_day ? task.time_of_day.slice(0, 5) : null;
    update(task.id, {
      kind: 'event', all_day: !tm, end_time: tm ? plusHour(tm) : null,
      ...(task.bucket !== 'project' && (!task.scheduled_date || task.bucket !== 'plan') ? { bucket: 'plan' as const, scheduled_date: task.scheduled_date || today(), w_plan: false, plan_week: null, w_inbox: false, needs_review: false } : {})
    });
  };
  const toTask = () => update(task.id, { kind: 'task', all_day: false, end_time: null });

  const saveTitle = () => {
    const v = title.trim();
    if (v && v !== task.title) update(task.id, { title: v });
  };

  // Saat seçilince: tarih yoksa bugün; Inbox/Bekler/Someday'deki iş plana geçer.
  const saveTime = (v: string) => {
    if (v === (task.time_of_day || '').slice(0, 5)) return;
    const p: Partial<Task> = { time_of_day: v };
    if (isEvent(task)) Object.assign(p, { all_day: false, ...(!task.end_time || task.end_time.slice(0, 5) <= v ? { end_time: plusHour(v) } : {}) });
    if (task.bucket !== 'project') {
      if (!task.scheduled_date) Object.assign(p, { scheduled_date: today(), w_plan: false, plan_week: null });
      if (task.bucket !== 'plan') Object.assign(p, { bucket: 'plan' as const, w_inbox: false, needs_review: false });
    } else if (!task.scheduled_date) p.scheduled_date = today();
    update(task.id, p);
  };

  return (
    <div className="sheet-backdrop" onClick={() => { saveTitle(); onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="İşi düzenle" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <label htmlFor="sheet-title" className="label">{ev ? 'Takvim etkinliği' : 'Görev'}</label>
          <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => { saveTitle(); onClose(); }}>
            <Icon name="close" />
          </button>
        </div>
        <textarea id="sheet-title" className="field" rows={2} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} />
        {(task.link || firstUrl(task.title)) && (
          <LinkChip url={(task.link || firstUrl(task.title))!} />
        )}

        {!ev && (
          <div className="sheet-acts">
            <button type="button" className={'btn ' + (task.done_at ? 'btn-ghost' : 'btn-primary') + ' sheet-done'} onClick={() => { saveTitle(); toggleDone(task); if (!task.done_at) onClose(); }}>
              <Icon name="check" size={16} /> {task.done_at ? 'Geri al (tamamlanmadı)' : 'Tamamla'}
            </button>
            {!task.done_at && task.bucket !== 'project' && (
              <button type="button" className={'btn btn-ghost sheet-remind' + (remind ? ' is-on' : '')} aria-expanded={remind} onClick={() => setRemind((v) => !v)}>
                <span aria-hidden="true">🔔</span> Bana hatırlat
              </button>
            )}
          </div>
        )}
        {!ev && !task.done_at && task.scheduled_date && task.time_of_day && task.bucket === 'plan' && !remind && (
          <p className="remind-on"><span aria-hidden="true">🔔</span> Takvimden hatırlatılacak: {remindText(task.scheduled_date, task.time_of_day.slice(0, 5))}</p>
        )}
        {remind && !task.done_at && (() => {
          // Hatırlatma = işin günü + saati. Saatli iş Google Takvim'e bildirimli gider (2 saatte bir aktarılır).
          const now = new Date();
          const hmNow = now.getHours() * 60 + now.getMinutes();
          const t0 = today();
          const sat = addDays(mondayOf(t0), 5);
          const opts: [string, string, string][] = [
            ...(hmNow < 19 * 60 ? [['Bu akşam 20:00', t0, '20:00'] as [string, string, string]] : []),
            ['Yarın 08:30', addDays(t0, 1), '08:30'],
            ['Yarın akşam 20:00', addDays(t0, 1), '20:00'],
            ...(sat > addDays(t0, 1) ? [['Cumartesi 10:00', sat, '10:00'] as [string, string, string]] : []),
            ['Haftaya Pzt 08:30', addDays(mondayOf(t0), 7), '08:30']
          ];
          const set = (d: string, tm: string) => {
            update(task.id, {
              scheduled_date: d, time_of_day: tm,
              ...(task.bucket !== 'project' ? { bucket: 'plan' as const, w_plan: false, plan_week: null, w_inbox: false, needs_review: false, day_part: null } : {})
            });
            setTime(tm);
            setRemind(false);
          };
          return (
            <div className="remind-box">
              <div className="chips">
                {opts.map(([l, d, tm]) => <button key={l} type="button" className="pill pill-sm" onClick={() => set(d, tm)}>{l}</button>)}
              </div>
              <div className="remind-own">
                <input type="date" className="field" value={rDay} onChange={(e) => setRDay(e.target.value)} aria-label="Hatırlatma günü" />
                <input type="time" className="field" value={rTime} onChange={(e) => setRTime(e.target.value)} aria-label="Hatırlatma saati" />
                <button type="button" className="btn btn-primary pbtn-sm" disabled={!rDay || !/^\d{2}:\d{2}$/.test(rTime)} onClick={() => set(rDay, rTime)}>Kur</button>
              </div>
              <small className="muted">İş o güne o saatle yerleşir; telefonuna Google Takvim'den bildirim gelir. 2 saatten yakın hatırlatmalar biraz gecikebilir.</small>
            </div>
          );
        })()}

        {task.claude_note && (
          <div className="claude-note"><Icon name="spark" size={14} /> <span>{task.claude_note}</span></div>
        )}
        {task.claude_title && task.claude_title !== task.title && (
          <button type="button" className="text-btn" onClick={() => { setTitle(task.claude_title!); update(task.id, { title: task.claude_title!, claude_title: null }); }}>
            Claude'un başlığını kullan: “{task.claude_title}”
          </button>
        )}

        <div className="label">Nereye?</div>
        {!wide && (() => {
          // Görevin günü varsa o hafta; yoksa "bu hafta bir ara" haftası; o da yoksa Planla'nın açtığı hafta.
          const mon = task.scheduled_date ? mondayOf(task.scheduled_date) : task.plan_week || planWeekStart();
          const t0 = today();
          return (
            <>
              <div className="sdays" role="group" aria-label="Haftanın günü">
                {DAY_SHORT.map((n, i) => {
                  const d = addDays(mon, i);
                  const on = task.bucket === 'plan' && task.scheduled_date === d;
                  return (
                    <button key={d} type="button" className={'sday' + (on ? ' is-on' : '') + (d === t0 ? ' is-today' : '')} aria-pressed={on}
                      onClick={() => update(task.id, { bucket: 'plan', scheduled_date: d, w_plan: false, plan_week: null, w_inbox: false, needs_review: false })}>
                      <b>{n}</b><small>{parse(d).getDate()}</small>
                    </button>
                  );
                })}
              </div>
              <div className="chips">
                {PHONE_DESTS.map(([d, l]) => (
                  <button key={d} type="button" className={'pill pill-sm' + (dest === d ? ' is-on' : '')} onClick={() => update(task.id, destPatch(d, task))}>{l}</button>
                ))}
              </div>
            </>
          );
        })()}
        {wide && <div className="chips">
          {DESTS.map(([d, l]) => (
            <button key={d} type="button" className={'pill' + (dest === d ? ' is-on' : '')} onClick={() => update(task.id, destPatch(d, task))}>
              {l}
            </button>
          ))}
        </div>}

        {!task.done_at && (
          // Gün ve saat yan yana: gün seçilen her işe saat de verilebilir (saat Planla bölümünü ve takvimi belirler).
          <div className="row-field">
            <div className="daytime">
              {task.bucket !== 'project' && (
                <label className="daytime-c">
                  <span className="label">{wide ? 'Gün' : 'Başka tarih'}</span>
                  <input type="date" className="field" value={task.scheduled_date || ''}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      update(task.id, v
                        ? { scheduled_date: v, bucket: 'plan', w_plan: false, plan_week: null, w_inbox: false, needs_review: false }
                        : { scheduled_date: null, time_of_day: null });
                      if (!v) setTime('');
                    }} />
                </label>
              )}
              <label className="daytime-c">
                <span className="label">{ev ? 'Başlangıç' : 'Saat'}{!task.scheduled_date ? ' (bugüne eklenir)' : ''}</span>
                <input id="sheet-time" type="time" className="field" value={time}
                  onChange={(e) => { setTime(e.target.value); if (/^\d{2}:\d{2}$/.test(e.target.value)) saveTime(e.target.value); }} />
              </label>
            </div>
            {task.time_of_day && (
              <button type="button" className="text-btn" onClick={() => { setTime(''); update(task.id, ev ? { time_of_day: null, end_time: null, all_day: true } : { time_of_day: null }); }}>
                Saati kaldır
              </button>
            )}
          </div>
        )}

        {ev && !task.done_at && (
          <div className="evfields">
            <label className="pnewev-ad"><input type="checkbox" checked={!!task.all_day}
              onChange={(e) => update(task.id, e.target.checked ? (setTime(''), { all_day: true, time_of_day: null, end_time: null }) : { all_day: false, ...(task.time_of_day ? {} : (setTime('09:00'), { time_of_day: '09:00', end_time: '10:00' })) })} /> Tüm gün</label>
            {!task.all_day && task.time_of_day && (
              <label className="daytime-c">
                <span className="label">Bitiş</span>
                <input type="time" className="field" value={(task.end_time || '').slice(0, 5)}
                  onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && update(task.id, { end_time: e.target.value })} />
              </label>
            )}
          </div>
        )}
        {!task.done_at && !task.recurrence_id && (
          <button type="button" className="btn btn-ghost evconv" onClick={ev ? toTask : toEvent}>
            <Icon name={ev ? 'check' : 'week'} size={16} /> {ev ? 'Göreve çevir' : 'Takvim etkinliğine çevir'}
          </button>
        )}

        {task.bucket === 'waiting' && (
          <label className="row-field">
            <span className="label">Kimden / neyi bekliyorum</span>
            <input className="field" defaultValue={task.waiting_on || ''} onBlur={(e) => update(task.id, { waiting_on: e.target.value || null })} />
          </label>
        )}

        {wide ? (
          <>
            <div className="label">Dünya</div>
            <div className="chips">
              {worlds.map(({ name: a }) => (
                <button key={a} type="button" className={'pill pill-sm' + (task.area === a ? ' is-on' : '')} onClick={() => update(task.id, task.area === a ? { area: null } : { area: a, w_inbox: false, needs_review: false, ...(task.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) })}>
                  {a}
                </button>
              ))}
            </div>
          </>
        ) : (
          // Telefon: dünya açılır listeden seçilir
          <label className="row-field">
            <span className="label">Dünya</span>
            <select className="field sselect" value={task.area || ''}
              onChange={(e) => { const a = e.target.value; update(task.id, !a ? { area: null } : { area: a, w_inbox: false, needs_review: false, ...(task.bucket === 'inbox' ? { bucket: 'plan' as const } : {}) }); }}>
              <option value="">Dünya seç…</option>
              {worlds.map(({ name: a }) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}

        {!task.recurrence_id && (
          <div className="repeat-box">
            {!showRepeat ? (
              <button type="button" className="text-btn" onClick={() => setShowRepeat(true)}>
                <Icon name="repeat" size={16} /> Tekrarlayan yap
              </button>
            ) : (
              <>
                <div className="label">Ne sıklıkla tekrarlasın?</div>
                <RepeatPick onChange={setRepeatRule} />
                <button type="button" className="btn btn-primary" disabled={!repeatRule}
                  onClick={async () => {
                    await addRecurrence({ title: task.title, area: task.area, rrule: repeatRule!, time_of_day: task.time_of_day });
                    await remove(task.id);
                    onClose();
                  }}>
                  Tekrarı kaydet
                </button>
              </>
            )}
          </div>
        )}

        {(task.link || firstUrl(task.title)) && (
          <div className="tolist">
            {lists === null ? (
              <button type="button" className="text-btn" onClick={async () => {
                // Linki bir link listesine (Yerler, Kıyafet, Teknoloji, Link listesi) at; görev kalkar.
                const { data } = await supabase.from('plan_pages').select('id,title,world_id,blocks').not('blocks', 'is', null);
                const wn = (id: string) => worlds.find((w) => w.id === id)?.name || '';
                setLists(((data || []) as { id: string; title: string; world_id: string; blocks: Block[] }[])
                  .filter((p) => (p.blocks || []).some((b) => b.type === 'places'))
                  .map((p) => ({ id: p.id, title: p.title || 'Adsız liste', world: wn(p.world_id), blocks: p.blocks })));
              }}>
                <Icon name="link" size={16} /> Link listesine at
              </button>
            ) : lists.length === 0 ? (
              <small className="muted">Henüz link listesi yok. Dünya'da + → Link listesi ile aç.</small>
            ) : (
              <>
                <div className="label">Hangi listeye?</div>
                <div className="chips">
                  {lists.map((l) => (
                    <button key={l.id} type="button" className="pill pill-sm" onClick={async () => {
                      const ok = await taskToPage({ ...task, title: title.trim() || task.title }, l);
                      if (!ok) return;
                      await remove(task.id);
                      onClose();
                    }}>{l.title}{l.world ? ` · ${l.world}` : ''}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {worlds.some((w) => w.name === task.area) && !task.w_plan && (
          <button type="button" className="text-btn" onClick={() => { update(task.id, { bucket: 'plan', scheduled_date: null, w_plan: true, w_inbox: false, needs_review: false }); onClose(); }}>
            <Icon name="week" size={16} /> Plan'a at (planlanacak)
          </button>
        )}
        {worlds.some((w) => w.name === task.area) && (
          <button type="button" className="text-btn" onClick={async () => {
            // Görev değil de saklanacak bir bilgiyse: dünyanın Notlar bölümüne not olur.
            const w = worlds.find((x) => x.name === task.area)!;
            const url = task.link || firstUrl(task.title);
            const t = title.trim() || task.title;
            const head = task.claude_title || t;
            const body = [head !== t ? t : '', task.claude_note, task.notes].filter(Boolean).join('\n\n') || null;
            const { error } = await supabase.from('plan_pages').insert({ world_id: w.id, title: head.slice(0, 120), kind: url ? 'link' : 'note', module: url ? 'link' : 'note', url, body });
            if (!error) { await remove(task.id); onClose(); }
          }}>
            Nota çevir ({task.area} › Notlar)
          </button>
        )}

        <button type="button" className="btn btn-ghost danger" onClick={() => { remove(task.id); onClose(); }}>
          <Icon name="trash" size={16} /> Sil
        </button>
      </div>
    </div>
  );
}
