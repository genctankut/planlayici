import { supabase } from './supabase';
import { claude } from './claude';
import { blocksOf, flatten, type Block } from './components/PageView';
import type { Page } from './components/Pages';
import { firstUrl } from './components/LinkChip';
import type { Task } from './types';

// Bir görevi sayfaya taşır: sayfada liste (Yerler, Kıyafet, Teknoloji, Link, Fikirler) varsa oraya satır olur,
// yoksa yapılacaklar listesine madde, o da yoksa sayfanın sonuna metin. Yeni blokları döndürür; görevi silmek çağırana kalır.
const uid = () => Math.random().toString(36).slice(2, 10);
const trDate = () => new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });

export async function taskToPage(task: Task, page: Pick<Page, 'id' | 'blocks'> & Partial<Page>): Promise<Block[] | null> {
  // Eski sayfalar (blok yok) önce bloklara çevrilir, içerik kaybolmaz.
  const blocks: Block[] = page.blocks?.length ? page.blocks : blocksOf({ kind: 'note', items: [], body: null, url: null, ...page } as Page);
  const url = task.link || firstUrl(task.title) || '';
  const rest = task.title.replace(url, '').trim();
  const li = blocks.findIndex((b) => b.type === 'places');
  const ti = blocks.findIndex((b) => b.type === 'todo');
  let next: Block[];
  let fill: { id: string; mode: string } | null = null;
  if (li >= 0) {
    const b = blocks[li] as Extract<Block, { type: 'places' }>;
    const id = uid();
    const idea = b.mode === 'idea';
    // Linkte başlık sayfadan gelir; görevin yazısı nota geçer.
    const name = idea ? task.title : task.claude_title || (url ? '' : rest);
    const note = idea ? task.notes || '' : [name === rest ? '' : rest, task.notes].filter(Boolean).join(' · ');
    const row = idea ? { id, url, name, kind: 'Yeni', loc: trDate(), note } : { id, url, name, kind: '', loc: '', note };
    next = blocks.map((x, i) => (i === li ? { ...b, items: idea ? [row, ...b.items] : [...b.items, row] } : x));
    if (!idea && url) fill = { id, mode: b.mode || 'place' };
  } else if (ti >= 0) {
    const b = blocks[ti] as Extract<Block, { type: 'todo' }>;
    const items = b.items.filter((i) => i.t.trim());
    next = blocks.map((x, i) => (i === ti ? { ...b, items: [...items, { t: task.title }, { t: '' }] } : x));
  } else if (page.kind === 'checklist') {
    next = [...blocks.filter((b) => !(b.type === 'text' && !b.v.trim())), { id: uid(), type: 'todo', items: [{ t: task.title }, { t: '' }] }];
  } else {
    next = [...blocks, { id: uid(), type: 'text', v: task.title + (task.notes ? '\n' + task.notes : '') }];
  }
  const { error } = await supabase.from('plan_pages').update({ blocks: next, body: flatten(next).body || null, updated_at: new Date().toISOString() }).eq('id', page.id);
  if (error) return null;
  if (fill) {
    // Başlık, tür, fiyat/konum arkadan dolar.
    const f = fill;
    claude<{ name: string; kind: string; extra?: string; location?: string }>('place', { url, mode: f.mode }, 'plan-place').then(async (r) => {
      const { data } = await supabase.from('plan_pages').select('blocks').eq('id', page.id).single();
      if (!data?.blocks?.length) return; // okunamadıysa sayfaya dokunma
      const nb = ((data?.blocks || []) as Block[]).map((x) => (x.type === 'places' ? { ...x, items: x.items.map((it) => (it.id === f.id ? { ...it, name: it.name || r.name, kind: it.kind || r.kind, loc: it.loc || r.extra || r.location || '' } : it)) } : x));
      await supabase.from('plan_pages').update({ blocks: nb, body: flatten(nb).body || null }).eq('id', page.id);
    }).catch(() => { /* başlık boş kalır, elle yazılır */ });
  }
  return next;
}
