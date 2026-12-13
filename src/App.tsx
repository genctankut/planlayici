import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DndContext, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { lateTasks, StoreProvider, useStore } from './store';
import { Login } from './screens/Login';
import { Inbox } from './screens/Inbox';
import { SideCtx, inInbox, type DragHandlers } from './side';
import { Bugun } from './screens/Bugun';
import { Hafta } from './screens/Hafta';
import { Gecikenler } from './screens/Gecikenler';
import { Cekmece } from './screens/Cekmece';
import { Dunya } from './screens/Dunya';
import { Notlar } from './screens/Notlar';
import { Projeler } from './screens/Projeler';
import { DesktopToday } from './screens/Desktop';
import { TaskSheet } from './components/TaskSheet';
import { Icon } from './components/Icon';
import { ClaudeKeyBox } from './components/ClaudeKey';
import { longDate, today } from './dates';
import type { Task, World } from './types';

type Tab = 'inbox' | 'bugun' | 'gecikenler' | 'hafta' | 'dunya' | 'notlar' | 'projeler' | 'cekmece';
// Ana menü: Inbox · Bugün · Planla · Dünya · Gecikenler (Planla ortada). Planla açıkken altta Planlanacaklar / Bir gün / Claude önerileri.
const TABS: [Tab, string, string][] = [
  ['inbox', 'Inbox', 'capture'],
  ['bugun', 'Bugün', 'sun'],
  ['hafta', 'Planla', 'week'],
  ['dunya', 'Dünya', 'globe'],
  ['notlar', 'Notlar', 'note'],
  ['projeler', 'Projeler', 'project'],
  ['gecikenler', 'Gecikenler', 'flag']
];

function useWide() {
  const q = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

function initialTab(): Tab {
  const h = window.location.hash.replace('#', '');
  if (h === 'yakala') return 'inbox';
  // Telefonda uygulama her açılışta Bugün ile başlar (9 Ara, Tankut)
  if (!window.matchMedia('(min-width: 1024px)').matches) return 'bugun';
  return h === 'cekmece' || TABS.some(([t]) => t === h) ? (h as Tab) : 'bugun';
}

// Bugün / Planla menüye bırakma yeri (Inbox'tan sürüklerken)
function NavDrop({ id, on, children }: { id: string; on: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'to:' + id, disabled: !on });
  return <div ref={setNodeRef} className={'gdrop' + (on && isOver ? ' is-over' : '')}>{children}</div>;
}

