import { useState } from 'react';
import type { Task } from '../types';
import { useStore, label } from '../store';
import { today } from '../dates';
import { Icon } from './Icon';
import { WaitChip } from './TaskRow';

// Bugün ekranı modları: "5 dk" (göreve dokununca 5 dk işi işaretlenir) ve "Takip et"
// (göreve dokununca bugünden kalkar, Takip edilenler listesine girer; silinmez).
export type TapMode = 'quick' | 'follow' | null;

export function ModeButtons({ mode, setMode }: { mode: TapMode; setMode: (m: TapMode) => void }) {
  const b = (m: Exclude<TapMode, null>, text: string, title: string) => (
    <button
      type="button"
      className={'bmode' + (mode === m ? ' is-on' : '')}
      aria-pressed={mode === m}
      title={title}
      onClick={() => setMode(mode === m ? null : m)}
    >
      {m === 'quick' ? <span className="bmode-5 mono">5</span> : <Icon name="send" size={14} />} {text}
    </button>
  );
  return (
    <div className="bmodes">
      {b('quick', '5 dk', 'Aç, sonra 5 dakikalık işlere dokun')}
      {b('follow', 'Takip et', 'Aç, sonra payına düşeni yaptığın işe dokun: takip edilenlere gider')}
    </div>
  );
}

// Telefon: aynı iki mod, küçük hap düğmeler (İş başlığının yanında)
export function ModeMini({ mode, setMode }: { mode: TapMode; setMode: (m: TapMode) => void }) {
  const b = (m: Exclude<TapMode, null>, text: string, label: string) => (
    <button type="button" className={'bmini' + (mode === m ? ' is-on' : '')} aria-pressed={mode === m} aria-label={label} onClick={() => setMode(mode === m ? null : m)}>
      {m === 'quick' ? <span className="bmode-5 mono">5</span> : <Icon name="send" size={12} />} {text}
    </button>
  );
  return (
    <div className="bminis">
      {b('quick', 'dk', '5 dk modu: 5 dakikalık işlere dokun')}
      {b('follow', 'Takip', 'Takip et modu: payına düşeni yaptığın işe dokun')}
    </div>
  );
}

export function ModeHint({ mode, onDone }: { mode: TapMode; onDone: () => void }) {
  if (!mode) return null;
  return (
    <div className="bmode-hint" role="status">
      <span>{mode === 'quick' ? 'Görevlere dokun: kutusu yeşil olur (tekrar dokununca kalkar).' : 'Göreve dokun: tiklenir, kutusu turuncu olur, Takip edilenler listesine de girer. Cevap gelince turuncu tike dokun: tamamen kapanır.'}</span>
      <button type="button" className="text-btn" onClick={onDone}>Bitti</button>
    </div>
  );
}

/** Modda göreve dokunulunca işi yapar; mod kapalıysa false döner (görev normal açılır). */
export function useModeTap(mode: TapMode, toast?: (s: string) => void) {
  const { update } = useStore();
  return (t: Task): boolean => {
    if (!mode) return false;
    if (mode === 'quick') void update(t.id, { quick: !t.quick });
    else if (t.bucket === 'waiting') {
      void update(t.id, { bucket: 'plan', scheduled_date: t.scheduled_date || today(), waiting_since: null });
      toast?.('Takipten çıkarıldı');
    } else if (!t.done_at) {
      void update(t.id, { bucket: 'waiting', waiting_since: today() });
      toast?.('Takip ediliyor: turuncu kutu');
    }
    return true;
  };
}

/** Görev kartına eklenecek sınıflar: 5 dk → yeşil çerçeve, takip → turuncu çerçeve (rozet yok, satır artmaz). */
export const modeClass = (t: Task) => (t.bucket === 'waiting' && !t.done_at ? ' is-follow' : t.quick && !t.done_at ? ' is-quick' : '');

// Takip edilenler: karşıdan cevap beklenen işler. Dokununca "Tamamen kapat" / "Geri aç".
export function FollowList({ className }: { className?: string }) {
  const { tasks, update, toggleDone } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  const list = tasks
    .filter((t) => t.bucket === 'waiting' && !t.done_at)
    .sort((a, b) => (a.waiting_since || '').localeCompare(b.waiting_since || ''));
  if (list.length === 0) return null;
  return (
    <section className={'bfollow ' + (className || '')} aria-label="Takip edilenler">
      <h2 className="bpanel-h">Takip edilenler <span className="bpanel-n">{list.length}</span></h2>
      <p className="muted small bfollow-tip">Cevap gelince işe dokun: Tamamen kapat ya da Geri aç.</p>
      {list.map((t) => (
        <div key={t.id} className={'bfollow-i' + (sel === t.id ? ' is-sel' : '')}>
          <button type="button" className="bfollow-x" onClick={() => setSel(sel === t.id ? null : t.id)} aria-expanded={sel === t.id}>
            <span className="ellipsis">{label(t)}</span>
            {t.area && t.area !== 'İş' && <span className="bchip bchip-life">{t.area}</span>}
            <WaitChip since={t.waiting_since} />
          </button>
          {sel === t.id && (
            <div className="bfollow-act">
              <button type="button" className="btn btn-primary" onClick={() => { setSel(null); void toggleDone(t); }}>
                <Icon name="check" size={15} /> Tamamen kapat
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => { setSel(null); void update(t.id, { bucket: 'plan', scheduled_date: today(), waiting_since: null }); }}>
                Geri aç
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
