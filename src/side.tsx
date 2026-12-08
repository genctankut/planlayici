import { createContext, useContext, type MutableRefObject } from 'react';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import type { Task } from './types';

// Sol menü (masaüstü): Inbox · Bugün · Planla · Dünya. "Dünya" altındaki yer bir yuvadır;
// Dünya ve Inbox ekranları klasör ağacını buraya koyar (createPortal), diğer ekranlarda dünya listesi görünür.
export interface DragHandlers {
  start?: (e: DragStartEvent) => void;
  end?: (e: DragEndEvent) => void;
  cancel?: () => void;
}
export interface Side {
  wide: boolean;
  slot: HTMLElement | null;
  /** Planla açıkken sol menüde Planlanacaklar / Bir gün / Claude önerileri yuvası */
  planSlot: HTMLElement | null;
  drag: MutableRefObject<DragHandlers>;
}
export const SideCtx = createContext<Side>({ wide: false, slot: null, planSlot: null, drag: { current: {} } });
export const useSide = () => useContext(SideCtx);

// Inbox: yeni atılan (sınıflandırılmamış) ya da Claude'un yerleştirip Tankut'un henüz onaylamadığı her şey.
export const inInbox = (t: Task) => !t.done_at && (t.bucket === 'inbox' || !!t.needs_review || !!t.w_inbox);
// Claude yerini önerdi, onay bekliyor
export const isSuggested = (t: Task) => !!t.area && (!!t.needs_review || !!t.w_inbox);
