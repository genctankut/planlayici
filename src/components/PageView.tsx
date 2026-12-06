import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { LinkChip } from './LinkChip';
import { NewPagePicker } from './NewPage';
import { Sheet } from './Sheet';
import { Places, LISTS, type ListMode, type Place } from './Places';
import { NEW_TABLE, rowsToItems, tableRows, type Folder, type Item, type Page } from './Pages';
import type { Module } from '../modules';

// Notion / OneNote gibi serbest sayfa: tam ekranda açılır, içine istediğin sırayla
// metin, başlık, yapılacaklar, tablo, link ve hazır modüller eklenir. Yazdıkça kendiliğinden kaydeder.

export type Block =
  | { id: string; type: 'text'; v: string }
  | { id: string; type: 'h'; v: string }
  | { id: string; type: 'todo'; items: { t: string; done?: boolean }[] }
  | { id: string; type: 'table'; rows: string[][] }
  | { id: string; type: 'link'; url: string; v: string }
  | { id: string; type: 'places'; items: Place[]; mode?: ListMode; cols?: string[] };
type BType = Block['type'];

const uid = () => Math.random().toString(36).slice(2, 10);
const make = (type: BType, mode?: ListMode): Block => {
  switch (type) {
    case 'text': return { id: uid(), type, v: '' };
    case 'h': return { id: uid(), type, v: '' };
    case 'todo': return { id: uid(), type, items: [{ t: '' }] };
    case 'table': return { id: uid(), type, rows: tableRows(NEW_TABLE) };
    case 'link': return { id: uid(), type, url: '', v: '' };
    case 'places': return { id: uid(), type, items: [], mode: mode || 'place' };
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
export const blocksOf = (p: Page): Block[] => (p.blocks?.length
  ? p.blocks.map((b) => (b.type === 'places' ? { ...b, items: b.items.map((x) => ({ ...x, busy: false })) } : b))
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
    else if (b.type === 'link') { if (b.url) { lines.push(b.url); url ??= b.url; } if (b.v.trim()) lines.push(b.v); }
  }
  return { body: lines.join('\n'), items: items || [], url };
}

function Grow({ value, onChange, className, placeholder, label, autoFocus }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; label: string; autoFocus?: boolean }) {
  const r = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const el = r.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, [value]);
  return <textarea ref={r} rows={1} className={className} value={value} placeholder={placeholder} aria-label={label} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />;
}

const ADD: [BType, string, string, ListMode?][] = [
  ['text', 'Metin', 'Serbest yazı'],
  ['h', 'Başlık', 'Bölüm başlığı'],
  ['todo', 'Yapılacaklar', 'İşaretlenen maddeler'],
  ['table', 'Tablo', 'Excel gibi satır ve sütun'],
  ['link', 'Link', 'Adres ve not'],
  ...(Object.keys(LISTS) as ListMode[]).map((k) => ['places', LISTS[k].title, LISTS[k].desc, k] as [BType, string, string, ListMode])
];

export function PageView({ page, folders, where, onSave, onDelete, onClose }: {
  page: Page; folders: Folder[]; where: string;
  onSave: (p: Page) => void; onDelete: (p: Page) => void; onClose: () => void;
}) {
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
  const first = useRef(true);
  const latest = useRef<Page>(page);

  const build = (): Page => {
    const f = flatten(blocks);
    return { ...page, title, folder_id: folder, pinned, blocks, body: f.body || null, items: f.items, url: f.url };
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
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !menu && adding === null && back();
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
  const move = (i: number, d: number) => setBlocks((bs) => {
    const j = i + d;
    if (j < 0 || j >= bs.length) return bs;
    const n = [...bs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const del = (id: string) => setBlocks((bs) => (bs.length > 1 ? bs.filter((b) => b.id !== id) : [make('text')]));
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
      (document.getElementById('b-' + f.id)?.querySelectorAll('.pv-todo-i input')[f.k] as HTMLInputElement | undefined)?.focus();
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
      {ADD.map(([t, l, d, md]) => (
        <button key={t + (md || '')} type="button" onClick={() => insert(at, [make(t, md)])}><b>{l}</b><span>{d}</span></button>
      ))}
      <button type="button" onClick={() => { setPicker(true); }}><b>Şablonlar</b><span>Bütçe, gezi, menü, takip… hazır modüller</span></button>
      <button type="button" className="pv-add-x" onClick={() => setAdding(null)}>Vazgeç</button>
    </div>
  );

  const body = (b: Block, i: number) => {
    switch (b.type) {
      case 'text':
        return <Grow className="pv-text" value={b.v} onChange={(v) => put(b.id, { v })} placeholder={i === 0 && blocks.length === 1 ? 'Yazmaya başla… (+ ile tablo, liste, modül ekle)' : 'Yaz…'} label="Metin" />;
      case 'h':
        return <Grow className="pv-h" value={b.v} onChange={(v) => put(b.id, { v })} placeholder="Başlık" label="Başlık" />;
      case 'todo':
        return (
          <div className="pv-todo">
            {b.items.map((it, k) => (
              <div key={k} className={'pv-todo-i' + (it.done ? ' is-done' : '')}>
                <button type="button" className="checkbox" aria-pressed={!!it.done} aria-label="İşaretle"
                  onClick={() => put(b.id, { items: b.items.map((x, j) => (j === k ? { ...x, done: !x.done } : x)) })}>{it.done && <Icon name="check" size={13} />}</button>
                <input value={it.t} placeholder="Madde" aria-label="Madde"
                  onChange={(e) => put(b.id, { items: b.items.map((x, j) => (j === k ? { ...x, t: e.target.value } : x)) })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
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
    <main className="wmain pv">
      <div className="pv-bar">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={back}><Icon name="left" size={16} /> Geri</button>
        <span className="pv-where ellipsis">{where}{folder ? ' / ' + (folders.find((f) => f.id === folder)?.name || '') : ''}</span>
        <small className="muted pv-state">{state === 'dirty' ? 'Kaydediliyor…' : 'Kaydedildi'}</small>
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
          <div key={b.id} id={'b-' + b.id} className={'pv-b pv-b-' + b.type}>
            <div className="pv-gut">
              <button type="button" className="pv-gbtn" aria-label="Altına ekle" title="Altına ekle" onClick={() => setAdding(adding === i ? null : i)}><Icon name="plus" size={14} /></button>
              <span className="wdots-w">
                <button type="button" className="pv-gbtn" aria-label="Blok seçenekleri" onClick={(e) => { e.stopPropagation(); setMenu(menu === b.id ? null : b.id); }}><Icon name="grip" size={14} /></button>
                {menu === b.id && (
                  <span className="wmenu wmenu-l" role="menu" onClick={(e) => e.stopPropagation()}>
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
          <button type="button" className="pv-plus" onClick={() => setAdding(blocks.length - 1)}><Icon name="plus" size={15} /> Ekle: metin, tablo, liste, modül</button>
        )}
        <div className="pv-tail" onClick={tapEnd} aria-hidden="true" />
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
