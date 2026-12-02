// Planlayıcı iş takvimi ucu: iPhone Kestirmesi günde iki kez önümüzdeki 14 günün iş etkinliklerini gönderir.
// Kimlik: plan-capture ile aynı kişisel anahtar ("x-plan-key" veya "Authorization: Bearer").
// Gövde: her satır bir etkinlik ->  başlangıç | bitiş | tüm gün mü | başlık [| katılımcılar]
// Her gönderim, şu andan sonraki iş etkinliklerini baştan yazar (güncellenen/silinen toplantılar düzelir, çift kayıt olmaz).
// Yalnızca plan_events tablosuna yazar.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

// Ne kadar bilgi saklanır: 'busy' = sadece saat ("Meşgul"), 'title' = başlık + saat, 'full' = + katılımcılar
const MODE: 'busy' | 'title' | 'full' = 'full';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false }
});

const reply = (msg: string, status = 200) =>
  new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MONTHS: Record<string, number> = {
  oca: 1, şub: 2, sub: 2, mar: 3, nis: 4, may: 5, haz: 6, tem: 7, ağu: 8, agu: 8, eyl: 9, eki: 10, kas: 11, ara: 12,
  jan: 1, feb: 2, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

// İstanbul saatiyle (UTC+3) verilen tarih/saati Date'e çevirir. ISO, 02.12.2026 14:00, 2 Ara 2026 14:00 gibi biçimleri okur.
function parseDate(raw: string): Date | null {
  const s = raw.trim().toLocaleLowerCase('tr');
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const hasTz = /(z|[+-]\d{2}:?\d{2})$/.test(s);
    const d = new Date(hasTz ? raw.trim() : raw.trim() + (s.length > 10 ? '+03:00' : 'T00:00:00+03:00'));
    return isNaN(d.getTime()) ? null : d;
  }
  let y = 0, m = 0, day = 0;
  const num = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (num) { day = +num[1]; m = +num[2]; y = +num[3]; }
  else {
    const named = s.match(/(\d{1,2})\s+([a-zçğıöşü]+)\.?,?\s+(\d{4})/);
    const namedEn = s.match(/([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
    if (named && MONTHS[named[2].slice(0, 3)]) { day = +named[1]; m = MONTHS[named[2].slice(0, 3)]; y = +named[3]; }
    else if (namedEn && MONTHS[namedEn[1].slice(0, 3)]) { day = +namedEn[2]; m = MONTHS[namedEn[1].slice(0, 3)]; y = +namedEn[3]; }
  }
  if (!y || !m || !day) return null;
  let hh = 0, mm = 0;
  const t = s.match(/(\d{1,2}):(\d{2})/);
  if (t) {
    hh = +t[1]; mm = +t[2];
    if (/(ös|pm)/.test(s) && hh < 12) hh += 12;
    if (/(öö|am)/.test(s) && hh === 12) hh = 0;
  }
  const d = new Date(Date.UTC(y, m - 1, day, hh - 3, mm));
  return isNaN(d.getTime()) ? null : d;
}

const isYes = (s: string) => /^(evet|yes|true|1|doğru|dogru)$/i.test(s.trim());

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply('Planlayıcı iş takvimi ucu çalışıyor.');

  const rawKey = req.headers.get('x-plan-key') ?? req.headers.get('authorization') ?? '';
  const key = rawKey.replace(/^\s*Bearer\s+/i, '').trim();
  if (key.length < 20) return reply('Anahtar eksik.', 401);
  const { data: k } = await admin
    .from('plan_capture_keys').select('id,user_id').eq('key_hash', await sha256(key)).eq('revoked', false).maybeSingle();
  if (!k) return reply('Anahtar geçersiz.', 401);

  let body = '';
  try {
    const ct = req.headers.get('content-type') ?? '';
    if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
      body = String((await req.formData()).get('text') ?? '');
    } else {
      body = await req.text();
      try {
        const j = JSON.parse(body);
        if (typeof j === 'string') body = j;
        else if (j && typeof j === 'object' && typeof j.text === 'string') body = j.text;
      } catch { /* düz metin */ }
    }
  } catch {
    return reply('Gönderilen veri okunamadı.', 400);
  }

  // Kestirme katılımcıları alt alta yazar: "|" içermeyen satırlar önceki etkinliğin katılımcılarına eklenir.
  const lines: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const l = raw.trim().replace(/^'+|'+$/g, '');
    if (!l) continue;
    if (l.includes('|')) lines.push(l);
    else if (lines.length) {
      const prev = lines[lines.length - 1];
      const sep = prev.endsWith('|') ? ' ' : prev.split('|').length > 4 ? ', ' : ' | ';
      lines[lines.length - 1] = prev + sep + l;
    }
  }
  const rows: Record<string, unknown>[] = [];
  const bad: string[] = [];
  let skipped = 0;
  for (const line of lines) {
    const p = line.split('|').map((x) => x.trim());
    const start = parseDate(p[0] ?? '');
    if (!start) { bad.push(line); continue; }
    // Sadece dünden 15 gün sonrasına kadar olanlar saklanır
    if (start.getTime() < Date.now() - 86400_000 || start.getTime() > Date.now() + 15 * 86400_000) { skipped++; continue; }
    const end = parseDate(p[1] ?? '');
    const allDay = isYes(p[2] ?? '');
    const title = (p[3] ?? '').slice(0, 300) || 'İş etkinliği';
    const attendees = p.slice(4).join(' | ').slice(0, 1000) || null;
    rows.push({
      user_id: k.user_id, source: 'work', all_day: allDay,
      starts_at: start.toISOString(), ends_at: end ? end.toISOString() : null,
      title: MODE === 'busy' ? 'Meşgul' : title,
      attendees: MODE === 'full' ? attendees : null
    });
  }
  if (lines.length > 0 && rows.length === 0) {
    if (skipped) return reply(`${skipped} etkinlik geldi ama hiçbiri önümüzdeki 14 günde değil, takvim değişmedi. Filtreyi kontrol et.`, 400);
    return reply(`Hiçbir satır okunamadı, takvim değişmedi. İlk satır: ${lines[0].slice(0, 120)}`, 400);
  }

  // Şu andan (ya da gelen en erken etkinlikten) sonraki iş etkinliklerini baştan yaz.
  const earliest = rows.reduce((m, r) => Math.min(m, Date.parse(String(r.starts_at))), Date.now());
  const cutoff = new Date(Math.min(earliest, Date.now())).toISOString();
  const del = await admin.from('plan_events').delete().eq('user_id', k.user_id).eq('source', 'work').gte('starts_at', cutoff);
  if (del.error) return reply('Güncellenemedi: ' + del.error.message, 500);
  if (rows.length) {
    const ins = await admin.from('plan_events').insert(rows);
    if (ins.error) return reply('Kaydedilemedi: ' + ins.error.message, 500);
  }
  // 30 günden eski kayıtları temizle
  await admin.from('plan_events').delete().eq('user_id', k.user_id).lt('starts_at', new Date(Date.now() - 30 * 86400_000).toISOString());
  await admin.from('plan_capture_keys').update({ last_used_at: new Date().toISOString() }).eq('id', k.id);

  return reply(`✓ İş takvimi güncellendi: ${rows.length} etkinlik` + (skipped ? ` (${skipped} tanesi 14 gün dışında, atlandı)` : '') + (bad.length ? ` (${bad.length} satır okunamadı: ${bad[0].slice(0, 80)})` : ''));
});
