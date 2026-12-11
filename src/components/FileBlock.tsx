import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { Icon } from './Icon';

// Notun içindeki Fotoğraf / dosya bloğu (11 Ara). Dosya Supabase'te özel 'plan-files' deposunda,
// kullanıcının kendi klasöründe durur; görüntülemek için 1 saatlik imzalı adres alınır.
export const FILE_BUCKET = 'plan-files';
const urls = new Map<string, { url: string; until: number }>();

async function signed(path: string): Promise<string | null> {
  const c = urls.get(path);
  if (c && c.until > Date.now()) return c.url;
  const { data } = await supabase.storage.from(FILE_BUCKET).createSignedUrl(path, 3600);
  if (!data?.signedUrl) return null;
  urls.set(path, { url: data.signedUrl, until: Date.now() + 3500e3 });
  return data.signedUrl;
}

// Büyük fotoğraflar (telefon kamerası) en uzun kenar 2400 px JPEG'e küçültülür.
async function shrink(f: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || f.size < 1.5e6) return f;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return b && b.size < f.size ? b : f;
  } catch {
    return f;
  }
}

export async function uploadNoteFile(f: File, blockId: string): Promise<{ path: string; name: string; mime: string; size: number }> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Oturum yok');
  const body = await shrink(f);
  const mime = body === f ? f.type || 'application/octet-stream' : 'image/jpeg';
  const safe = f.name.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'dosya';
  const path = `${u.user.id}/${blockId}-${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from(FILE_BUCKET).upload(path, body, { contentType: mime });
  if (error) throw error;
  return { path, name: f.name, mime, size: body.size };
}
export const removeNoteFile = (path: string) => supabase.storage.from(FILE_BUCKET).remove([path]);

const kb = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

export function FileBlock({ id, path, name, mime, size, onChange }: {
  id: string; path: string; name: string; mime: string; size: number;
  onChange: (patch: { path: string; name: string; mime: string; size: number }) => void;
}) {
  const inp = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [big, setBig] = useState(false);
  const img = mime.startsWith('image/');

  useEffect(() => {
    let on = true;
    if (path) signed(path).then((u) => { if (on) setUrl(u); });
    return () => { on = false; };
  }, [path]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 25e6) { setErr('Dosya 25 MB’den büyük olamaz.'); return; }
    setBusy(true); setErr('');
    try {
      const old = path;
      onChange(await uploadNoteFile(f, id));
      if (old) removeNoteFile(old);
    } catch (x) {
      setErr('Yüklenemedi: ' + (x as Error).message);
    }
    setBusy(false);
  };

  const input = <input ref={inp} type="file" hidden onChange={pick} aria-label="Fotoğraf ya da dosya seç" />;
  if (!path) {
    return (
      <div className="fb fb-empty">
        {input}
        <button type="button" className="btn btn-ghost" onClick={() => inp.current?.click()} disabled={busy}>
          <Icon name="image" size={17} /> {busy ? 'Yükleniyor…' : 'Fotoğraf ya da dosya seç'}
        </button>
        {err && <p className="error">{err}</p>}
      </div>
    );
  }
  return (
    <div className="fb">
      {input}
      {img ? (
        url ? <button type="button" className={'fb-img' + (big ? ' is-big' : '')} onClick={() => setBig(!big)} aria-label={big ? 'Küçült' : 'Büyüt'}><img src={url} alt={name} loading="lazy" /></button>
          : <div className="fb-ph muted small">Fotoğraf yükleniyor…</div>
      ) : (
        <a className="fb-file" href={url || undefined} target="_blank" rel="noopener noreferrer"><Icon name="doc" size={20} /><span className="ellipsis">{name}</span><small>{kb(size)}</small></a>
      )}
      <div className="fb-bar">
        {img && url && <a className="text-btn" href={url} target="_blank" rel="noopener noreferrer">Aç</a>}
        <button type="button" className="text-btn" onClick={() => inp.current?.click()} disabled={busy}>{busy ? 'Yükleniyor…' : 'Değiştir'}</button>
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
