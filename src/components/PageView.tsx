import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { LinkChip } from './LinkChip';
import { NewPagePicker } from './NewPage';
import { Sheet } from './Sheet';
import { Places, LISTS, type ListMode, type Place } from './Places';
import { CardBlock, EMPTY_CARD } from './CardBlock';
import { FileBlock, removeNoteFile, uploadNoteFile } from './FileBlock';
import { NEW_TABLE, rowsToItems, tableRows, type Folder, type Item, type Page } from './Pages';
import type { Module } from '../modules';
import { useStore } from '../store';
import { supabase } from '../supabase';
import type { Project, Step } from '../types';

// Notion / OneNote gibi serbest sayfa: tam ekranda açılır, içine istediğin sırayla
// metin, başlık, yapılacaklar, tablo, link ve hazır modüller eklenir. Yazdıkça kendiliğinden kaydeder.

export type Block =
  | { id: string; type: 'text'; v: string }
  | { id: string; type: 'h'; v: string }
  | { id: string; type: 'todo'; items: { t: string; done?: boolean }[] }
  | { id: string; type: 'table'; rows: string[][] }
  | { id: string; type: 'link'; url: string; v: string }
  | { id: string; type: 'places'; items: Place[]; mode?: ListMode; cols?: string[] }
  | { id: string; type: 'card'; rows: Item[]; enc?: string | null }
  | { id: string; type: 'ul'; items: string[]; num?: boolean }
  | { id: string; type: 'callout'; v: string }
  | { id: string; type: 'hr' }
  | { id: string; type: 'file'; path: string; name: string; mime: string; size: number };
type BType = Block['type'];
type FileInfo = { path: string; name: string; mime: string; size: number };

const uid = () => Math.random().toString(36).slice(2, 10);
const make = (type: BType, mode?: ListMode | 'num', file?: FileInfo): Block => {
  switch (type) {
    case 'text': return { id: uid(), type, v: '' };
    case 'h': return { id: uid(), type, v: '' };
    case 'todo': return { id: uid(), type, items: [{ t: '' }] };
    case 'table': return { id: uid(), type, rows: tableRows(NEW_TABLE) };
    case 'link': return { id: uid(), type, url: '', v: '' };
    case 'places': return { id: uid(), type, items: [], mode: mode && mode !== 'num' ? mode : 'place' };
    case 'ul': return { id: uid(), type, items: [''], num: mode === 'num' };
    case 'callout': return { id: uid(), type, v: '' };
    case 'hr': return { id: uid(), type };
    case 'file': return { id: uid(), type, ...(file || { path: '', name: '', mime: '', size: 0 }) };
    case 'card': return { id: uid(), type, rows: EMPTY_CARD.map((x) => ({ ...x })) };
  }
};

// Eski sayfalar (tek tür) ve modül şablonları blok listesine çevrilir.
function fromKind(kind: Page['kind'], items: Item[], body: string | null, url: string | null): Block[] {
  const out: Block[] = [];
  if (kind === 'link') out.push({ id: uid(), type: 'link', url: url || '', v: '' });
  if (kind === 'checklist' && items.length) out.push({ id: uid(), type: 'todo', items: items.map((i) => ({ t: i.t, done: i.done })) });
  if (kind === 'table') out.push({ id: uid(), type: 'table', rows: items.length ? tableRows(items) : tableRows(NEW_TABLE) });
  if (body) out.push({ id: uid(), type: 'text', v: body });
  if (!out.length || out[out.length - 1].type !== 'text') out.push({ id: uid(), type: 'text', v: '' });
  return out;
}
// Eski "Bilgi kartı" notları (module 'card', satırlar items'ta ya da şifreli body'de) tek bir kart bloğuna çevrilir.
export const blocksOf = (p: Page): Block[] => (p.blocks?.length
  ? p.blocks.map((b) => (b.type === 'places' ? { ...b, items: b.items.map((x) => ({ ...x, busy: false })) } : b))
  : p.module === 'card'
    ? [p.body?.startsWith('enc1:')
        ? { id: uid(), type: 'card', rows: [], enc: p.body }
        : { id: uid(), type: 'card', rows: p.items?.length ? p.items.map((i) => ({ t: i.t, v: i.v || '' })) : EMPTY_CARD.map((x) => ({ ...x })) },
      { id: uid(), type: 'text', v: '' }]
    : fromKind(p.kind, p.items || [], p.body, p.url));
const LIST_MODULE: Record<string, ListMode> = { places: 'place', clothes: 'clothes', tech: 'tech', links: 'link', ideas: 'idea' };
export function moduleBlocks(m: Module, withHead = true): Block[] {
  if (m.id === 'note') return [make('text')];
  if (m.id === 'checklist') return [make('todo'), make('text')];
  if (m.id === 'table') return [make('table'), make('text')];
  if (m.id === 'link') return [make('link'), make('text')];
  const lm = LIST_MODULE[m.id];
  if (lm) return [...(withHead ? [{ id: uid(), type: 'h', v: m.title } as Block] : []), make('places', lm), make('text')];
  const head: Block[] = withHead ? [{ id: uid(), type: 'h', v: m.title }] : [];
  return [...head, ...fromKind(m.kind, m.items || [], m.body || null, null)];
}

