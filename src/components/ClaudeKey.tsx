import { useState } from 'react';
import { claude, ClaudeError } from '../claude';
import { useStore } from '../store';
import { Icon } from './Icon';

// Claude anahtarı kutusu: anahtar yalnızca sunucuya (plan-claude, set_key) gönderilir; uygulamada saklanmaz, geri okunmaz.
// Anahtar kaydedilince kutu kendiliğinden kaybolur.
export function ClaudeKeyBox() {
  const { needsKey, claudeOn } = useStore();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!needsKey) return null;
  const save = async () => {
    const k = key.trim();
    if (!k) return;
    setBusy(true); setMsg(null);
    try {
      await claude('set_key', { key: k });
      setKey('');
      claudeOn();
    } catch (e) {
      setMsg(e instanceof ClaudeError ? e.message : 'Kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="ckey" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <span className="ckey-h"><Icon name="spark" size={15} /> Claude'u açmak için anahtarını yapıştır</span>
      <div className="wask">
        <input className="field" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" aria-label="Claude anahtarı" />
        <button className="btn btn-primary" disabled={busy || !key.trim()}>{busy ? 'Deneniyor…' : 'Kaydet'}</button>
      </div>
      {msg && <span className="error small">{msg}</span>}
      <span className="muted small">Anahtar sadece sunucuya gider, bu cihazda saklanmaz.</span>
    </form>
  );
}
