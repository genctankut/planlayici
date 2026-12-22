// Düzensiz giderler planı (22 Ara 2026, Tankut): seyahat planı gibi; Claude önerir, Tankut onaylar, onaylananlar bütçeye gider.
import { budgetMonth } from './travel';

export type IrrGroup = 'basic' | 'personal' | 'travel';
export const IRR_GROUPS: [IrrGroup, string][] = [['basic', 'Temel gider'], ['personal', 'Kişisel'], ['travel', 'Seyahat']];
export interface IrrItem {
  id: string; name: string; amt: number;
  /** Harcama tarihi YYYY-MM-DD ('' = henüz belli değil). Bütçe ayını sistem bulur. */
  date: string; inst: number; group: IrrGroup;
  note?: string; why?: string;
  /** Aktif mi (Tankut seçti; yalnız aktifler bütçeye gider). */
  ok: boolean;
  /** Son bütçeye gönderimdeki imza; şimdiki imzadan farklıysa yeniden gönderilmeli. */
  sent?: string | null;
  /** Bütçede elle girilmişten geldiyse bütçe plan id'si ve kalem id'si (aynı kayda bağlanır). */
  budgetId?: string; budgetItemId?: string;
}
export interface Irregular { year: number; items: IrrItem[]; sentAt?: string | null; /** Yıllık düzensiz gider bütçem (TL). */ limit?: number }

export const irrSig = (i: IrrItem) => JSON.stringify([i.name, i.amt, i.date, i.inst, i.group, i.note || '']);
export const canSend = (i: IrrItem) => i.ok && !!i.date && i.amt > 0 && !!i.name.trim();
export type IrrState = 'budget' | 'changed' | 'pending' | 'leaving' | 'draft';
export function irrState(i: IrrItem): IrrState {
  if (canSend(i)) return !i.sent ? 'pending' : i.sent === irrSig(i) ? 'budget' : 'changed';
  return i.sent ? 'leaving' : 'draft';
}
export const IRR_STATE_LABEL: Record<IrrState, string> = {
  budget: 'Bütçede', changed: 'Değişti, gönderilecek', pending: 'Gönderilecek', leaving: 'Bütçeden çıkacak', draft: 'Seçenek'
};

/** Bütçe uygulamasındaki düzensiz gider planı biçimi (type 'big', tek kalem). */
export function irrBudgetPlan(i: IrrItem) {
  const pm = budgetMonth(i.date);
  return {
    ...(i.budgetId ? { budgetId: i.budgetId } : {}),
    plannerIrrId: i.id, name: i.name.trim(), budgetGroup: i.group, budget: Math.round(i.amt), date: i.date,
    lineItems: [{ id: i.budgetItemId || 'pl-irr-' + i.id, name: i.name.trim(), planned: Math.round(i.amt), currency: 'TRY', paymentMonth: pm, date: i.date, installments: Math.max(1, i.inst || 1), note: i.note || 'Planlayıcıdan' }]
  };
}
