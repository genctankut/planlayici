import { useState } from 'react';
import { Icon } from './Icon';
import { claude, ClaudeError } from '../claude';
import { moduleTitle } from '../modules';
import type { Block } from './PageView';

// Dünya ve Proje ekranlarının ortak sayfa (Kaynak/Notlar) parçaları.

export type Kind = 'note' | 'checklist' | 'table' | 'link';
export interface Folder { id: string; world_id: string; name: string; is_archive: boolean; sort_order: number; section?: string | null; parent_id?: string | null }
export interface Item { t: string; done?: boolean; v?: string; c?: string[] }

// Tablo: items[0] başlık satırı, her satırın hücreleri c'de. Eski (ad/değer) tablolar açılınca bu biçime çevrilir.
// t ve v, Claude'un ve önizlemenin okuması için ilk hücre ve kalan hücrelerden doldurulur.
export function tableRows(items: Item[]): string[][] {
  if (items[0]?.c) return items.map((i) => i.c || [i.t, i.v || '']);
  return [['Ad', 'Değer'], ...items.map((i) => [i.t, i.v || ''])];
}
export function rowsToItems(rows: string[][]): Item[] {
  return rows.map((c) => ({ t: c[0] || '', v: c.slice(1).filter(Boolean).join(' · '), c }));
}
export const NEW_TABLE: Item[] = rowsToItems([['Sütun 1', 'Sütun 2', 'Sütun 3'], ['', '', ''], ['', '', ''], ['', '', '']]);

export function TableEdit({ rows, onChange }: { rows: string[][]; onChange: (rows: string[][]) => void }) {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const grid = rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? ''));
  const put = (g: string[][]) => onChange(g);
  const setCell = (i: number, j: number, v: string) => put(grid.map((r, a) => (a === i ? r.map((x, b) => (b === j ? v : x)) : r)));
  return (
    <div className="xtbl-wrap">
      <table className="xtbl">
        <tbody>
          {grid.map((r, i) => (
            <tr key={i} className={i === 0 ? 'is-head' : ''}>
              {r.map((v, j) => (
                <td key={j}>
                  <input value={v} onChange={(e) => setCell(i, j, e.target.value)} aria-label={i === 0 ? `Sütun ${j + 1} başlığı` : `Satır ${i}, sütun ${j + 1}`} />
                </td>
              ))}
              <td className="xtbl-x">
                {i > 0 && <button type="button" className="icon-btn" aria-label={`Satır ${i} sil`} onClick={() => put(grid.filter((_, a) => a !== i))}><Icon name="close" size={14} /></button>}
              </td>
            </tr>
          ))}
          {cols > 1 && (
            <tr className="xtbl-colx">
              {grid[0].map((_, j) => (
                <td key={j}><button type="button" className="text-btn" aria-label={`Sütun ${j + 1} sil`} onClick={() => put(grid.map((r) => r.filter((_, b) => b !== j)))}>Sütunu sil</button></td>
              ))}
              <td />
            </tr>
          )}
        </tbody>
      </table>
      <div className="row-gap">
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => put([...grid, Array(cols).fill('')])}><Icon name="plus" size={13} /> Satır</button>
        <button type="button" className="btn btn-ghost bbtn-sm" onClick={() => put(grid.map((r, a) => [...r, a === 0 ? `Sütun ${cols + 1}` : '']))}><Icon name="plus" size={13} /> Sütun</button>
      </div>
    </div>
  );
}
export interface Page {
  id: string; world_id: string | null; folder_id: string | null; title: string; kind: Kind;
  body: string | null; url: string | null; items: Item[]; pinned: boolean; created_at: string; updated_at: string;
  project_id?: string | null;
  claude_new?: boolean;
  module?: string | null;
  blocks?: Block[] | null;
  section?: string | null; // sol menüde 'gorev' (Görevler) ya da 'plan' (Plan, varsayılan)
}

export const pageLabel = (p: Page) => moduleTitle(p.module) || KIND_LABEL[p.kind];

