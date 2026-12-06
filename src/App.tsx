import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DndContext, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { lateTasks, StoreProvider, useStore } from './store';
import { Login } from './screens/Login';
import { Inbox, type InboxView } from './screens/Inbox';
import { SideCtx, inInbox, isSuggested, type DragHandlers } from './side';
import { Bugun } from './screens/Bugun';
import { Hafta } from './screens/Hafta';
import { Gecikenler } from './screens/Gecikenler';
import { Cekmece } from './screens/Cekmece';
import { Dunya } from './screens/Dunya';
import { DesktopToday } from './screens/Desktop';
import { TaskSheet } from './components/TaskSheet';
import { Icon } from './components/Icon';
import { ClaudeKeyBox } from './components/ClaudeKey';
import { longDate, today } from './dates';
import type { Task, World } from './types';

type Tab = 'inbox' | 'bugun' | 'gecikenler' | 'hafta' | 'dunya' | 'cekmece';
// Ana menü: Inbox · Bugün · Planla · Dünya (Çekmece, Planla'nın altında)
const TABS: [Tab, string, string][] = [
  ['inbox', 'Inbox', 'capture'],
  ['bugun', 'Bugün', 'sun'],
  ['gecikenler', 'Gecikenler', 'flag'],
  ['hafta', 'Planla', 'week'],
  ['dunya', 'Dünya', 'globe']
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
  return h === 'cekmece' || TABS.some(([t]) => t === h) ? (h as Tab) : 'bugun';
}

function loadOpen(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem('menu-acik') || '') || {}; } catch { return { inbox: true, hafta: true, dunya: true }; }
}

// Bugün / Planla menüye bırakma yeri (Inbox'tan sürüklerken)
function NavDrop({ id, on, children }: { id: string; on: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'to:' + id, disabled: !on });
  return <div ref={setNodeRef} className={'gdrop' + (on && isOver ? ' is-over' : '')}>{children}</div>;
}