// Claude'a sor ve önizlemeler için düz metin + ilk liste/tablo.
export function flatten(blocks: Block[]): { body: string; items: Item[]; url: string | null } {
  const lines: string[] = [];
  let items: Item[] | null = null;
  let url: string | null = null;
  for (const b of blocks) {
    if (b.type === 'text' || b.type === 'h') { if (b.v.trim()) lines.push(b.v); }
    else if (b.type === 'places') { lines.push(...b.items.map((x) => [b.mode === 'link' || b.mode === 'idea' ? '' : x.done ? '[x]' : '[ ]', x.name, b.mode === 'link' ? '' : x.kind, b.mode === 'link' ? '' : x.loc, x.note, ...Object.values(x.x || {}), x.url].filter(Boolean).join(' — '))); items ??= b.items.map((x) => ({ t: x.name || x.url, v: [x.kind, x.loc].filter(Boolean).join(' · '), done: !!x.done })); }
    else if (b.type === 'todo') { lines.push(...b.items.filter((i) => i.t.trim()).map((i) => `${i.done ? '[x]' : '[ ]'} ${i.t}`)); items ??= b.items.map((i) => ({ t: i.t, done: !!i.done })); }
    else if (b.type === 'table') { lines.push(...b.rows.map((r) => r.join(' | '))); items ??= rowsToItems(b.rows); }
    else if (b.type === 'card') { if (!b.enc) lines.push(...b.rows.filter((i) => i.t.trim() || (i.v || '').trim()).map((i) => `${i.t}: ${i.v || ''}`)); }
    else if (b.type === 'ul') lines.push(...b.items.filter((t) => t.trim()).map((t, k) => (b.num ? `${k + 1}. ${t}` : `• ${t}`)));
    else if (b.type === 'callout') { if (b.v.trim()) lines.push(b.v); }
    else if (b.type === 'file') { if (b.name) lines.push(b.name); }
    else if (b.type === 'link') { if (b.url) { lines.push(b.url); url ??= b.url; } if (b.v.trim()) lines.push(b.v); }
  }
  return { body: lines.join('\n'), items: items || [], url };
}

function Grow({ value, onChange, onKeyDown, className, placeholder, label, autoFocus }: {
  value: string; onChange: (v: string, caret: number) => void; onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  className?: string; placeholder?: string; label: string; autoFocus?: boolean;
}) {
  const r = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const el = r.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, [value]);
  return <textarea ref={r} rows={1} className={className} value={value} placeholder={placeholder} aria-label={label} autoFocus={autoFocus} onKeyDown={onKeyDown} onChange={(e) => onChange(e.target.value, e.target.selectionStart ?? e.target.value.length)} />;
}

// Telefonda çubuğun yeri: klavye açıksa klavyenin hemen üstü, değilse alt menünün üstü.
function useKb(): number {
  const calc = () => {
    const vv = window.visualViewport;
    const k = vv ? window.innerHeight - vv.height - vv.offsetTop : 0;
    if (k > 80) return k;
    return (document.querySelector('.bottom-nav') as HTMLElement | null)?.offsetHeight || 0;
  };
  const [b, setB] = useState(0);
  useEffect(() => {
    const f = () => setB(calc());
    f();
    window.visualViewport?.addEventListener('resize', f);
    window.visualViewport?.addEventListener('scroll', f);
    window.addEventListener('resize', f);
    return () => { window.visualViewport?.removeEventListener('resize', f); window.visualViewport?.removeEventListener('scroll', f); window.removeEventListener('resize', f); };
  }, []);
  return b;
}

// Eklenebilen bloklar (11 Ara, Tankut seçti): az ama kullanışlı. "/" yazınca ya da + ile açılır.
type AddKey = 'text' | 'h' | 'ul' | 'ol' | 'todo' | 'table' | 'links' | 'places' | 'file' | 'callout' | 'hr';
const ADD: { k: AddKey; l: string; d: string; ic: string }[] = [
  { k: 'text', l: 'Metin', d: 'Serbest yazı', ic: 'text' },
  { k: 'h', l: 'Başlık', d: 'Bölüm başlığı', ic: 'heading' },
  { k: 'ul', l: 'Madde listesi', d: '• işaretli maddeler', ic: 'list' },
  { k: 'ol', l: 'Numaralı liste', d: '1, 2, 3 diye sıralı', ic: 'olist' },
  { k: 'todo', l: 'Yapılacaklar', d: 'Tikli maddeler', ic: 'check' },
  { k: 'table', l: 'Tablo', d: 'Satır ve sütun', ic: 'table' },
  { k: 'links', l: 'Link listesi', d: 'Link yapıştır, adı kendiliğinden gelir', ic: 'link' },
  { k: 'places', l: 'Yerler (Maps)', d: 'Google Maps linki: ad, tür, konum', ic: 'globe' },
  { k: 'file', l: 'Fotoğraf / dosya', d: 'Telefondan ya da bilgisayardan', ic: 'image' },
  { k: 'callout', l: 'Not kutusu', d: 'Öne çıkan kısa not', ic: 'info' },
  { k: 'hr', l: 'Ayırıcı', d: 'Bölümleri ayıran çizgi', ic: 'minus' }
];
const blockOf = (k: AddKey): Block =>
  k === 'ol' ? make('ul', 'num') : k === 'links' ? make('places', 'link') : k === 'places' ? make('places', 'place') : make(k as BType);