export const KIND_LABEL: Record<Kind, string> = { note: 'Not', checklist: 'Checklist', table: 'Tablo', link: 'Link' };
export function PageBody({ p }: { p: Page }) {
  if (p.kind === 'checklist') {
    const open = p.items.filter((i) => !i.done).length;
    return (
      <div className="wpg-cl">
        {p.items.slice(0, 5).map((i, k) => <div key={k} className={i.done ? 'is-done' : ''}><span className="wpg-box">{i.done && <Icon name="check" size={10} />}</span>{i.t}</div>)}
        {p.items.length > 5 && <small className="muted">+{p.items.length - 5} madde · {open} açık</small>}
      </div>
    );
  }
  if (p.kind === 'table') {
    return (
      <table className="wtbl"><tbody>
        {tableRows(p.items).slice(0, 6).map((r, k) => <tr key={k} className={k === 0 ? 'is-head' : ''}>{r.slice(0, 4).map((c, j) => <td key={j}>{c}</td>)}</tr>)}
      </tbody></table>
    );
  }
  if (p.kind === 'link') {
    return (
      <div className="wpg-link">
        {p.url && <a href={p.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="ellipsis">{p.url.replace(/^https?:\/\//, '')}</a>}
        {p.body && <span className="muted small">{p.body}</span>}
      </div>
    );
  }
  return <div className="wpg-note">{p.body}</div>;
}

export function PageSheet({ page, folders, onSave, onDelete, onClose }: {
  page: Page; folders: Folder[]; onSave: (p: Page) => void; onDelete: (p: Page) => void; onClose: () => void;
}) {
  const [p, setP] = useState<Page>(page);
  const set = (patch: Partial<Page>) => setP((x) => ({ ...x, ...patch }));
  const setItem = (k: number, patch: Partial<Item>) => set({ items: p.items.map((i, j) => (j === k ? { ...i, ...patch } : i)) });
  const [newItem, setNewItem] = useState('');
  const [sum, setSum] = useState<'idle' | 'busy' | string>('idle');
  const summarize = async () => {
    onSave(p);
    setSum('busy');
    try {
      const r = await claude<{ title: string; body: string }>('summarize', { page_id: p.id });
      set({ title: r.title, body: r.body });
      setSum('idle');
    } catch (e) { setSum(e instanceof ClaudeError ? e.message : 'Özet çıkarılamadı.'); }
  };
  const addItem = () => {
    if (!newItem.trim()) return;
    set({ items: [...p.items, { t: newItem.trim(), done: false }] });
    setNewItem('');
  };
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && (onSave(p), onClose())}>
      <div className="sheet wsheet" role="dialog" aria-label="Sayfa">
        <div className="sheet-head">
          <span className="pchip">{pageLabel(p)}</span>
          <div className="row-gap">
            <button type="button" className={'icon-btn' + (p.pinned ? ' is-on' : '')} aria-pressed={p.pinned} aria-label="Sabitle" title="Sabitle" onClick={() => set({ pinned: !p.pinned })}><Icon name="pin" size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Sil" title="Sil" onClick={() => onDelete(p)}><Icon name="trash" size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Kapat" onClick={() => { onSave(p); onClose(); }}><Icon name="close" /></button>
          </div>
        </div>
        <input className="field wsheet-title" value={p.title} onChange={(e) => set({ title: e.target.value })} aria-label="Başlık" placeholder="Başlık" />
        {folders.length > 0 && <label className="row-field"><span className="label">Klasör</span>
          <select className="field" value={p.folder_id || ''} onChange={(e) => set({ folder_id: e.target.value || null })}>
            <option value="">Klasörsüz</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>}
        {p.kind === 'link' && (
          <label className="row-field"><span className="label">Adres</span>
            <input className="field" inputMode="url" value={p.url || ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" />
          </label>
        )}
        {p.kind === 'link' && p.url && (
          <div className="row-gap">
            <button type="button" className="btn btn-ghost bbtn-sm" disabled={sum === 'busy'} onClick={summarize}><Icon name="spark" size={14} /> {sum === 'busy' ? 'Claude okuyor…' : 'Claude özetlesin'}</button>
            {sum !== 'idle' && sum !== 'busy' && <span className="muted small">{sum}</span>}
          </div>
        )}
        {(p.kind === 'note' || p.kind === 'link') && (
          <textarea className="field" rows={p.kind === 'note' ? 8 : 3} value={p.body || ''} onChange={(e) => set({ body: e.target.value })} placeholder={p.kind === 'note' ? 'Yaz…' : 'Kısa not'} aria-label="Metin" />
        )}
        {p.kind === 'checklist' && (
          <div className="wcl-edit">
            {p.items.map((i, k) => (
              <div key={k} className="wcl-row">
                <button type="button" className="checkbox" aria-pressed={!!i.done} aria-label="İşaretle" onClick={() => setItem(k, { done: !i.done })} style={i.done ? { background: 'var(--coffee)', borderColor: 'var(--coffee)' } : undefined}>{i.done && <Icon name="check" size={13} />}</button>
                <input className="field" value={i.t} onChange={(e) => setItem(k, { t: e.target.value })} aria-label="Madde" />
                <button type="button" className="icon-btn" aria-label="Maddeyi sil" onClick={() => set({ items: p.items.filter((_, j) => j !== k) })}><Icon name="close" size={16} /></button>
              </div>
            ))}
          </div>
        )}
        {p.kind === 'table' && <TableEdit rows={tableRows(p.items)} onChange={(rows) => set({ items: rowsToItems(rows) })} />}
        {p.kind === 'checklist' && (
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); addItem(); }}>
            <input className="field" value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="+ Madde ekle" />
            <button className="btn btn-ghost" disabled={!newItem.trim()}>Ekle</button>
          </form>
        )}
        <button type="button" className="btn btn-primary" onClick={() => { onSave(p); onClose(); }}>Kaydet</button>
      </div>
    </div>
  );
}


