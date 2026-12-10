import { supabase } from './supabase';
import type { Page, Item } from './components/Pages';
import type { Block } from './components/PageView';

// Notlar bölümü (10 Ara, Tankut): Apple Notlar gibi. Notlar plan_pages'te durur (Dünya > Notlar ile aynı),
// world_id boşsa "Hızlı notlar". Yalnız 4 tür: Not, Liste, Link listesi, Bilgi kartı.

export type NoteType = 'note' | 'list' | 'links' | 'card';
export const TYPE_LABEL: Record<NoteType, string> = { note: 'Not', list: 'Liste', links: 'Link listesi', card: 'Bilgi kartı' };
export const TYPE_ICON: Record<NoteType, string> = { note: 'doc', list: 'check', links: 'link', card: 'card' };
export const TYPE_DESC: Record<NoteType, string> = {
  note: 'Boş sayfa, serbest yazı',
  list: 'Tikli maddeler',
  links: 'Link ya da Maps yapıştır, adı kendiliğinden gelir',
  card: 'Ad: değer satırları (pasaport, kimlik…), kilitlenebilir'
};

export function noteType(p: Page): NoteType {
  if (p.module === 'card') return 'card';
  const bs = p.blocks || [];
  if (bs.some((b) => b.type === 'places') || ['places', 'links', 'clothes', 'tech', 'ideas', 'link'].includes(p.module || '') || p.kind === 'link') return 'links';
  if (bs.some((b) => b.type === 'todo') || p.module === 'checklist' || p.kind === 'checklist') return 'list';
  return 'note';
}

const uid = () => Math.random().toString(36).slice(2, 10);
export function newNoteRow(type: NoteType, world_id: string | null, folder_id: string | null, placeMode: 'link' | 'place' = 'link', title = '') {
  let blocks: Block[] | null = null;
  let module = 'note';
  if (type === 'note') blocks = [{ id: uid(), type: 'text', v: '' }];
  if (type === 'list') { module = 'checklist'; blocks = [{ id: uid(), type: 'todo', items: [{ t: '' }] }, { id: uid(), type: 'text', v: '' }]; }
  if (type === 'links') { module = placeMode === 'place' ? 'places' : 'links'; blocks = [{ id: uid(), type: 'places', items: [], mode: placeMode }, { id: uid(), type: 'text', v: '' }]; }
  if (type === 'card') module = 'card';
  const items: Item[] = type === 'card' ? [{ t: 'Ad soyad', v: '' }, { t: 'Numara', v: '' }, { t: 'Geçerlilik', v: '' }] : [];
  return { world_id, folder_id, title, kind: 'note', module, blocks, items, body: null };
}

export async function addQuickNote(text: string, world_id: string | null) {
  const t = text.trim();
  if (!t) return null;
  const first = t.split('\n')[0];
  const title = first.length > 60 ? first.slice(0, 57).trimEnd() + '…' : first;
  const { data, error } = await supabase.from('plan_pages').insert({
    world_id, title, kind: 'note', module: 'note', body: t,
    blocks: [{ id: uid(), type: 'text', v: t }]
  }).select().single();
  if (error) throw error;
  return data as Page;
}

// Kilitli kart: satırlar şifreyle (AES-GCM, PBKDF2) şifrelenip body'de 'enc1:' ile saklanır.
// Şifre hiçbir yerde tutulmaz; unutulursa kart açılamaz.
export const isLocked = (p: Page) => !!p.body?.startsWith('enc1:');
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyOf(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lockItems(items: Item[], pass: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await keyOf(pass, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(items))));
  return 'enc1:' + b64(salt) + '.' + b64(iv) + '.' + b64(ct);
}
export async function unlockItems(body: string, pass: string): Promise<Item[] | null> {
  try {
    const [s, i, c] = body.slice(5).split('.');
    const k = await keyOf(pass, unb64(s));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(i) }, k, unb64(c));
    return JSON.parse(dec.decode(pt));
  } catch {
    return null;
  }
}

// Liste önizlemesi: ilk dolu satır
export function preview(p: Page): string {
  if (isLocked(p)) return 'Kilitli';
  if (p.module === 'card') return (p.items || []).filter((i) => i.v).map((i) => i.t).join(', ') || 'Bilgi kartı';
  const s = (p.body || '').split('\n').map((x) => x.replace(/^\[[x ]\]\s*/, '').trim()).filter((x) => x && x !== p.title).slice(0, 3).join(', ');
  return s || 'Ek metin yok';
}

export function ago(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  if (days <= 0) return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (days === 1) return 'Dün';
  if (days < 7) return d.toLocaleDateString('tr-TR', { weekday: 'long' });
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
}
