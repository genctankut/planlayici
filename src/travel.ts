// Yıllık seyahat planı (12 Ara 2026, Tankut): şirket tatil takvimi + tatiller + bütçe.
// Veri plan_projects.travel (jsonb) içinde durur.
import { addDays, parse } from './dates';

export type Cur = 'TRY' | 'EUR';
export interface TripItem { id: string; name: string; note: string; per: boolean; amt: number; cur?: Cur; pay?: string; inst?: number; why?: string }
export interface Trip {
  id: string; title: string; start: string; end: string; abroad: boolean; people: number;
  on: boolean; mode: 'genel' | 'detay'; est: number; estCur?: Cur; items: TripItem[]; color: string;
  ai?: TripAi | null;
  // Bütçeye aktarım (22 Ara): genel bütçede ödeme ayı/taksit; gönderildiyse bütçe planı ve zaman.
  estPay?: string; estInst?: number; budgetPlanId?: string | null; sentAt?: string | null;
}
export interface TripAi { total: number; note: string; items: { name: string; note: string; per: boolean; amt: number }[]; at: string }
export interface Travel { year: number; ent: number; limit: number; trips: Trip[]; eur?: { rate: number; date: string; manual?: boolean } | null }
export type HolKind = 'official' | 'bridge' | 'half' | 'closed';
export interface Hol { kind: HolKind; label: string }

export const KIND_LABEL: Record<HolKind, string> = { official: 'Resmi tatil', bridge: 'Bağlanan tatil', half: 'Arife (yarım gün)', closed: 'Şirket kapanması' };
export const TRIP_COLORS = ['#C8913E', '#3F7F86', '#8E5BA8', '#B5523B', '#5C7F3E', '#3E5F9E', '#A36B2B', '#7A6A5A'];

// Şirket takvimi (Tankut'un "Takvim 2027" dosyasından). [ay, ilk gün, son gün, tür, ad]
const RANGES: Record<number, [number, number, number, HolKind, string][]> = {
  2027: [
    [1, 1, 1, 'official', 'Yılbaşı'],
    [3, 8, 8, 'half', 'Ramazan Bayramı Arifesi'],
    [3, 9, 11, 'official', 'Ramazan Bayramı'],
    [3, 12, 12, 'bridge', 'Bağlanan tatil'],
    [4, 23, 23, 'official', 'Ulusal Egemenlik ve Çocuk Bayramı'],
    [5, 1, 1, 'official', 'Emek ve Dayanışma Günü'],
    [5, 15, 15, 'half', 'Kurban Bayramı Arifesi'],
    [5, 16, 19, 'official', 'Kurban Bayramı'],
    [5, 20, 21, 'bridge', 'Bağlanan tatil'],
    [7, 15, 15, 'official', 'Demokrasi ve Millî Birlik Günü'],
    [7, 16, 16, 'bridge', 'Bağlanan tatil'],
    [8, 1, 8, 'closed', 'Şirket kapanması'],
    [8, 30, 30, 'official', 'Zafer Bayramı'],
    [10, 28, 28, 'half', 'Cumhuriyet Bayramı Arifesi'],
    [10, 29, 29, 'official', 'Cumhuriyet Bayramı']
  ]
};
/** Şirket kapanmasında yıllık izinden düşen gün (2027: 2-6 Ağustos). */
export const CLOSED_LEAVE: Record<number, number> = { 2027: 5 };
/** Yurt dışı çıkış harcı, kişi başı (2027 beklenen tutar). */
export const HARC: Record<number, number> = { 2027: 1590 };

const p2 = (n: number) => String(n).padStart(2, '0');
export const dkey = (y: number, m: number, d: number) => `${y}-${p2(m)}-${p2(d)}`;
export const dow = (k: string) => (parse(k).getDay() + 6) % 7;