function Shell() {
  const wide = useWide();
  const { tasks, worlds, error } = useStore();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [iv, setIv] = useState<InboxView>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState<Record<string, boolean>>(loadOpen);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [dunyaKey, setDunyaKey] = useState(0);
  const drag = useRef<DragHandlers>({});
  const open = tasks.find((t) => t.id === openId) || null;
  const onOpen = (t: Task) => setOpenId(t.id);
  const inbox = tasks.filter(inInbox);
  const nReview = inbox.filter(isSuggested).length;
  const late = lateTasks(tasks).length;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  useEffect(() => {
    history.replaceState(null, '', '#' + tab);
  }, [tab]);
  useEffect(() => { try { localStorage.setItem('menu-acik', JSON.stringify(menuOpen)); } catch { /* yok */ } }, [menuOpen]);

  const goWorld = (w: World) => {
    try { localStorage.setItem('dunya-secili', w.id); } catch { /* yok */ }
    setDunyaKey((k) => k + 1);
    setTab('dunya');
  };
  const go = (t: Tab, parent?: string) => {
    setTab(t);
    if (parent) setMenuOpen((m) => ({ ...m, [parent]: true }));
  };
  const toggle = (k: string) => setMenuOpen((m) => ({ ...m, [k]: !m[k] }));

  const screen =
    tab === 'inbox' ? <Inbox onOpen={onOpen} view={iv} setView={setIv} onGoWorld={goWorld} /> :
    tab === 'gecikenler' ? <Gecikenler onOpen={onOpen} /> :
    tab === 'hafta' ? <Hafta onOpen={onOpen} /> :
    tab === 'cekmece' ? <Cekmece onOpen={onOpen} /> :
    tab === 'dunya' ? <Dunya key={dunyaKey} onOpen={onOpen} /> :
    wide ? <DesktopToday onOpen={onOpen} /> : <Bugun onOpen={onOpen} onDrawer={() => setTab('cekmece')} />;

  const head = (t: Tab, label: string, icon: string, kids: boolean, count?: number) => {
    const on = tab === t || (t === 'hafta' && tab === 'cekmece');
    const opened = !!menuOpen[t];
    return (
      <div className={'gnav' + (on ? ' is-on' : '')}>
        <button type="button" className="gnav-b" aria-current={on ? 'page' : undefined} onClick={() => { setTab(t); if (kids) setMenuOpen((m) => ({ ...m, [t]: true })); }}>
          <Icon name={icon} size={18} /> <span>{label}</span>
          {count ? <small className="gnav-n">{count}</small> : null}
        </button>
        {kids && (
          <button type="button" className="gnav-arrow" aria-label={opened ? `${label} kapat` : `${label} aç`} aria-expanded={opened} onClick={() => toggle(t)}>
            <Icon name={opened ? 'down' : 'right'} size={14} />
          </button>
        )}
      </div>
    );
  };
  const sub = (label: string, on: boolean, fn: () => void, n?: number) => (
    <button type="button" className={'gsub-b' + (on ? ' is-on' : '')} onClick={fn}>
      <span className="ellipsis">{label}</span>{n ? <small>{n}</small> : null}
    </button>
  );

  const side = (
    <aside className="gside" aria-label="Ana menü">
      <div className="brand">Planlayıcı</div>
      {head('inbox', 'Inbox', 'capture', true, inbox.length)}
      {menuOpen.inbox && (
        <div className="gsub">
          {sub('Yeni', tab === 'inbox' && iv === 'new', () => { setIv('new'); go('inbox'); }, inbox.length - nReview)}
          {sub('Claude önerdi', tab === 'inbox' && iv === 'review', () => { setIv('review'); go('inbox'); }, nReview)}
        </div>
      )}
      <NavDrop id="today" on={tab === 'inbox'}>{head('bugun', 'Bugün', 'sun', false)}</NavDrop>
      <div className={'gnav' + (tab === 'gecikenler' ? ' is-on' : '')}>
        <button type="button" className="gnav-b" aria-current={tab === 'gecikenler' ? 'page' : undefined} onClick={() => setTab('gecikenler')}>
          <Icon name="flag" size={18} /> <span>Gecikenler</span>
          {late > 0 && <span className="tab-badge gnav-late">{late}</span>}
        </button>
      </div>
      <NavDrop id="plan" on={tab === 'inbox'}>{head('hafta', 'Planla', 'week', true)}</NavDrop>
      {menuOpen.hafta && (
        <div className="gsub">
          {sub('Bu hafta', tab === 'hafta', () => go('hafta'))}
          {sub('Çekmece', tab === 'cekmece', () => go('cekmece'), tasks.filter((t) => !t.done_at && (t.bucket === 'waiting' || t.bucket === 'someday')).length)}
        </div>
      )}
      {head('dunya', 'Dünya', 'globe', true)}
      {menuOpen.dunya && (
        tab === 'dunya' || tab === 'inbox'
          ? <div className="gsub gslot" ref={setSlot} />
          : <div className="gsub">{worlds.map((w) => <span key={w.id}>{sub(w.name, false, () => goWorld(w))}</span>)}</div>
      )}
      <div className="gside-foot">
        <span className="mono muted small">{longDate(today()).toLocaleUpperCase('tr')}</span>
        <button type="button" className="icon-btn" aria-label="Çıkış yap" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={18} /></button>
      </div>
    </aside>
  );

  return (
    <SideCtx.Provider value={{ wide, slot: wide && menuOpen.dunya && (tab === 'dunya' || tab === 'inbox') ? slot : null, drag }}>
      <DndContext sensors={sensors}
        onDragStart={(e) => drag.current.start?.(e)}
        onDragCancel={() => drag.current.cancel?.()}
        onDragEnd={(e) => drag.current.end?.(e)}>
        <div className={wide ? 'app app-wide' : 'app'}>
          {wide && side}
          <div className="gmain">
            {error && <div className="banner" role="alert">Bir sorun oldu: {error}</div>}
            <ClaudeKeyBox />
            <main className={wide ? 'main-wide' : 'main'}>{screen}</main>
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
