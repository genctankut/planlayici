import { useState } from 'react';
import { eventsOn, label, useStore } from '../store';
import { DAY_LONG, MONTHS, parse, today, weekdayIndex } from '../dates';
import { DayNav } from '../components/DayNav';
import { ZoomCtl } from '../components/Zoom';
import { WeatherChip } from '../components/WeatherChip';
import { Icon } from '../components/Icon';
import { buildTask } from '../capture';
import { WeekList, guessWork } from '../components/WeekList';
import { dayList, dayTitle, hm, isFollow, isWork, missAlert, nextEvent, nowHM, untilText, WORK } from '../today';
import type { Task } from '../types';
import { WorldPick } from '../components/WorldPick';
import { ModeButtons, ModeHint, modeClass, useModeTap, type TapMode } from '../components/TaskModes';

type Filter = 'all' | 'work' | 'life';

interface Row {
  key: string;
  time: string | null;
  end?: string | null;
  task?: Task;
  title: string;
  meet: boolean;
  past?: boolean;
}

// Telefon Bugün: sıradaki toplantı, kaçırma uyarısı, İş / Diğer filtresi, günün akışı, saati olmayanlar, sonraki günler.
export function Bugun({ onOpen, onDrawer }: { onOpen: (t: Task) => void; onDrawer: () => void }) {
  const { tasks, events, loading, toggleDone, add } = useStore();
  const t0 = today();
  // Gezilen gün (oklarla önceki/sonraki güne geçilir)
  const [day, setDay] = useState(t0);
  const isToday = day === t0;
  const [f, setF] = useState<Filter>('all');
  const [sheet, setSheet] = useState(false);
  const [cap, setCap] = useState('');
  const [dest, setDest] = useState<'inbox' | 'today'>('inbox');
  const [work, setWork] = useState(guessWork());
  const [toast, setToast] = useState<string | null>(null);
  const [mv, setMv] = useState<Task | null>(null);
  const [mode, setMode] = useState<TapMode>(null);
  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 2000); };
  const tap = useModeTap(mode, say);

  const list = dayList(tasks, day);
  const keep = (work: boolean) => f === 'all' || (f === 'work') === work;
  const open = list.filter((t) => !t.done_at && !isFollow(t)).length;
  const next = isToday ? nextEvent(events) : null;
  const miss = isToday ? missAlert(tasks) : null;
  const now = nowHM();
  const inbox = tasks.filter((t) => t.bucket === 'inbox' && !t.done_at).length;
  const waiting = tasks.filter((t) => t.bucket === 'waiting' && !t.done_at).length;

  const flow: Row[] = [
    ...eventsOn(events, day)
      .filter(() => keep(true))
      .map((e) => ({
        key: e.id,
        time: e.all_day ? null : hm(e.starts_at),
        end: e.ends_at && !e.all_day ? hm(e.ends_at) : null,
        title: e.title,
        meet: true,
        past: new Date(e.ends_at || e.starts_at).getTime() < Date.now()
      })),
    ...list.filter((t) => t.time_of_day && keep(isWork(t))).map((t) => ({ key: t.id, time: t.time_of_day!.slice(0, 5), task: t, title: label(t), meet: false }))
  ]
    .filter((r) => r.time)
    .sort((a, b) => a.time!.localeCompare(b.time!));
  const loose = list.filter((t) => !t.time_of_day && keep(isWork(t)));
  const nowIdx = isToday ? flow.findIndex((r) => r.time! > now) : -1;

  const d = parse(day);

  const row = (r: Row) => {
    const t = r.task;
    return (
      <div key={r.key} className={'prow' + (r.meet ? ' is-meet' : '') + (t?.done_at ? ' is-done' : '') + (t ? modeClass(t) : '') + (r.past ? ' is-past' : '')}>
        {r.time && (
          <span className="prow-tm mono">{r.time}{r.end && <small>{r.end}</small>}</span>
        )}
        <button type="button" className="prow-x" onClick={() => t && !tap(t) && onOpen(t)} disabled={!t} title={t && t.title !== r.title ? t.title : undefined}>
          <b>{r.title}</b>
          {t && (t.area || t.recurrence_id || (!!t.scheduled_date && t.scheduled_date < t0 && !t.done_at && !isFollow(t))) && (
            <span className="prow-meta">
              {t.area && <span className={'bchip ' + (isWork(t) ? 'bchip-work' : 'bchip-life')}>{t.area}</span>}
              {t.recurrence_id && <span className="bchip bchip-rout"><Icon name="repeat" size={11} /> rutin</span>}
              {!!t.scheduled_date && t.scheduled_date < t0 && !t.done_at && !isFollow(t) && <span className="bchip bchip-late">gecikti</span>}
            </span>
          )}
        </button>
        {t && !t.done_at && !isFollow(t) && (
          <button type="button" className="prow-mv" aria-label="Dünyasını değiştir (İş ↔ diğer)" title="Taşı: İş ↔ diğer dünya" onClick={() => setMv(t)}>
            <Icon name="swap" size={17} />
          </button>
        )}
        {t && (
          <button type="button" className={'checkbox' + (t.done_at ? ' is-on' : '')} aria-pressed={!!t.done_at || isFollow(t)} aria-label={t.done_at ? 'Geri al' : isFollow(t) ? 'Takip ediliyor: dokun, tamamen kapat' : 'Tamamlandı'} onClick={() => toggleDone(t)} title={isFollow(t) ? 'Takip ediliyor. Cevap gelince turuncu tike dokun: tamamen kapanır' : undefined}>
            {(t.done_at || isFollow(t)) && <Icon name="check" size={14} />}
          </button>
        )}
      </div>
    );
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = buildTask(cap, dest === 'today' ? 'today' : null);
    if (!t) return;
    setCap('');
    setSheet(false);
    const toDay = dest === 'today' && t.scheduled_date === t0 && !isToday;
    const area = dest === 'today' ? (work ? WORK : null) : undefined;
    await add({ ...(toDay ? { ...t, scheduled_date: day } : t), ...(area !== undefined ? { area } : {}) });
    setToast(t.bucket === 'inbox' ? "Inbox'a gitti" : (toDay ? 'O güne eklendi' : t.scheduled_date === t0 ? 'Bugüne eklendi' : 'Kaydedildi') + (dest === 'today' ? (work ? ' · İş' : ' · Diğer') : ''));
    window.setTimeout(() => setToast(null), 2000);
  };

  return (
    <section className={'screen ptoday' + (mode ? ' is-moding' : '')}>
      <header className="ptoday-hd">
        <div>
          <h1 className="h1">{isToday ? DAY_LONG[weekdayIndex(day)] : `${dayTitle(day)}${dayTitle(day) === DAY_LONG[weekdayIndex(day)] ? '' : ' · ' + DAY_LONG[weekdayIndex(day)]}`}</h1>
          <span className="muted small">{d.getDate()} {MONTHS[d.getMonth()]} · {open} görev açık</span>
        </div>
        {isToday && <WeatherChip />}
      </header>
      <div className="ptoday-nav"><DayNav day={day} setDay={setDay} /><ZoomCtl /></div>

      {next && (
        <div className="pnow">
          <span className="pnow-k">{next.live ? 'Şu an' : `Sıradaki · ${untilText(next.mins)}`}</span>
          <b>{next.ev.title}</b>
          <span className="pnow-pill mono">{hm(next.ev.starts_at)}{next.ev.ends_at ? '–' + hm(next.ev.ends_at) : ''}</span>
        </div>
      )}

      <div className="bmodes-row">
        {miss && (
          <button type="button" className="balert" onClick={() => onOpen(miss)}>
            <Icon name="flag" size={15} /> <span>Kaçırma: <b className="mono">{miss.time_of_day!.slice(0, 5)}</b> {label(miss)}</span>
          </button>
        )}
        <ModeButtons mode={mode} setMode={setMode} />
      </div>
      <ModeHint mode={mode} onDone={() => setMode(null)} />

      <div className="pseg" role="tablist">
        {([['all', 'Hepsi'], ['work', 'İş'], ['life', 'Diğer dünyalar']] as [Filter, string][]).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={f === k} className={f === k ? 'is-on' : ''} onClick={() => setF(k)}>{l}</button>
        ))}
      </div>

      <h2 className="ph2">Günün akışı</h2>
      <div className="pflow">
        {loading && <p className="muted">Yükleniyor…</p>}
        {!loading && flow.length === 0 && <p className="muted small">Saatli bir şey yok.</p>}
        {flow.map((r, i) => (
          <div key={r.key + 'w'} style={{ display: 'contents' }}>
            {i === nowIdx && <div className="pnowline mono">{now} şimdi</div>}
            {row(r)}
          </div>
        ))}
      </div>

      <h2 className="ph2">Saati olmayanlar</h2>
      <div className="pflow">
        {!loading && loose.length === 0 && <p className="muted small">{isToday ? 'Bugün' : 'Bu gün'} için başka iş yok.</p>}
        {loose.map((t) => row({ key: t.id, time: null, task: t, title: label(t), meet: false }))}
      </div>

      <div className="pweekl"><WeekList onOpen={onOpen} day={day} tap={tap} /></div>

      <div className="plinks">
        <button type="button" className="text-btn" onClick={onDrawer}>Inbox {inbox} · Takip {waiting} <Icon name="right" size={14} /></button>
      </div>

      <button type="button" className="pfab" aria-label="Yakala" onClick={() => setSheet(true)}><Icon name="plus" size={26} /></button>

      {sheet && (
        <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && setSheet(false)}>
          <form className="sheet" onSubmit={save}>
            <div className="sheet-head"><h2 className="h2">Yakala</h2><button type="button" className="icon-btn" aria-label="Kapat" onClick={() => setSheet(false)}><Icon name="close" /></button></div>
            <textarea className="field field-lg" rows={3} autoFocus placeholder="Yaz ya da klavyedeki mikrofonla konuş…" value={cap} onChange={(e) => setCap(e.target.value)} />
            <div className="chips">
              <button type="button" className={'pill pill-sm' + (dest === 'inbox' ? ' is-on' : '')} onClick={() => setDest('inbox')}>Inbox</button>
              <button type="button" className={'pill pill-sm' + (dest === 'today' ? ' is-on' : '')} onClick={() => setDest('today')}>{isToday ? 'Bugüne ekle' : 'Bu güne ekle'}</button>
            </div>
            {dest === 'today' && (
              <div className="chips">
                <button type="button" className={'pill pill-sm' + (work ? ' is-on' : '')} onClick={() => setWork(true)}>İş</button>
                <button type="button" className={'pill pill-sm' + (!work ? ' is-on' : '')} onClick={() => setWork(false)}>Diğer dünyalar</button>
              </div>
            )}
            <p className="muted small">{dest === 'today' ? 'Doğrudan bugünün listesine girer.' : "Inbox'a gidenler Planla'da dünyasına yerleşir."}</p>
            <button className="btn btn-primary btn-lg" disabled={!cap.trim()}>Kaydet</button>
          </form>
        </div>
      )}
      {mv && <WorldPick task={mv} onClose={() => setMv(null)} />}
      {toast && <div className="ptoast" role="status">{toast}</div>}
    </section>
  );
}