export function holidays(year: number): Record<string, Hol> {
  const h: Record<string, Hol> = {};
  for (const [m, a, b, kind, label] of RANGES[year] || []) for (let d = a; d <= b; d++) h[dkey(year, m, d)] = { kind, label };
  const k19 = dkey(year, 5, 19);
  if (h[k19]) h[k19] = { ...h[k19], label: h[k19].label + ' · 19 Mayıs' };
  return h;
}
export function yearDays(year: number): string[] {
  const out: string[] = [];
  for (let m = 1; m <= 12; m++) { const n = new Date(year, m, 0).getDate(); for (let d = 1; d <= n; d++) out.push(dkey(year, m, d)); }
  return out;
}
/** Takvimdeki iş günü: arife yarım gün çalışılır. */
export const workOf = (hol: Record<string, Hol>) => (k: string) => {
  if (dow(k) >= 5) return 0;
  const h = hol[k];
  if (!h) return 1;
  return h.kind === 'half' ? 0.5 : 0;
};
/** İzin hesabı (12 Ara, Tankut): şirket arifenin öbür yarısını ve köprüleri verir ama yıllık izinden düşer.
 *  Bu günler tatil içinde ayrıca sayılmaz; yıl başında sabit düşülür. */
export const leaveOf = (hol: Record<string, Hol>) => (k: string) => {
  if (dow(k) >= 5) return 0;
  return hol[k] ? 0 : 1;
};
/** Şirketin yıllık izinden düştüğü günler: köprü 1, arife yarım (0,5), kapanma (CLOSED_LEAVE). Hafta içi olanlar. */
export function fixedLeave(year: number) {
  const hol = holidays(year);
  let bridge = 0, half = 0;
  for (const [k, h] of Object.entries(hol)) {
    if (dow(k) >= 5) continue;
    if (h.kind === 'bridge') bridge += 1;
    if (h.kind === 'half') half += 0.5;
  }
  const closed = CLOSED_LEAVE[year] || 0;
  return { bridge, half, closed, total: bridge + half + closed };
}
export function tripDays(t: { start: string; end: string }): string[] {
  const o: string[] = []; let k = t.start;
  while (k <= t.end && o.length < 400) { o.push(k); k = addDays(k, 1); }
  return o;
}
export const nights = (t: Trip) => Math.max(0, tripDays(t).length - 1);
/** Eski kişi başı kalemleri toplam tutara çevirir. */
export const flatItems = (t: Trip): TripItem[] => t.items.map((i) => (i.per ? { ...i, per: false, amt: i.amt * Math.max(1, t.people), note: i.note || `${t.people} kişi` } : i));
/** Tutarı TL'ye çevirir (Euro ise güncel kur). */
export const toTL = (amt: number, cur: Cur | undefined, rate: number) => (cur === 'EUR' ? amt * rate : amt);
export const itemTotal = (t: Trip, i: TripItem, rate: number) => toTL(i.per ? i.amt * t.people : i.amt, i.cur, rate);
export const tripCost = (t: Trip, rate: number) => (t.mode === 'detay' && t.items.length ? t.items.reduce((s, i) => s + itemTotal(t, i, rate), 0) : toTL(Number(t.est) || 0, t.estCur, rate));
export const eur = (n: number) => Math.round(n).toLocaleString('tr-TR') + ' €';
/** Güncel Euro/TL kuru (Avrupa Merkez Bankası, frankfurter). Olmazsa null. */
export async function fetchEurRate(): Promise<{ rate: number; date: string } | null> {
  for (const u of ['https://api.frankfurter.dev/v1/latest?base=EUR&symbols=TRY', 'https://api.frankfurter.app/latest?from=EUR&to=TRY']) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const j = await r.json();
      const rate = Number(j?.rates?.TRY);
      if (rate > 0) return { rate, date: String(j.date || '') };
    } catch { /* sıradaki */ }
  }
  return null;
}
export const tl = (n: number) => Math.round(n).toLocaleString('tr-TR') + ' TL';
export const numTr = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Uzun tatil fırsatları: hafta sonu dahil en az 3 gün kesintisiz izin. */
export function longBreaks(year: number) {
  const hol = holidays(year), work = workOf(hol);
  const out: { s: string; e: string; hol: string[]; len: number }[] = [];
  let cur: { s: string; e: string; hol: string[] } | null = null;
  for (const k of yearDays(year)) {
    if (work(k) === 0) {
      if (!cur) cur = { s: k, e: k, hol: [] }; else cur.e = k;
      if (hol[k] && dow(k) < 5 && hol[k].kind !== 'half') cur.hol.push(hol[k].label);
    } else if (cur) { out.push({ ...cur, len: 0 }); cur = null; }
  }
  if (cur) out.push({ ...cur, len: 0 });
  return out.filter((b) => b.hol.length).map((b) => ({ ...b, len: tripDays({ start: b.s, end: b.e }).length })).filter((b) => b.len >= 3);
}

