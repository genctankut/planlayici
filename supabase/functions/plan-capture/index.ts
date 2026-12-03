// Planlayıcı yakalama ucu: iPhone Kestirmeleri buraya yazar.
// Kimlik: "x-plan-key" başlığında veya "Authorization: Bearer" içinde kişisel anahtar (veritabanında yalnızca SHA-256 özeti durur).
// Yalnızca plan_tasks tablosuna ve plan-captures deposuna yazar. Inbox'a düşen kayıt için plan-claude'u arka planda çağırır (anında yerleştirme).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });

type Dest = 'today' | 'tomorrow' | 'week' | 'waiting' | 'someday' | 'inbox';
const TAGS: Record<string, Dest> = {
  '#bugün': 'today', '#bugun': 'today', '#yarın': 'tomorrow', '#yarin': 'tomorrow',
  '#hafta': 'week', '#bekler': 'waiting', '#someday': 'someday', '#inbox': 'inbox'
};

const reply = (msg: string, status = 200) =>
  new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function istanbulDate(offsetDays = 0) {
  const d = new Date(Date.now() + 3 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}

function b64ToBytes(b64: string) {
  const clean = b64.replace(/^data:[^,]+,/, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sniffType(b: Uint8Array) {
  if (b[0] === 0x89 && b[1] === 0x50) return ['image/png', 'png'];
  if (b[0] === 0xff && b[1] === 0xd8) return ['image/jpeg', 'jpg'];
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['image/webp', 'webp'];
  return ['image/heic', 'heic'];
}

// Claude'a arka planda yerleştirt; cevap beklenmez, hata kestirmeyi bozmaz.
function classifyLater(userId: string, taskId: string) {
  const p = fetch(`${SUPABASE_URL}/functions/v1/plan-claude`, {
    method: 'POST',
    headers: { authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'classify', user_id: userId, task_ids: [taskId] })
  }).then((r) => r.body?.cancel()).catch(() => {});
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply('Planlayıcı yakalama ucu çalışıyor.');

  const ct = req.headers.get('content-type') ?? '';
  const rawKey = req.headers.get('x-plan-key') ?? req.headers.get('authorization') ?? '';
  const key = rawKey.replace(/^\s*Bearer\s+/i, '').trim();
  if (key.length < 20) return reply('Anahtar eksik.', 401);
  const { data: k } = await admin
    .from('plan_capture_keys').select('id,user_id').eq('key_hash', await sha256(key)).eq('revoked', false).maybeSingle();
  if (!k) return reply('Anahtar geçersiz.', 401);

  let text = '', ocr = '', image: Uint8Array | null = null;
  try {
    if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
      const f = await req.formData();
      text = String(f.get('text') ?? '');
      ocr = String(f.get('ocr') ?? '');
      const img = f.get('image');
      if (img && typeof img !== 'string' && img.size > 0) image = new Uint8Array(await img.arrayBuffer());
    } else {
      const rawBody = await req.text();
      // deno-lint-ignore no-explicit-any
      let j: any = null;
      try { j = JSON.parse(rawBody); } catch { /* düz metin */ }
      if (j && typeof j === 'object' && !Array.isArray(j)) {
        text = String(j.text ?? '');
        ocr = String(j.ocr ?? '');
        if (j.image) image = b64ToBytes(String(j.image));
      } else if (typeof j === 'string') {
        text = j;
      } else {
        text = rawBody;
      }
    }
  } catch {
    return reply('Gönderilen veri okunamadı.', 400);
  }
  if (image && image.length > 15 * 1024 * 1024) return reply('Görsel çok büyük (en fazla 15 MB).', 413);

  text = text.trim();
  ocr = ocr.trim().slice(0, 20000);
  let dest: Dest = 'inbox';
  for (const [tag, d] of Object.entries(TAGS)) {
    const re = new RegExp(`(^|\\s)${tag}(?=\\s|$)`, 'i');
    if (re.test(text)) { dest = d; text = text.replace(re, ' ').trim(); }
  }

  let title = text;
  if (!title && ocr) title = '📷 ' + (ocr.split('\n').map((l) => l.trim()).find(Boolean) ?? '').slice(0, 120);
  if (!title && image) title = '📷 Ekran görüntüsü';
  if (!title) return reply('Boş not, kaydedilmedi.', 400);
  title = title.slice(0, 1000);

  let image_path: string | null = null;
  if (image) {
    const [mime, ext] = sniffType(image);
    image_path = `${k.user_id}/${istanbulDate()}/${crypto.randomUUID()}.${ext}`;
    const { error } = await admin.storage.from('plan-captures').upload(image_path, image, { contentType: mime });
    if (error) return reply('Görsel kaydedilemedi: ' + error.message, 500);
  }

  const link = text.match(/https?:\/\/\S+/)?.[0] ?? ocr.match(/https?:\/\/\S+/)?.[0] ?? null;
  const row: Record<string, unknown> = {
    user_id: k.user_id, title, link, source: 'shortcut', image_path,
    notes: ocr || null, bucket: 'inbox', sort_order: Date.now() / 1e6
  };
  if (dest === 'today') Object.assign(row, { bucket: 'plan', scheduled_date: istanbulDate() });
  if (dest === 'tomorrow') Object.assign(row, { bucket: 'plan', scheduled_date: istanbulDate(1) });
  if (dest === 'week') Object.assign(row, { bucket: 'plan' });
  if (dest === 'waiting') Object.assign(row, { bucket: 'waiting', waiting_since: istanbulDate() });
  if (dest === 'someday') Object.assign(row, { bucket: 'someday' });

  const { data: ins, error } = await admin.from('plan_tasks').insert(row).select('id').single();
  if (error) return reply('Kaydedilemedi: ' + error.message, 500);
  await admin.from('plan_capture_keys').update({ last_used_at: new Date().toISOString() }).eq('id', k.id);
  if (dest === 'inbox' && ins?.id) classifyLater(k.user_id, ins.id);

  const where = { inbox: 'Gelen kutusu', today: 'Bugün', tomorrow: 'Yarın', week: 'Bu hafta', waiting: 'Bekler', someday: 'Bir gün' }[dest];
  return reply(`✓ Kaydedildi (${where})`);
});
