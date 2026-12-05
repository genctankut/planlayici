import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { lateTasks, StoreProvider, useStore } from './store';
import { Login } from './screens/Login';
import { Yakala } from './screens/Yakala';
import { Bugun } from './screens/Bugun';
import { Hafta } from './screens/Hafta';
import { Cekmece } from './screens/Cekmece';
import { Dunya } from './screens/Dunya';
import { DesktopToday } from './screens/Desktop';
import { Gecikenler } from './screens/Gecikenler';
import { TaskSheet } from './components/TaskSheet';
import { Icon } from './components/Icon';
import { ClaudeKeyBox } from './components/ClaudeKey';
import { longDate, today } from './dates';
import type { Task } from './types';

type Tab = 'yakala' | 'bugun' | 'gecikenler' | 'hafta' | 'dunya' | 'cekmece';
const TABS: [Tab, string, string][] = [
  ['yakala', 'Yakala', 'capture'],
  ['bugun', 'Bugün', 'sun'],
  ['gecikenler', 'Gecikenler', 'flag'],
  ['hafta', 'Hafta', 'week'],
  ['dunya', 'Dünya', 'globe'],
  ['cekmece', 'Çekmece', 'drawer']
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
  const h = window.location.hash.replace('#', '') as Tab;
  return TABS.some(([t]) => t === h) ? h : 'bugun';
}

function Shell() {
  const wide = useWide();
  const { tasks, error } = useStore();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = tasks.find((t) => t.id === openId) || null;
  const late = lateTasks(tasks).length;
  const badge = (t: Tab) => (t === 'gecikenler' && late > 0 ? <span className="tab-badge">{late}</span> : null);
  const onOpen = (t: Task) => setOpenId(t.id);

  useEffect(() => {
    history.replaceState(null, '', '#' + tab);
  }, [tab]);

  const screen =
    tab === 'yakala' ? <Yakala onOpen={onOpen} /> :
    tab === 'gecikenler' ? <Gecikenler onOpen={onOpen} /> :
    tab === 'hafta' ? <Hafta onOpen={onOpen} /> :
    tab === 'cekmece' ? <Cekmece onOpen={onOpen} /> :
    tab === 'dunya' ? <Dunya onOpen={onOpen} /> :
    wide ? <DesktopToday onOpen={onOpen} /> : <Bugun onOpen={onOpen} onDrawer={() => setTab('cekmece')} />;

  return (
    <div className={wide ? 'app app-wide' : 'app'}>
      {wide && (
        <header className="topbar">
          <div className="brand">Planlayıcı</div>
          <nav className="top-tabs" aria-label="Bölümler">
            {TABS.map(([t, l]) => (
              <button key={t} type="button" className={'top-tab' + (tab === t ? ' is-on' : '')} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{l}{badge(t)}</button>
            ))}
          </nav>
          <div className="row-gap">
            <span className="mono muted small">{longDate(today()).toLocaleUpperCase('tr')}</span>
            <button type="button" className="icon-btn" aria-label="Çıkış yap" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={18} /></button>
          </div>
        </header>
      )}
      {error && <div className="banner" role="alert">Bir sorun oldu: {error}</div>}
      <ClaudeKeyBox />
      <main className={wide ? 'main-wide' : 'main'}>{screen}</main>
      {!wide && (
        <nav className="bottom-nav" aria-label="Ana menü">
          {TABS.map(([t, l, ic]) => (
            <button key={t} type="button" className={'nav-btn' + (tab === t ? ' is-on' : '')} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
              <span className="nav-ic"><Icon name={ic} size={22} />{badge(t)}</span>
              {l}
            </button>
          ))}
        </nav>
      )}
      <TaskSheet task={open} onClose={() => setOpenId(null)} />
    </div>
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
