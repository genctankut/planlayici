import { useEffect, useState } from 'react';

// Kart boyutu: − / + ile takvimdeki (Planla, Bugün) kartlar küçülür/büyür. Seçim bu cihazda saklanır.
const STEPS = [0.8, 0.9, 1, 1.15, 1.3, 1.5];
const KEY = 'kart-boyu';
const read = () => { const v = Number(localStorage.getItem(KEY)); return STEPS.includes(v) ? v : 1; };
const apply = (v: number) => {
  const r = document.documentElement;
  r.style.setProperty('--cz', String(v));
  // Küçültünce kart başlıkları tek satıra kısalır (tamamı üzerine gelince / açınca görünür)
  if (v < 1) r.dataset.czs = '1'; else delete r.dataset.czs;
};

// Açılışta kayıtlı boyutu uygula (main.tsx'ten çağrılır)
export function initZoom() { try { apply(read()); } catch { /* yok */ } }

export function ZoomCtl() {
  const [z, setZ] = useState(() => { try { return read(); } catch { return 1; } });
  useEffect(() => { apply(z); try { localStorage.setItem(KEY, String(z)); } catch { /* yok */ } }, [z]);
  const i = STEPS.indexOf(z);
  return (
    <div className="zoomctl" role="group" aria-label="Kart boyutu">
      <button type="button" aria-label="Kartları küçült" title="Kartları küçült" disabled={i <= 0} onClick={() => setZ(STEPS[i - 1])}>−</button>
      <button type="button" className="zoomctl-v" title="Normal boyuta dön" onClick={() => setZ(1)}>{Math.round(z * 100)}%</button>
      <button type="button" aria-label="Kartları büyüt" title="Kartları büyüt" disabled={i >= STEPS.length - 1} onClick={() => setZ(STEPS[i + 1])}>+</button>
    </div>
  );
}

// Telefon başlığı için küçük − / + (yüzde yazısı yok)
export function ZoomMini() {
  const [z, setZ] = useState(() => { try { return read(); } catch { return 1; } });
  useEffect(() => { apply(z); try { localStorage.setItem(KEY, String(z)); } catch { /* yok */ } }, [z]);
  const i = STEPS.indexOf(z);
  return (
    <div className="minictl" role="group" aria-label={`Kart boyutu %${Math.round(z * 100)}`}>
      <button type="button" aria-label="Kartları küçült" disabled={i <= 0} onClick={() => setZ(STEPS[i - 1])}>−</button>
      <button type="button" aria-label="Kartları büyüt" disabled={i >= STEPS.length - 1} onClick={() => setZ(STEPS[i + 1])}>+</button>
    </div>
  );
}
