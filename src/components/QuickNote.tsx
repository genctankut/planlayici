import { useState } from 'react';
import { Icon } from './Icon';
import { useStore } from '../store';
import { addQuickNote } from '../notes';

// Bugün ekranındaki hızlı not (10 Ara, Tankut): yaz, istersen dünya seç, Kaydet → Notlar.
// Dünya seçilmezse "Hızlı notlar"a düşer.
export function QuickNote({ compact = false }: { compact?: boolean }) {
  const { worlds } = useStore();
  const [v, setV] = useState('');
  const [w, setW] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const live = worlds.filter((x) => !x.archived);
  const on = v.trim().length > 0;

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!on || busy) return;
    setBusy(true);
    try {
      await addQuickNote(v, w);
      setMsg('Notlar’a kaydedildi · ' + (w ? live.find((x) => x.id === w)?.name : 'Hızlı notlar'));
      setV(''); setW(null);
    } catch (er) {
      setMsg('Kaydedilemedi: ' + (er as Error).message);
    }
    setBusy(false);
    window.setTimeout(() => setMsg(''), 2500);
  };

  return (
    <form className={'qnote' + (on ? ' is-on' : '') + (compact ? ' qnote-c' : '')} onSubmit={save}>
      <div className="qnote-row">
        <Icon name="note" size={16} />
        <textarea rows={on ? 2 : 1} value={v} placeholder="Hızlı not…" aria-label="Hızlı not"
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }} />
        {on && <button className="btn btn-primary bbtn-sm" disabled={busy}>Kaydet</button>}
      </div>
      {on && (
        <div className="qnote-chips" role="group" aria-label="Hangi dünyaya">
          <button type="button" className={'pill pill-sm' + (!w ? ' is-on' : '')} onClick={() => setW(null)}>Hızlı notlar</button>
          {live.map((x) => (
            <button key={x.id} type="button" className={'pill pill-sm' + (w === x.id ? ' is-on' : '')} onClick={() => setW(x.id)}>{x.name}</button>
          ))}
        </div>
      )}
      {msg && <p className="qnote-msg small muted" role="status">{msg}</p>}
    </form>
  );
}