function Shell() {
  const wide = useWide();
  const { tasks, error } = useStore();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [openId, setOpenId] = useState<string | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [planSlot, setPlanSlot] = useState<HTMLElement | null>(null);
  const [dunyaKey, setDunyaKey] = useState(0);
  const drag = useRef<DragHandlers>({});
  const open = tasks.find((t) => t.id === openId) || null;
  const onOpen = (t: Task) => setOpenId(t.id);
  const inbox = tasks.filter(inInbox);
  const late = lateTasks(tasks).length;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  useEffect(() => {
    history.replaceState(null, '', '#' + tab);
  }, [tab]);

  // Telefonda uygulama 10 dakikadan uzun arka planda kaldıysa geri gelince Bugün açılır.
  useEffect(() => {
    if (wide) return;
    let hidden = 0;
    const on = () => {
      if (document.visibilityState === 'hidden') hidden = Date.now();
      else if (hidden && Date.now() - hidden > 10 * 60 * 1000) { setOpenId(null); setTab('bugun'); }
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [wide]);

  const goWorld = (w: World) => {
    try { localStorage.setItem('dunya-secili', w.id); } catch { /* yok */ }
    setDunyaKey((k) => k + 1);
    setTab('dunya');
  };
  const tree = tab === 'dunya' || tab === 'inbox';

  const screen =
    tab === 'inbox' ? <Inbox onOpen={onOpen} onGoWorld={goWorld} /> :
    tab === 'gecikenler' ? <Gecikenler onOpen={onOpen} /> :
    tab === 'hafta' ? <Hafta onOpen={onOpen} onGoWorld={goWorld} /> :
    tab === 'cekmece' ? <Cekmece onOpen={onOpen} /> :
    tab === 'dunya' ? <Dunya key={dunyaKey} onOpen={onOpen} /> :
    tab === 'notlar' ? <Notlar /> :
    tab === 'projeler' ? <Projeler onOpen={onOpen} /> :
    wide ? <DesktopToday onOpen={onOpen} /> : <Bugun onOpen={onOpen} onInbox={() => setTab('inbox')} />;

  // Ana menü: üstte sabit 5 tuş (masaüstü). Sol taraf yalnızca ekranın kendi listesi için:
  // Planla → Planlanacaklar / Bir gün / Claude önerileri; Dünya ve Inbox → dünya ağacı.
  const head = (t: Tab, label: string, icon: string, extra?: ReactNode) => {
    const on = tab === t || (t === 'hafta' && tab === 'cekmece');
    return (
      <div className={'gnav' + (on ? ' is-on' : '')}>
        <button type="button" className="gnav-b" aria-current={on ? 'page' : undefined} onClick={() => setTab(t)}>
          <Icon name={icon} size={18} /> <span>{label}</span>{extra}
        </button>
      </div>
    );
  };

  const top = (
    <header className="gtop" aria-label="Ana menü">
      <div className="brand">Planlayıcı</div>
      <nav className="gtop-nav">
        {head('inbox', 'Inbox', 'capture', inbox.length ? <small className="gnav-n">{inbox.length}</small> : null)}
        <NavDrop id="today" on={tab === 'inbox'}>{head('bugun', 'Bugün', 'sun')}</NavDrop>
        <NavDrop id="plan" on={tab === 'inbox'}>{head('hafta', 'Planla', 'week')}</NavDrop>
        {head('dunya', 'Dünya', 'globe')}
        {head('notlar', 'Notlar', 'note')}
        {head('projeler', 'Projeler', 'project')}
        {head('gecikenler', 'Gecikenler', 'flag', late > 0 ? <span className="tab-badge gnav-late">{late}</span> : null)}
      </nav>
      <div className="gtop-end">
        <span className="mono muted small">{longDate(today()).toLocaleUpperCase('tr')}</span>
        <a className="gtop-link" href={import.meta.env.BASE_URL + 'butce/'}>Bütçe</a>
        <button type="button" className="icon-btn" aria-label="Çıkış yap" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={18} /></button>
      </div>
    </header>
  );

  const hasSide = tree || tab === 'hafta';
  const side = hasSide && (
    <aside className={'gside' + (tab === 'hafta' ? ' gside-plan' : '')} aria-label={tab === 'hafta' ? 'Planlanacaklar' : 'Dünyalar'}>
      {tree && <><div className="gside-h">Dünyalar</div><div className="gsub gslot" ref={setSlot} /></>}
      {tab === 'hafta' && <div className="gplan" ref={setPlanSlot} />}
    </aside>
  );

  return (
    <SideCtx.Provider value={{ wide, slot: wide && tree ? slot : null, planSlot: wide && tab === 'hafta' ? planSlot : null, drag }}>
      <DndContext sensors={sensors}
        onDragStart={(e) => drag.current.start?.(e)}
        onDragCancel={() => drag.current.cancel?.()}
        onDragEnd={(e) => drag.current.end?.(e)}>
        <div className={wide ? 'app app-wide' : 'app'}>
          {wide && top}
          <div className={wide ? 'gbody' : 'gbody-m'}>
            {wide && side}
            <div className="gmain">
              {error && <div className="banner" role="alert">Bir sorun oldu: {error}</div>}
              <ClaudeKeyBox />
              <main className={wide ? 'main-wide' : 'main'}>{screen}</main>
            </div>
          </div>
          {!wide && (
            <nav className="bottom-nav" aria-label="Ana menü">
              {TABS.map(([t, l, ic]) => {
                const on = tab === t || (t === 'hafta' && tab === 'cekmece');
                return (
                  <button key={t} type="button" className={'nav-btn' + (on ? ' is-on' : '')} aria-current={on ? 'page' : undefined} onClick={() => setTab(t)}>
                    <span className="nav-ic"><Icon name={ic} size={22} />{t === 'inbox' && inbox.length > 0 && <small className="nav-n">{inbox.length}</small>}{t === 'gecikenler' && late > 0 && <span className="tab-badge">{late}</span>}</span>
                    {l}
                  </button>
                );
              })}
            </nav>
          )}
          <TaskSheet task={open} onClose={() => setOpenId(null)} />
        </div>
      </DndContext>
    </SideCtx.Provider>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return null;
  if (!session) return <Login />;
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