export function QuickAdd({ placeholder, onAdd, withDate, withTime }: { placeholder: string; onAdd: (t: string, d: string | null, time: string | null) => void; withDate?: boolean; withTime?: boolean }) {
  const [v, setV] = useState('');
  const [d, setD] = useState('');
  const [tm, setTm] = useState('');
  return (
    <form className="wquick" onSubmit={(e) => { e.preventDefault(); if (!v.trim()) return; onAdd(v.trim(), d || null, tm || null); setV(''); setD(''); setTm(''); }}>
      <input className="baddrow-in" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {withDate && <input type="date" className="field wquick-date" value={d} onChange={(e) => setD(e.target.value)} aria-label="Tarih" />}
      {withTime && <input type="time" className="field wquick-date wquick-time" value={tm} onChange={(e) => setTm(e.target.value)} aria-label="Saat" />}
      <button className="btn btn-ghost bbtn-sm" disabled={!v.trim()}>Ekle</button>
    </form>
  );
}


export function PageCard({ p, onOpen, onToggle }: { p: Page; onOpen: (p: Page) => void; onToggle: (p: Page, k: number) => void }) {
  return (
    <div className="wpg" role="button" tabIndex={0} onClick={() => onOpen(p)} onKeyDown={(e) => e.key === 'Enter' && onOpen(p)}>
      <h3 className="wpg-h">
        {p.pinned && <Icon name="pin" size={13} />}
        <span className="ellipsis">{p.title}</span>
        <span className="wpg-ty">{pageLabel(p)}</span>
      </h3>
      {p.kind === 'checklist' ? (
        <div className="wpg-cl" onClick={(e) => e.stopPropagation()}>
          {p.items.slice(0, 6).map((i, k) => (
            <button key={k} type="button" className={'wpg-cli' + (i.done ? ' is-done' : '')} onClick={() => onToggle(p, k)}>
              <span className="wpg-box">{i.done && <Icon name="check" size={10} />}</span>{i.t}
            </button>
          ))}
          {p.items.length === 0 && <small className="muted">Boş liste</small>}
          {p.items.length > 6 && <small className="muted">+{p.items.length - 6} madde</small>}
        </div>
      ) : <PageBody p={p} />}
    </div>
  );
}