// Satır başında yazınca blok olur: "- " madde, "1. " numaralı, "[] " yapılacak, "# " başlık, "> " not kutusu, "---" ayırıcı.
const SHORT: Record<string, AddKey> = { '- ': 'ul', '* ': 'ul', '• ': 'ul', '1. ': 'ol', '[] ': 'todo', '[ ] ': 'todo', '# ': 'h', '> ': 'callout', '---': 'hr' };
const trLow = (x: string) => x.toLocaleLowerCase('tr');
const slashHits = (q: string) => ADD.filter((a) => !q || trLow(a.l + ' ' + a.d).includes(trLow(q)));
// Telefonda klavyenin üstünde duran kısa çubuk
const BAR: AddKey[] = ['h', 'ul', 'todo', 'table', 'file'];

// Bloktaki seçili metin ya da imlecin olduğu satır; yoksa bloğun ilk dolu satırı (nottan görev yapmak için).
function lineOf(b: Block, el: Element | null): string {
  const a = el as HTMLTextAreaElement | HTMLInputElement | null;
  if (a && 'value' in a && typeof a.selectionStart === 'number' && a.closest('#b-' + b.id)) {
    const v = a.value, st = a.selectionStart ?? 0, en = a.selectionEnd ?? st;
    if (en > st) return v.slice(st, en).trim();
    const ls = v.lastIndexOf('\n', st - 1) + 1; let le = v.indexOf('\n', st); if (le < 0) le = v.length;
    if (v.slice(ls, le).trim()) return v.slice(ls, le).trim();
  }
  const first = (xs: string[]) => xs.map((x) => x.trim()).find(Boolean) || '';
  if (b.type === 'text' || b.type === 'h' || b.type === 'callout') return first(b.v.split('\n'));
  if (b.type === 'ul') return first(b.items);
  if (b.type === 'todo') return first(b.items.filter((i) => !i.done).map((i) => i.t));
  return '';
}

