import { useState } from 'react';
import { Icon } from './Icon';

// Tıklanınca açılan, yanında "Kopyala" olan link satırı.
export function LinkChip({ url }: { url: string }) {
  const [ok, setOk] = useState(false);
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(url); } catch {
      const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* yok */ } ta.remove();
    }
    setOk(true); setTimeout(() => setOk(false), 1500);
  };
  return (
    <span className="lchip">
      <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="ellipsis"><Icon name="link" size={13} /> {url.replace(/^https?:\/\/(www\.)?/, '')}</a>
      <button type="button" className="text-btn lchip-c" onClick={copy}>{ok ? 'Kopyalandı' : 'Kopyala'}</button>
    </span>
  );
}

export const firstUrl = (s: string | null | undefined) => s?.match(/https?:\/\/\S+/)?.[0] ?? null;
