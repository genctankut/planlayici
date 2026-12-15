import { useState } from 'react';
import { eventsOn, label, useStore } from '../store';
import { addDays, DAY_LONG, MONTHS, parse, today, weekdayIndex } from '../dates';
import { ZoomMini } from '../components/Zoom';
import { WeatherChip } from '../components/WeatherChip';
import { Icon } from '../components/Icon';
import { buildTask } from '../capture';
import { WeekList, guessWork } from '../components/WeekList';
import { dayList, dayTitle, hm, isFollow, isWork, nowHM, WORK } from '../today';
import { isEvent, type Task } from '../types';
import { WorldPick } from '../components/WorldPick';
import { QuickNote } from '../components/QuickNote';
import { ModeHint, ModeMini, modeClass, useModeTap, type TapMode } from '../components/TaskModes';

interface Row {
  key: string;
  time: string | null;
  end?: string | null;
  task?: Task;
  title: string;
  meet: boolean;
  past?: boolean;
}

// Telefon Bugün (9 Ara, Tankut): tek liste yukarıdan aşağı. Önce İş + toplantılar, sonra diğer dünyalar,
// en altta Takip edilenler + Bu haftaki işler. Gün okları ve kart boyu başlıkta küçük; 5 dk / Takip İş başlığının yanında.
export function Bugun({ onOpen, onInbox }: { onOpen: (t: Task) => void; onInbox: () => void }) {
  const { tasks, events, loading, toggleDone, add } = useStore();
  const t0 = today();
  // Gezilen gün (oklarla önceki/sonraki güne geçilir)
  const [day, setDay] = useState(t0);
  const isToday = day === t0;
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
  const open = list.filter((t) => !t.done_at && !isFollow(t)).length;
  const now = nowHM();
  const inbox = tasks.filter((t) => t.bucket === 'inbox' && !t.done_at).length;

  // Bir bölümün satırları: saatliler saat sırasıyla (toplantılar dahil), sonra saatsizler.
  const rows = (work: boolean): Row[] => {
    const mine = list.filter((t) => isWork(t) === work);
    const timed: Row[] = [
      ...(work
        ? eventsOn(events, day).map((e) => ({
            key: e.id,
            time: e.all_day ? null : hm(e.starts_at),
            end: e.ends_at && !e.all_day ? hm(e.ends_at) : null,
            title: e.title,
            meet: true,
            past: new Date(e.ends_at || e.starts_at).getTime() < Date.now()
          }))
        : []),
      ...mine.filter((t) => t.time_of_day && !t.all_day).map((t) => ({ key: t.id, time: t.time_of_day!.slice(0, 5), end: isEvent(t) && t.end_time ? t.end_time.slice(0, 5) : null, task: t, title: label(t), meet: false }))
    ].sort((x, y) => (x.time || '00:00').localeCompare(y.time || '00:00'));
    return [...timed, ...mine.filter((t) => !t.time_of_day || t.all_day).map((t) => ({ key: t.id, time: null, task: t, title: label(t), meet: false }))];
  };
  const workRows = rows(true);
  const lifeRows = rows(false);

  const d = parse(day);

  const row = (r: Row) => {
    const t = r.task;
    return (
      <div key={r.key} className={'prow' + (r.meet ? ' is-meet' : '') + (t && isEvent(t) ? ' is-ev' : '') + (t?.done_at ? ' is-done' : '') + (t ? modeClass(t) : '') + (r.past ? ' is-past' : '')}>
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
        {t && !t.done_at && !isFollow(t) && !isEvent(t) && (
          <button type="button" className="prow-mv" aria-label="Dünyasını değiştir (İş ↔ diğer)" title="Taşı: İş ↔ diğer dünya" onClick={() => setMv(t)}>
            <Icon name="swap" size={17} />
          </button>
        )}
        {t && isEvent(t) && (
          <span className="ev-mark" title="Takvim etkinliği" aria-label="Takvim etkinliği"><Icon name="week" size={15} /></span>
        )}
        {t && !isEvent(t) && (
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

  // "şimdi" çizgisi: bugünse ilk gelecek saatli satırın üstünde
  const block = (list: Row[], empty: string) => {
    const nowIdx = isToday ? list.findIndex((r) => r.time && r.time > now) : -1;
    return (
      <div className="pflow">
        {!loading && list.length === 0 && <p className="muted small">{empty}</p>}
        {list.map((r, i) => (
          <div key={r.key + 'w'} style={{ display: 'contents' }}>
            {i === nowIdx && <div className="pnowline mono">{now} şimdi</div>}
            {row(r)}
          </div>
        ))}
      </div>
    );
  };

  return (
    <section className={'screen ptoday' + (mode ? ' is-moding' : '')}>
      <header className="ptoday-hd ptoday-hd2">
        <div className="ptoday-ttl">
          <h1 className="h1">{DAY_LONG[weekdayIndex(day)]}</h1>
          <span className="muted small">
            {!isToday && dayTitle(day) !== DAY_LONG[weekdayIndex(day)] && <>{dayTitle(day)} · </>}
            {d.getDate()} {MONTHS[d.getMonth()]} · {open} açık
            {!isToday && <> · <button type="button" className="text-btn ptoday-back" onClick={() => setDay(t0)}>Bugüne dön</button></>}
          </span>
        </div>
        <div className="ptoday-ctl">
          <div className="minictl" role="group" aria-label="Gün değiştir">
            <button type="button" aria-label="Önceki gün" onClick={() => setDay(addDays(day, -1))}><Icon name="left" size={16} /></button>
            <button type="button" aria-label="Sonraki gün" onClick={() => setDay(addDays(day, 1))}><Icon name="right" size={16} /></button>
          </div>
          <ZoomMini />
        </div>
        {isToday && <WeatherChip />}
      </header>

      {isToday && <QuickNote />}

      <div className="psec-row">
        <h2 className="ph2">İş ve toplantılar</h2>
        <ModeMini mode={mode} setMode={setMode} />
      </div>
      <ModeHint mode={mode} onDone={() => setMode(null)} />
      {loading && <p className="muted">Yükleniyor…</p>}
      {block(workRows, 'İş ya da toplantı yok.')}

      <h2 className="ph2">Diğer dünyalar</h2>
      {block(lifeRows, (isToday ? 'Bugün' : 'Bu gün') + ' için başka iş yok.')}

      <div className="pweekl"><WeekList onOpen={onOpen} day={day} tap={tap} /></div>

      <div className="plinks">
        <button type="button" className="text-btn" onClick={onInbox}>Inbox {inbox} <Icon name="right" size={14} /></button>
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