export function PageView({ page, folders, where, onSave, onDelete, onClose, onTask, links, templates = true }: {
  page: Page; folders: Folder[]; where: string; templates?: boolean;
  onSave: (p: Page) => void; onDelete: (p: Page) => void; onClose: () => void;
  /** Verilirse blok menüsünde "Görev yap": seçili metin ya da satır göreve dönüşür (proje notları). */
  onTask?: (text: string) => void;
  /** Bu nota bağlı görevler: dokununca not kapanır, göreve gidilir. */
  links?: { label: string; onClick: () => void }[];
}) {
  const sel = useRef('');
  const [made, setMade] = useState<string | null>(null);
  const { add: addTask, worlds } = useStore();
  const root = useRef<HTMLElement>(null);
  // Seçimden görev (13 Ara, Tankut): not içinde metin seçilince "Inbox'a at" / "Planla'ya at" düğmesi çıkar.
  const [pick, setPick] = useState<{ t: string; x: number; y: number } | null>(null);
  const lastPt = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const check = () => {
      const r = root.current;
      if (!r) return;
      const a = document.activeElement as HTMLTextAreaElement | HTMLInputElement | null;
      let t = '';
      let box: DOMRect | null = null;
      if (a && r.contains(a) && 'value' in a && typeof a.selectionStart === 'number' && !a.closest('.pv-pick')) {
        const st = a.selectionStart ?? 0, en = a.selectionEnd ?? st;
        if (en > st) { t = a.value.slice(st, en); box = a.getBoundingClientRect(); }
      } else {
        const ws = window.getSelection();
        if (ws && !ws.isCollapsed && ws.anchorNode && r.contains(ws.anchorNode)) { t = ws.toString(); if (ws.rangeCount) box = ws.getRangeAt(0).getBoundingClientRect(); }
      }
      t = t.replace(/\s+/g, ' ').trim();
      if (!t || !box) { setPick(null); return; }
      const p = lastPt.current;
      const x = p ? p.x : box.left + box.width / 2;
      const y = p && p.y >= box.top - 4 && p.y <= box.bottom + 4 ? p.y : box.top;
      setPick({ t, x, y });
    };
    const pt = (e: MouseEvent) => { lastPt.current = { x: e.clientX, y: e.clientY }; setTimeout(check, 0); };
    const key = () => { lastPt.current = null; setTimeout(check, 0); };
    document.addEventListener('selectionchange', check);
    document.addEventListener('mouseup', pt);
    document.addEventListener('keyup', key);
    document.addEventListener('select', check, true);
    return () => {
      document.removeEventListener('selectionchange', check);
      document.removeEventListener('mouseup', pt);
      document.removeEventListener('keyup', key);
      document.removeEventListener('select', check, true);
    };
  }, []);
  const world = worlds.find((w) => w.id === page.world_id) || null;
  const toast = (m: string) => { setMade(m); setTimeout(() => setMade((x) => (x === m ? null : x)), 2500); };
  // Projeye at: önce proje, sonra (varsa) adım seçilir.
  const [toProj, setToProj] = useState<{ t: string; ps: Project[]; steps: Step[]; pr: Project | null } | null>(null);
  const openProj = async () => {
    if (!pick) return;
    const t = pick.t.length > 200 ? pick.t.slice(0, 200) + '…' : pick.t;
    setPick(null);
    const [a, b] = await Promise.all([
      supabase.from('plan_projects').select('*').eq('archived', false).order('created_at'),
      supabase.from('plan_project_steps').select('*').order('sort_order')
    ]);
    if (a.error) return toast('Projeler açılamadı.');
    const rank = (p: Project) => (p.world_id === page.world_id ? 0 : 1) + (p.status === 'bitti' ? 2 : 0);
    const ps = ((a.data || []) as Project[]).sort((x, y) => rank(x) - rank(y));
    setToProj({ t, ps, steps: ((b.data || []) as Step[]).filter((x) => !x.done_at), pr: null });
  };
  const toProject = async (pr: Project, st: Step | null) => {
    if (!toProj) return;
    const t = toProj.t;
    setToProj(null);
    const w = worlds.find((x) => x.id === pr.world_id);
    const r = await addTask({ title: t, bucket: 'project', area: w?.name ?? world?.name ?? null, project_id: pr.id, step_id: st?.id ?? null, from_page_id: page.id });
    if (!r) return toast('Atılamadı, tekrar dene.');
    toast(`${pr.name} projesine atıldı` + (st ? ` · ${st.title}` : ''));
  };
  const capture = async (to: 'inbox' | 'plan') => {
    if (!pick) return;
    const t = pick.t.length > 200 ? pick.t.slice(0, 200) + '…' : pick.t;
    setPick(null);
    // Notun dünyası varsa görev o dünyaya gider (genel Inbox'ta durmaz); dünyasız (hızlı) not ise Inbox'a.
    const row = to === 'plan'
      ? { title: t, bucket: 'plan' as const, w_plan: true, area: world?.name ?? null, from_page_id: page.id }
      : world
        ? { title: t, bucket: 'plan' as const, area: world.name, from_page_id: page.id }
        : { title: t, bucket: 'inbox' as const, from_page_id: page.id };
    const r = await addTask(row);
    if (!r) return toast('Atılamadı, tekrar dene.');
    toast(to === 'plan' ? 'Planla’ya atıldı' + (world ? ` · ${world.name}` : '') : world ? `${world.name} listesine atıldı` : 'Inbox’a atıldı');
  };
  const [title, setTitle] = useState(page.title);
  const [blocks, setBlocks] = useState<Block[]>(() => blocksOf(page));
  const [folder, setFolder] = useState(page.folder_id);
  const [pinned, setPinned] = useState(page.pinned);
  const [adding, setAdding] = useState<number | null>(null); // hangi bloğun arkasına eklenecek
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const focusItem = useRef<{ id: string; k: number } | null>(null);
  const [state, setState] = useState<'saved' | 'dirty'>('saved');
  const [slash, setSlash] = useState<{ id: string; q: string; start: number; k: number } | null>(null);
  const [upl, setUpl] = useState<string>(''); // dosya yükleme durumu
  const fileIn = useRef<HTMLInputElement>(null);
  const fileAt = useRef<number>(-1);
  const cur = useRef<string | null>(null); // son yazılan blok (çubuk ve + buraya ekler)
  const kb = useKb();
  const first = useRef(true);
  const latest = useRef<Page>(page);

  const build = (): Page => {
    const f = flatten(blocks);
    return { ...page, title, folder_id: folder, pinned, blocks, body: f.body || null, items: f.items, url: f.url, module: page.module === 'card' ? 'note' : page.module };
  };
  latest.current = build();

  // Yazdıkça kaydet (0,7 sn sonra); geri dönerken de kaydeder.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setState('dirty');
    const t = setTimeout(() => { onSave(latest.current); setState('saved'); }, 700);
    return () => clearTimeout(t);
  }, [title, blocks, folder, pinned]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => { if (state === 'dirty') onSave(latest.current); onClose(); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !menu && adding === null && !slash && back();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  useEffect(() => {
    if (!menu) return;
    const c = () => setMenu(null);
    document.addEventListener('click', c);
    return () => document.removeEventListener('click', c);
  }, [menu]);

  const put = (id: string, patch: Partial<Block>) => setBlocks((bs) => bs.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)));
  const insert = (at: number, nb: Block[]) => {
    setBlocks((bs) => [...bs.slice(0, at + 1), ...nb, ...bs.slice(at + 1)]);
    setAdding(null);
    setFocusId(nb[0]?.id ?? null);
  };
  // Boş metin satırındaysan blok onun yerine geçer; sonda kalırsa altına yazı satırı açılır.
  const place = (at: number, nb: Block) => {
    setAdding(null);
    setSlash(null);
    setBlocks((bs) => {
      const i = Math.min(Math.max(at, -1), bs.length - 1);
      const t = bs[i];
      const swap = t && t.type === 'text' && !t.v.trim();
      const head = swap ? bs.slice(0, i) : bs.slice(0, i + 1);
      const tail = bs.slice(i + 1);
      const extra = !tail.length || nb.type === 'hr' ? [make('text')] : [];
      const out = [...head, nb, ...extra, ...tail];
      cur.current = nb.id;
      return out;
    });
    setFocusId(nb.type === 'hr' || nb.type === 'file' ? null : nb.id);
  };
  const here = () => { const i = blocks.findIndex((b) => b.id === cur.current); return i < 0 ? blocks.length - 1 : i; };
  const add = (k: AddKey, at: number) => {
    if (k === 'file') { fileAt.current = at; fileIn.current?.click(); return; }
    place(at, blockOf(k));
  };
  const gotFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 25e6) { setUpl('Dosya 25 MB’den büyük olamaz'); return; }
    setAdding(null);
    setUpl('Yükleniyor…');
    try {
      const nb = make('file');
      const info = await uploadNoteFile(f, nb.id);
      place(fileAt.current, { ...nb, ...info } as Block);
      setUpl('');
    } catch (x) {
      setUpl('Yüklenemedi: ' + (x as Error).message);
    }
  };
  // "/" menüsünden seçim: "/tab" yazısı silinir, blok imlecin olduğu yere girer.
  const pickSlash = (k: AddKey) => {
    if (!slash) return;
    const i = blocks.findIndex((b) => b.id === slash.id);
    const b = blocks[i];
    if (!b || b.type !== 'text') { setSlash(null); return; }
    const before = b.v.slice(0, slash.start).replace(/\n$/, '');
    const after = b.v.slice(slash.start + 1 + slash.q.length).replace(/^\n/, '');
    setSlash(null);
    const rest: Block[] = [...(before ? [{ ...b, v: before } as Block] : [])];
    if (k === 'file') {
      put(b.id, { v: [before, after].filter(Boolean).join('\n') });
      fileAt.current = i;
      fileIn.current?.click();
      return;
    }
    const nb = blockOf(k);
    const tail = after ? [{ id: uid(), type: 'text', v: after } as Block] : (i === blocks.length - 1 || nb.type === 'hr' ? [make('text')] : []);
    setBlocks((bs) => [...bs.slice(0, i), ...rest, nb, ...tail, ...bs.slice(i + 1)]);
    cur.current = nb.id;
    setFocusId(nb.type === 'hr' ? tail[0]?.id ?? null : nb.id);
  };
  const toText = (id: string) => {
    const nb = make('text');
    setBlocks((bs) => bs.map((x) => (x.id === id ? nb : x)));
    setFocusId(nb.id);
  };
  const textAfter = (id: string) => {
    const i = blocks.findIndex((x) => x.id === id);
    const nx = blocks[i + 1];
    if (nx?.type === 'text' && !nx.v) { setFocusId(nx.id); return; }
    const nb = make('text');
    setBlocks((bs) => { const j = bs.findIndex((x) => x.id === id); return [...bs.slice(0, j + 1), nb, ...bs.slice(j + 1)]; });
    setFocusId(nb.id);
  };
  const move = (i: number, d: number) => setBlocks((bs) => {
    const j = i + d;
    if (j < 0 || j >= bs.length) return bs;
    const n = [...bs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const del = (id: string) => {
    const b = blocks.find((x) => x.id === id);
    if (b?.type === 'file' && b.path) removeNoteFile(b.path);
    setBlocks((bs) => (bs.length > 1 ? bs.filter((x) => x.id !== id) : [make('text')]));
  };
  // Boş alana dokununca sonda yazı satırı açılır.
  const tapEnd = () => {
    const last = blocks[blocks.length - 1];
    if (last?.type === 'text' && !last.v) { setFocusId(last.id); document.getElementById('b-' + last.id)?.querySelector('textarea')?.focus(); return; }
    insert(blocks.length - 1, [make('text')]);
  };
  useEffect(() => {
    const f = focusItem.current;
    if (f) {
      focusItem.current = null;
      (document.getElementById('b-' + f.id)?.querySelectorAll('.pv-todo-i input, .pv-ul-i input')[f.k] as HTMLInputElement | undefined)?.focus();
    }
  }, [blocks]);
  useEffect(() => {
    if (!focusId) return;
    const el = document.getElementById('b-' + focusId)?.querySelector('textarea, input') as HTMLElement | null;
    el?.focus();
    setFocusId(null);
  }, [focusId, blocks]);

  const addMenu = (at: number) => (
    <div className="pv-add" onClick={(e) => e.stopPropagation()}>
      {ADD.map((a) => (
        <button key={a.k} type="button" onClick={() => add(a.k, at)}><Icon name={a.ic} size={17} /><b>{a.l}</b><span>{a.d}</span></button>
      ))}
      {templates && <button type="button" onClick={() => { setPicker(true); }}><Icon name="all" size={17} /><b>Şablonlar</b><span>Bütçe, gezi, menü, takip… hazır modüller</span></button>}
      <button type="button" className="pv-add-x" onClick={() => setAdding(null)}>Vazgeç</button>
    </div>
  );
  const slashMenu = (id: string) => {
    if (slash?.id !== id) return null;
    const hits = slashHits(slash.q);
    if (!hits.length) return null;
    return (
      <div className="pv-slash" role="listbox" aria-label="Blok ekle" onPointerDown={(e) => e.preventDefault()}>
        {hits.map((a, n) => (
          <button key={a.k} type="button" role="option" aria-selected={n === slash.k} className={n === slash.k ? 'is-on' : ''} onClick={() => pickSlash(a.k)}>
            <Icon name={a.ic} size={16} /><b>{a.l}</b><span>{a.d}</span>
          </button>
        ))}
      </div>
    );
  };
  // Yeni madde açılınca imleç oraya: render sırasında ref ile (efektten daha güvenilir).
  const grab = (id: string, k: number) => (el: HTMLInputElement | null) => {
    const f = focusItem.current;
    if (el && f && f.id === id && f.k === k) { focusItem.current = null; el.focus(); }
  };
  const listKeys = (b: Extract<Block, { type: 'ul' }>, k: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    const it = b.items[k];
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!it.trim() && k === b.items.length - 1) { // boş son maddede Enter: listeden çık
        if (b.items.length === 1) { toText(b.id); return; }
        put(b.id, { items: b.items.slice(0, -1) });
        textAfter(b.id);
        return;
      }
      focusItem.current = { id: b.id, k: k + 1 };
      put(b.id, { items: [...b.items.slice(0, k + 1), '', ...b.items.slice(k + 1)] });
    } else if (e.key === 'Backspace' && !it) {
      e.preventDefault();
      if (b.items.length === 1) { toText(b.id); return; }
      focusItem.current = { id: b.id, k: Math.max(0, k - 1) };
      put(b.id, { items: b.items.filter((_, j) => j !== k) });
    }
  };

  const body = (b: Block, i: number) => {
    switch (b.type) {
      case 'text':
        return (
          <>
            <Grow className="pv-text" value={b.v} label="Metin"
              placeholder={i === 0 && blocks.length === 1 ? 'Yazmaya başla… Tablo, liste, fotoğraf için / yaz ya da + bas' : i === blocks.length - 1 ? 'Yaz… ( / ile blok ekle)' : 'Yaz…'}
              onChange={(v, caret) => {
                const sc = SHORT[v];
                if (sc && v.length > b.v.length) { put(b.id, { v: '' }); place(i, blockOf(sc)); return; }
                put(b.id, { v });
                const ls = v.lastIndexOf('\n', caret - 1) + 1;
                const m = /^\/([^\s/]{0,20})$/.exec(v.slice(ls, caret));
                setSlash(m ? { id: b.id, q: m[1], start: ls, k: 0 } : null);
              }}
              onKeyDown={(e) => {
                if (slash?.id !== b.id) return;
                const hits = slashHits(slash.q);
                if (!hits.length) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSlash({ ...slash, k: (slash.k + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length }); }
                else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSlash(hits[Math.min(slash.k, hits.length - 1)].k); }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSlash(null); }
              }} />
            {slashMenu(b.id)}
          </>
        );
      case 'ul':
        return (
          <div className={'pv-ul' + (b.num ? ' is-num' : '')}>
            {b.items.map((it, k) => (
              <div key={k} className="pv-ul-i">
                <span className="pv-ul-m" aria-hidden="true">{b.num ? k + 1 + '.' : '•'}</span>
                <input ref={grab(b.id, k)} value={it} placeholder="Madde" aria-label={`Madde ${k + 1}`} onChange={(e) => put(b.id, { items: b.items.map((x, j) => (j === k ? e.target.value : x)) })} onKeyDown={listKeys(b, k)} />
              </div>
            ))}
          </div>
        );
      case 'callout':
        return <div className="pv-callout"><Icon name="info" size={17} /><Grow className="pv-text" value={b.v} onChange={(v) => put(b.id, { v })} placeholder="Önemli not…" label="Not kutusu" /></div>;
      case 'hr':
        return <div className="pv-hr" tabIndex={0} role="separator" aria-label="Ayırıcı" />;
      case 'file':
        return <FileBlock id={b.id} path={b.path} name={b.name} mime={b.mime} size={b.size} onChange={(patch) => { put(b.id, patch); }} />;
      case 'h':
        return <Grow className="pv-h" value={b.v} onChange={(v) => put(b.id, { v })} placeholder="Başlık" label="Başlık" />;
      case 'todo':
        return (
          <div className="pv-todo">
            {b.items.map((it, k) => (
              <div key={k} className={'pv-todo-i' + (it.done ? ' is-done' : '')}>
                <button type="button" className="checkbox" aria-pressed={!!it.done} aria-label="İşaretle"
                  onClick={() => put(b.id, { items: b.items.map((x, j) => (j === k ? { ...x, done: !x.done } : x)) })}>{it.done && <Icon name="check" size={13} />}</button>
                <input ref={grab(b.id, k)} value={it.t} placeholder="Madde" aria-label="Madde"
                  onChange={(e) => put(b.id, { items: b.items.map((x, j) => (j === k ? { ...x, t: e.target.value } : x)) })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (!it.t.trim() && k === b.items.length - 1 && b.items.length > 1) { put(b.id, { items: b.items.slice(0, -1) }); textAfter(b.id); return; }
                      focusItem.current = { id: b.id, k: k + 1 };
                      put(b.id, { items: [...b.items.slice(0, k + 1), { t: '' }, ...b.items.slice(k + 1)] });
                    } else if (e.key === 'Backspace' && !it.t && b.items.length > 1) {
                      e.preventDefault();
                      focusItem.current = { id: b.id, k: Math.max(0, k - 1) };
                      put(b.id, { items: b.items.filter((_, j) => j !== k) });
                    }
                  }} />
              </div>
            ))}
            <button type="button" className="text-btn pv-more" onClick={() => { focusItem.current = { id: b.id, k: b.items.length }; put(b.id, { items: [...b.items, { t: '' }] }); }}><Icon name="plus" size={13} /> Madde</button>
          </div>
        );
      case 'table':
        return <Sheet rows={b.rows} onChange={(rows) => put(b.id, { rows })} />;
      case 'places':
        return <Places mode={b.mode || 'place'} cols={b.cols} onCols={(cols) => put(b.id, { cols } as Partial<Block>)} items={b.items} onChange={(fn) => setBlocks((bs) => bs.map((x) => (x.id === b.id && x.type === 'places' ? { ...x, items: fn(x.items) } : x)))} />;
      case 'card':
        return <CardBlock id={b.id} rows={b.rows} enc={b.enc} onChange={(patch) => put(b.id, patch)} />;
      case 'link':
        return (
          <div className="pv-link">
            <input className="field" inputMode="url" value={b.url} placeholder="https://…" aria-label="Link adresi" onChange={(e) => put(b.id, { url: e.target.value.trim() })} />
            {/^https?:\/\//.test(b.url) && <LinkChip url={b.url} />}
          </div>
        );
    }
  };

  return (
    <main className="wmain pv" ref={root}>
      <div className="pv-bar">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={back}><Icon name="left" size={16} /> Geri</button>
        <span className="pv-where ellipsis">{where}{folder ? ' / ' + (folders.find((f) => f.id === folder)?.name || '') : ''}</span>
        {links?.map((l, k) => <button key={k} type="button" className="pchip-btn pv-link" onClick={() => { back(); l.onClick(); }}><Icon name="check" size={11} /> {l.label}</button>)}
        <small className="muted pv-state">{upl || (state === 'dirty' ? 'Kaydediliyor…' : 'Kaydedildi')}</small>
        <button type="button" className={'icon-btn' + (pinned ? ' is-on' : '')} aria-pressed={pinned} aria-label="Sabitle" title="Sabitle" onClick={() => setPinned(!pinned)}><Icon name="pin" size={17} /></button>
        <span className="wdots-w">
          <button type="button" className="icon-btn" aria-label="Sayfa seçenekleri" onClick={(e) => { e.stopPropagation(); setMenu(menu === 'page' ? null : 'page'); }}><Icon name="more" size={18} /></button>
          {menu === 'page' && (
            <span className="wmenu" role="menu" onClick={(e) => e.stopPropagation()}>
              {folders.filter((f) => f.id !== folder).map((f) => (
                <button key={f.id} type="button" onClick={() => { setFolder(f.id); setMenu(null); }}>{f.name} klasörüne taşı</button>
              ))}
              {folder && <button type="button" onClick={() => { setFolder(null); setMenu(null); }}>Klasörden çıkar</button>}
              <button type="button" className="is-danger" onClick={() => { setMenu(null); if (window.confirm('Bu sayfa silinsin mi?')) onDelete(page); }}>Sayfayı sil</button>
            </span>
          )}
        </span>
      </div>

      <div className="pv-paper">
        <Grow className="pv-title" value={title} onChange={setTitle} placeholder="Başlıksız" label="Sayfa başlığı" autoFocus={!page.title} />

        {blocks.map((b, i) => (
          <div key={b.id} id={'b-' + b.id} className={'pv-b pv-b-' + b.type} onFocusCapture={() => { cur.current = b.id; }}>
            <div className="pv-gut">
              <button type="button" className="pv-gbtn" aria-label="Altına ekle" title="Altına ekle" onClick={() => setAdding(adding === i ? null : i)}><Icon name="plus" size={14} /></button>
              <span className="wdots-w">
                <button type="button" className="pv-gbtn" aria-label="Blok seçenekleri" onPointerDown={() => { sel.current = lineOf(b, document.activeElement); }} onClick={(e) => { e.stopPropagation(); setMenu(menu === b.id ? null : b.id); }}><Icon name="grip" size={14} /></button>
                {menu === b.id && (
                  <span className="wmenu wmenu-l" role="menu" onClick={(e) => e.stopPropagation()}>
                    {onTask && (sel.current || lineOf(b, null)) && (
                      <button type="button" onClick={() => { const t = sel.current || lineOf(b, null); onTask(t); setMenu(null); toast('Görev oldu: ' + t); }}>Görev yap: “{(sel.current || lineOf(b, null)).slice(0, 28)}”</button>
                    )}
                    {i > 0 && <button type="button" onClick={() => { move(i, -1); setMenu(null); }}>Yukarı taşı</button>}
                    {i < blocks.length - 1 && <button type="button" onClick={() => { move(i, 1); setMenu(null); }}>Aşağı taşı</button>}
                    <button type="button" onClick={() => { setAdding(i); setMenu(null); }}>Altına ekle</button>
                    <button type="button" className="is-danger" onClick={() => { del(b.id); setMenu(null); }}>Sil</button>
                  </span>
                )}
              </span>
            </div>
            <div className="pv-c">{body(b, i)}</div>
            {adding === i && addMenu(i)}
          </div>
        ))}

        {adding === null && (
          <button type="button" className="pv-plus" onClick={() => setAdding(blocks.length - 1)}><Icon name="plus" size={15} /> Ekle: tablo, liste, fotoğraf…</button>
        )}
        <div className="pv-tail" onClick={tapEnd} aria-hidden="true" />
        {made && <div className="pv-toast" role="status">{made}</div>}
      </div>
      <input ref={fileIn} type="file" hidden onChange={gotFile} aria-label="Fotoğraf ya da dosya seç" />

      {pick && !toProj && (
        <div className="pv-pick" role="toolbar" aria-label="Seçili metni göreve çevir"
          style={{ '--px': Math.round(pick.x) + 'px', '--py': Math.round(pick.y) + 'px', '--kb': kb + 'px' } as React.CSSProperties}
          onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
          <span className="pv-pick-t">“{pick.t.slice(0, 24)}{pick.t.length > 24 ? '…' : ''}”</span>
          <button type="button" onClick={() => capture('inbox')}><Icon name="capture" size={15} /> {world ? world.name + ' listesine' : 'Inbox’a at'}</button>
          <button type="button" onClick={() => capture('plan')}><Icon name="week" size={15} /> Planla’ya at</button>
          <button type="button" onClick={openProj}><Icon name="project" size={15} /> Projeye at</button>
        </div>
      )}
      {toProj && (
        <div className="jscrim" onClick={() => setToProj(null)}>
          <div className="jmodal pv-proj" role="dialog" aria-modal="true" aria-label="Projeye at" onClick={(e) => e.stopPropagation()}>
            <b>{toProj.pr ? 'Hangi adıma?' : 'Hangi projeye?'}</b>
            <span className="pv-proj-t">“{toProj.t.slice(0, 80)}”</span>
            {!toProj.pr && (toProj.ps.length ? toProj.ps.map((p) => {
              const has = toProj.steps.some((x) => x.project_id === p.id);
              return <button key={p.id} type="button" onClick={() => (has ? setToProj({ ...toProj, pr: p }) : toProject(p, null))}>{p.name}<small>{worlds.find((w) => w.id === p.world_id)?.name}</small></button>;
            }) : <span className="pv-proj-t">Henüz proje yok.</span>)}
            {toProj.pr && (<>
              {toProj.steps.filter((x) => x.project_id === toProj.pr!.id).map((x) => <button key={x.id} type="button" onClick={() => toProject(toProj.pr!, x)}>{x.title}</button>)}
              <button type="button" className="pv-proj-any" onClick={() => toProject(toProj.pr!, null)}>Adım seçmeden ekle</button>
            </>)}
            <button type="button" className="btn btn-ghost" onClick={() => (toProj.pr ? setToProj({ ...toProj, pr: null }) : setToProj(null))}>{toProj.pr ? 'Geri' : 'Vazgeç'}</button>
          </div>
        </div>
      )}

      {/* Telefon: klavyenin üstünde hızlı ekleme çubuğu */}
      <div className="pv-kbar" style={{ bottom: kb }} onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
        {BAR.map((k) => { const a = ADD.find((x) => x.k === k)!; return (
          <button key={k} type="button" aria-label={a.l + ' ekle'} onClick={() => add(k, here())}><Icon name={a.ic} size={19} /><span>{a.l.split(' ')[0]}</span></button>
        ); })}
        <button type="button" aria-label="Diğer bloklar" onClick={() => { const i = here(); setAdding(adding === i ? null : i); setTimeout(() => document.querySelector('.pv-add')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); }}><Icon name="plus" size={19} /><span>Diğer</span></button>
      </div>

      {picker && (
        <NewPagePicker
          where="Sayfaya ekle"
          hideGo
          onPick={(m) => { setPicker(false); insert(adding ?? blocks.length - 1, moduleBlocks(m)); }}
          onProject={() => setPicker(false)}
          onClose={() => setPicker(false)}
        />
      )}
    </main>
  );
}
