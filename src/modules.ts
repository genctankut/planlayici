// Yeni sayfa seçenekleri: 4 temel sayfa + dünya taslağındaki 22 modül.
// Her modül şimdilik temel sayfa türlerinden birinin hazır şablonudur (başlık + başlangıç satırları).
// "go" olanlar sayfa açmaz, uygulamadaki mevcut bölüme götürür (Plan sekmesi, proje).
import type { Item, Kind } from './components/Pages';

export interface Module {
  id: string;
  title: string;
  desc: string;
  kind: Kind;
  items?: Item[];
  body?: string;
  go?: 'plan' | 'project';
}

const row = (t: string, v = ''): Item => ({ t, v });
const todo = (t: string): Item => ({ t, done: false });

export const BASICS: Module[] = [
  { id: 'note', title: 'Not', desc: 'Serbest yazı', kind: 'note' },
  { id: 'checklist', title: 'Checklist', desc: 'İşaretlenen maddeler', kind: 'checklist' },
  { id: 'table', title: 'Tablo', desc: 'Excel gibi satır ve sütunlar', kind: 'table' },
  { id: 'link', title: 'Link', desc: 'Adres + Claude özeti', kind: 'link' }
];

export const MODULE_GROUPS: [string, Module[]][] = [
  ['Listeler', [
    { id: 'places', title: 'Yerler listesi', desc: 'Maps linki: ad, tür, konum, gidildi', kind: 'checklist' },
    { id: 'clothes', title: 'Kıyafet listesi', desc: 'Ürün linki: ad, tür, fiyat, alındı', kind: 'checklist' },
    { id: 'tech', title: 'Teknoloji listesi', desc: 'Almak istediklerin: ad, tür, fiyat', kind: 'checklist' },
    { id: 'links', title: 'Link listesi', desc: 'Linki at, başlığı gelsin; yanında not', kind: 'checklist' },
    { id: 'ideas', title: 'Fikirler', desc: 'Yaz ya da yapıştır: fikir, durum, not, tarih', kind: 'checklist' }
  ]],
  ['Planlama', [
    { id: 'budget', title: 'Aylık bütçe + alışveriş', desc: 'Bu ayın bütçesi, ne alınacak', kind: 'table', items: [row('Aylık bütçe'), row('Harcanan'), row('Kalan'), row('Alınacak 1', 'fiyat')] },
    { id: 'content', title: 'İçerik takvimi', desc: 'Fikir → hazır → paylaşıldı', kind: 'table', items: [row('Gönderi fikri', 'fikir · tarih')] },
    { id: 'trip', title: 'Gezi planı', desc: 'Gün gün program, uçuş, otel', kind: 'table', items: [row('Uçuş'), row('Otel'), row('1. gün'), row('2. gün'), row('Bütçe')] },
    { id: 'routine', title: 'Rutin', desc: 'Zamanı gelince haftana düşer', kind: 'note', go: 'plan' },
    { id: 'goal', title: 'Hedef', desc: 'Hedef ve haftalık adımları', kind: 'checklist', items: [todo('1. adım'), todo('2. adım'), todo('3. adım')] },
    { id: 'year', title: 'Yıl şeridi', desc: '12 ay üstünde önemli tarihler', kind: 'note', go: 'plan' },
    { id: 'board', title: 'Proje panosu', desc: 'Yapılacak / sürüyor / bitti', kind: 'note', go: 'project' },
    { id: 'countdown', title: 'Geri sayım', desc: 'Önemli güne kaç gün kaldı', kind: 'table', items: [row('Gün', 'GG.AA.YYYY')] },
    { id: 'menu', title: 'Menü planı', desc: 'Haftalık yemekler, eksikler', kind: 'table', items: ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'].map((d) => row(d)) }
  ]],
  ['Takip', [
    { id: 'counter', title: 'Takip sayacı', desc: 'Km, kilo, kitap gibi sayılar', kind: 'table', items: [row('Hedef'), row('Şu an')] },
    { id: 'habit', title: 'Alışkanlık takibi', desc: 'Her gün işaretle', kind: 'checklist', items: ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map(todo) },
    { id: 'renewal', title: 'Süre ve yenileme', desc: 'Garanti, pasaport, ruhsat bitişi', kind: 'table', items: [row('Pasaport', 'bitiş tarihi'), row('Ruhsat', 'bitiş tarihi')] },
    { id: 'payments', title: 'Ödemeler ve abonelikler', desc: 'Tutar ve ödeme günü', kind: 'table', items: [row('Aidat', 'tutar · gün'), row('İnternet', 'tutar · gün')] },
    { id: 'price', title: 'Fiyat takibi', desc: 'Alınacak ürün linki', kind: 'link' }
  ]],
  ['Bilgi ve karar', [
    { id: 'compare', title: 'Karşılaştırma tablosu', desc: 'Seçenekler, artı/eksi, fiyat', kind: 'table', items: [row('Seçenek 1', 'fiyat · artı · eksi'), row('Seçenek 2', 'fiyat · artı · eksi')] },
    { id: 'decision', title: 'Karar günlüğü', desc: 'Neye, neden karar verdik', kind: 'note', body: 'Tarih:\nKarar:\nNeden:\n' },
    { id: 'people', title: 'Kişiler', desc: 'Usta, servis, doktor', kind: 'table', items: [row('Ad', 'telefon · not')] },
    { id: 'inventory', title: 'Envanter', desc: 'Eşyalar, gardırop, depo', kind: 'table', items: [row('Eşya', 'nerede · adet')] },
    { id: 'gallery', title: 'Galeri / ilham panosu', desc: 'Görsel ve kombin linkleri', kind: 'link' },
    { id: 'reading', title: 'Okuma / izleme listesi', desc: 'Kitap, film, dizi, podcast', kind: 'checklist', items: [todo('Kitap / film adı')] },
    { id: 'guests', title: 'Etkinlik / davetli listesi', desc: 'Kim geliyor, ne getiriyor', kind: 'table', items: [row('Kişi', 'geliyor mu · ne getiriyor')] }
  ]]
];

export const ALL_MODULES = [...BASICS, ...MODULE_GROUPS.flatMap(([, m]) => m)];
export const moduleTitle = (id: string | null | undefined) => ALL_MODULES.find((m) => m.id === id)?.title;