/** Claude önerisi: temel kalemler. [ad, açıklama, tutar, birim] birim: 'kisi' kişi başı, 'gece', 'gun', 'tek'. */
export function suggestions(t: Trip, year: number): [string, string, number, 'kisi' | 'gece' | 'gun' | 'tek'][] {
  return t.abroad
    ? [['Uçak', 'kişi başı gidiş-dönüş', 9000, 'kisi'], ['Konaklama', 'gecelik', 4500, 'gece'], ['Yurt dışı harç pulu', `${year} tutarı ${(HARC[year] || 1590).toLocaleString('tr-TR')} TL, kişi başı`, HARC[year] || 1590, 'kisi'], ['Nakit harcama', 'yemek, şehir içi, alışveriş (günlük)', 3000, 'gun']]
    : [['Ulaşım', 'uçak, otobüs ya da yakıt', 6000, 'tek'], ['Konaklama', 'gecelik', 3500, 'gece'], ['Nakit harcama', 'yemek, gezi (günlük)', 2000, 'gun']];
}
export function fillSuggestion(t: Trip, s: ReturnType<typeof suggestions>[number]): TripItem {
  const [name, note, amt, u] = s, n = nights(t), d = tripDays(t).length;
  // Tutar hep toplam yazılır (12 Ara, Tankut: "kişi sayısıyla kendin çarpma"); kişi başı olanlarda çarpım nota yazılır.
  const p = Math.max(1, t.people);
  return { id: uid(), name, note: u === 'gece' ? n + ' gece' : u === 'gun' ? d + ' gün' : u === 'kisi' ? `${p} kişi × ${amt.toLocaleString('tr-TR')} TL` : note, per: false, amt: u === 'gece' ? amt * n : u === 'gun' ? amt * d : u === 'kisi' ? amt * p : amt };
}
export const emptyTravel = (year: number): Travel => ({ year, ent: 20, limit: 0, trips: [] });

/** Bütçeye gidecek ödeme satırları: kalem kalemse kalemler, değilse tek "Genel bütçe" satırı (id 'est'). */
export interface PayRow { id: string; name: string; amt: number; cur: Cur; pay: string; inst: number; why?: string }
export function payRows(t: Trip): PayRow[] {
  const d = (v?: string) => payDate(v, t);
  if (t.mode === 'detay' && t.items.length)
    return t.items.filter((i) => i.amt > 0).map((i) => ({ id: i.id, name: i.name || 'Kalem', amt: i.per ? i.amt * Math.max(1, t.people) : i.amt, cur: i.cur || 'TRY', pay: d(i.pay), inst: i.inst || 1, why: i.why }));
  return Number(t.est) > 0 ? [{ id: 'est', name: 'Genel bütçe', amt: Number(t.est), cur: t.estCur || 'TRY', pay: d(t.estPay), inst: t.estInst || 1 }] : [];
}
/** Harcama TARİHİ (YYYY-MM-DD). Boşsa tatilin ilk günü; eski ay kayıtları (YYYY-MM) tatil ayıysa ilk gün, değilse ayın 15'i. */
export function payDate(v: string | undefined, t: Trip): string {
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (v && /^\d{4}-\d{2}$/.test(v)) return t.start && t.start.startsWith(v) ? t.start : v + '-15';
  return t.start || '';
}
/** Bütçe ayı: bütçede K ayı = 26 (K-2) – 25 (K-1). Harcama tarihi 1-25 ise bir sonraki ay, 26-31 ise iki sonraki ay. */
export function budgetMonth(date: string): string {
  const [y, mo, d] = date.split('-').map(Number);
  if (!y || !mo) return date;
  const x = new Date(y, mo - 1 + ((d || 1) >= 26 ? 2 : 1), 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}
/** Bütçe uygulamasındaki seyahat planı biçimi (settings.plans[].lineItems). Planlayıcı kalemleri 'pl-' ile başlar. */
export function budgetPlanOf(t: Trip) {
  return {
    name: t.title, startDate: t.start, endDate: t.end, destination: t.abroad ? 'Yurt dışı' : 'Yurt içi',
    lineItems: payRows(t).map((r) => ({ id: 'pl-' + t.id + '-' + r.id, name: r.name, planned: Math.round(r.amt), currency: r.cur, paymentMonth: budgetMonth(r.pay), payDate: r.pay, installments: r.inst, note: 'Planlayıcıdan' }))
  };
}
