// Projeler için Claude ucu (12 Ara). Anahtar yalnızca sunucuda (ANTHROPIC_API_KEY ya da plan_secrets).
// body.mode: 'steps' → 3-7 ana adım (tamam ölçüsü + tarih) önerir; 'tasks' → açık adımı 3-7 göreve böler;
// 'trip' → bir tatil için bütçe kalemleri + genel tahmin (TL) önerir (12 Ara, seyahat planı).
// 'pay' → tatil kalemlerinin harcama TARİHİNİ (ve taksit) önerir; bütçe ayını istemci bulur (22 Ara).
// Harcama plan-claude ile aynı tabloya (plan_claude_usage) yazılır, aynı aylık tavan geçerli.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const MODEL = 'claude-opus-5-5';
const PRICE_IN = 4 / 1e6;
const PRICE_OUT = 20 / 1e6;
const CAP_USD = Number(Deno.env.get('PLAN_CLAUDE_CAP_USD') ?? '10');
const ENV_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });
class HttpError extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }

const istDate = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const cut = (s: unknown, n: number) => (typeof s === 'string' && s ? (s.length > n ? s.slice(0, n) + '…' : s) : '');
const STYLE = 'Kullanıcı Tankut. Türkçe yaz; kısa, sade, telefonda okunacak ifadeler. Emoji kullanma. İş dünyasında yalnızca başlık düzeyinde konuş, teknik ayrıntı ekleme.';

async function clientFor(uid: string): Promise<Anthropic | null> {
  if (ENV_KEY) return new Anthropic({ apiKey: ENV_KEY });
  const { data } = await admin.from('plan_secrets').select('anthropic_key').eq('user_id', uid).maybeSingle();
  return data?.anthropic_key ? new Anthropic({ apiKey: data.anthropic_key }) : null;
}
async function usage(uid: string) {
  const { data } = await admin.from('plan_claude_usage').select('*').eq('user_id', uid).eq('month', istDate().slice(0, 7)).maybeSingle();
  return data;
}
async function record(uid: string, inTok: number, outTok: number) {
  const month = istDate().slice(0, 7);
  const data = await usage(uid);
  await admin.from('plan_claude_usage').upsert({
    user_id: uid, month,
    calls: (data?.calls ?? 0) + 1,
    input_tokens: Number(data?.input_tokens ?? 0) + inTok,
    output_tokens: Number(data?.output_tokens ?? 0) + outTok,
    cost_usd: Number(data?.cost_usd ?? 0) + inTok * PRICE_IN + outTok * PRICE_OUT
  });
}
// deno-lint-ignore no-explicit-any
async function callClaude(uid: string, system: string, user: string, schema: Record<string, unknown>): Promise<any> {
  const claude = await clientFor(uid);
  if (!claude) throw new HttpError(503, 'no_key', 'Claude anahtarı henüz eklenmedi.');
  if (Number((await usage(uid))?.cost_usd ?? 0) >= CAP_USD) throw new HttpError(429, 'cap', `Bu ayki Claude tavanı (${CAP_USD} $) doldu.`);
  // deno-lint-ignore no-explicit-any
  const req: any = {
    model: MODEL, max_tokens: 3000, system, messages: [{ role: 'user', content: user }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'
  };
  const res = await claude.beta.messages.create(req);
  await record(uid, res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal') throw new HttpError(422, 'refusal', 'Claude bu isteği yanıtlamadı.');
  // deno-lint-ignore no-explicit-any
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  try { return JSON.parse(text); } catch { throw new HttpError(502, 'bad_output', 'Claude cevabı okunamadı.'); }
}

const STEPS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['steps'],
  properties: { steps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'done_crit', 'due_date'], properties: { title: { type: 'string' }, done_crit: { type: 'string' }, due_date: { type: 'string', description: 'YYYY-MM-DD ya da boş' } } } } }
};
const TASKS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['tasks'],
  properties: { tasks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'due_date'], properties: { title: { type: 'string' }, due_date: { type: 'string', description: 'YYYY-MM-DD ya da boş' } } } } }
};

const TRIP_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['total', 'note', 'items'],
  properties: {
    total: { type: 'number', description: 'tüm kalemlerin toplamı, TL' },
    note: { type: 'string', description: 'tek cümle: tahminin dayanağı ya da dikkat edilecek şey' },
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'note', 'per', 'amt'], properties: {
      name: { type: 'string' }, note: { type: 'string', description: 'kısa açıklama, ör. "8 gece × 5.500 TL"' },
      per: { type: 'boolean', description: 'true ise amt kişi başı tutardır' }, amt: { type: 'number', description: 'TL, yuvarlak' } } } }
  }
};
// deno-lint-ignore no-explicit-any
async function trip(uid: string, b: any) {
  const today = istDate();
  const t = b.trip ?? {};
  const existing = Array.isArray(t.items) ? t.items.map((x: unknown) => cut(x, 80)).filter(Boolean).slice(0, 30) : [];
  const people = Math.max(1, Math.min(12, Number(t.people) || 1));
  const system = `Tankut'un yıllık seyahat planında bir tatilin BÜTÇESİNİ çıkarıyorsun. ${STYLE}
Bugün ${today}. Ankara'da yaşıyor, aile tatili (kişi sayısı verilir; 3 kişi ise 2 yetişkin ve 1 küçük çocuk varsay). Tutarlar Türk lirası, ${String(t.start).slice(0, 4)} fiyat seviyesiyle gerçekçi ve yuvarlak (yüzlük/binlik).
Gidilen yere ÖZEL kalemler öner: ör. Schengen vizesi, seyahat sağlık sigortası, şehir kartı/müze girişleri, maç ya da konser bileti, havalimanı transferi, araç kiralama, otopark, yakıt/köprü-otoyol, plaj/şezlong, kayak ekipmanı, eSIM/roaming, hediyelik. Genel kalemleri de unutma: ulaşım (yurt dışında uçak), konaklama (gece sayısı × gecelik), yemek ve günlük nakit. Yurt dışında "Yurt dışı harç pulu" kişi başı ${Number(b.harc) || 1590} TL (per=true).
5-10 kalem. Var olan kalemleri tekrar etme. per=true yalnızca gerçekten kişi başı ödenenlerde (uçak, harç, vize, bilet); konaklama ve yemek toplam yazılır. total = kalemlerin toplamı (kişi başılar × kişi sayısı).`;
  const user = `Tatil: ${cut(t.title, 120) || '-'}\nNereye: ${t.abroad ? 'yurt dışı' : 'yurt içi'}\nTarih: ${isDate(t.start) ? t.start : '-'} – ${isDate(t.end) ? t.end : '-'} (${Number(t.nights) || 0} gece)\nKişi: ${people}\n\nVAR OLAN KALEMLER:\n${existing.join('\n') || '-'}`;
  const r = await callClaude(uid, system, user, TRIP_SCHEMA);
  const round = (n: unknown) => Math.max(0, Math.round((Number(n) || 0) / 50) * 50);
  // deno-lint-ignore no-explicit-any
  const items = (r.items ?? []).slice(0, 10).map((x: any) => ({ name: String(x.name).slice(0, 60), note: String(x.note ?? '').slice(0, 120), per: !!x.per, amt: round(x.amt) }));
  // deno-lint-ignore no-explicit-any
  const total = items.reduce((s: number, i: any) => s + (i.per ? i.amt * people : i.amt), 0);
  return { total, note: String(r.note ?? '').slice(0, 200), items };
}

const PAY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'date', 'inst', 'why'], properties: {
    id: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD, harcamanın yapılacağı gün (taksitliyse ilk çekim)' },
    inst: { type: 'integer', description: 'taksit sayısı, 1-12' }, why: { type: 'string', description: 'en çok 8 kelime' } } } } }
};
// deno-lint-ignore no-explicit-any
async function pay(uid: string, b: any) {
  const today = istDate();
  const t = b.trip ?? {};
  const tripStart = isDate(t.start) ? t.start : today;
  // deno-lint-ignore no-explicit-any
  const items = (Array.isArray(t.items) ? t.items : []).slice(0, 30).map((x: any) => ({ id: cut(x.id, 40), name: cut(x.name, 80), amt: Math.round(Number(x.amt) || 0) }));
  if (!items.length) return { items: [] };
  const system = `Tankut'un tatil bütçesinin HARCAMA TARİHLERİNİ çıkarıyorsun: her kalem hangi GÜN ödenir (YYYY-MM-DD), kaç taksit. ${STYLE}
Bugün ${today}. Tatil ${tripStart} – ${isDate(t.end) ? t.end : tripStart}. Tarih bugünden önce olamaz.
Kurallar: tatil sırasında yapılan harcamalar (yemek, günlük nakit, harcama, ulaşım içi, yakıt, hediyelik, harç pulu, giriş ücretleri) TATİLİN İLK GÜNÜ ${tripStart}, tek çekim. Önceden alınanlar: uçak bileti genelde 2-4 ay önce (kredi kartıyla 2-3 taksit olabilir); konaklama 1-2 ay önce; vize ve sigorta 1-2 ay önce; yarış/konser/maç bileti erken. Tatil yakınsa (2 aydan az) öncekileri bugünle tatil arasına koy. Büyük tutarları (20.000 TL üstü) aylara yaymak için taksit öner. Her kalem için kısa gerekçe yaz.`;
  const user = `Tatil: ${cut(t.title, 120) || '-'} (${t.abroad ? 'yurt dışı' : 'yurt içi'}), ${isDate(t.start) ? t.start : '-'} – ${isDate(t.end) ? t.end : '-'}\n\nKALEMLER (id | ad | TL):\n${items.map((i: { id: string; name: string; amt: number }) => `${i.id} | ${i.name} | ${i.amt}`).join('\n')}`;
  const r = await callClaude(uid, system, user, PAY_SCHEMA);
  const ok = new Set(items.map((i: { id: string }) => i.id));
  const okDate = (d: unknown) => isDate(d) ? ((d as string) < today ? today : d as string) : tripStart;
  // deno-lint-ignore no-explicit-any
  return { items: (r.items ?? []).filter((x: any) => ok.has(String(x.id))).map((x: any) => ({ id: String(x.id), date: okDate(x.date), inst: Math.max(1, Math.min(12, Math.round(Number(x.inst) || 1))), why: String(x.why ?? '').slice(0, 80) })) };
}

// deno-lint-ignore no-explicit-any
async function project(uid: string, b: any) {
  const today = istDate();
  const existing = Array.isArray(b.existing) ? b.existing.map((x: unknown) => cut(x, 120)).filter(Boolean).slice(0, 30) : [];
  const head = `Proje: ${cut(b.name, 120) || '-'}\nDünya: ${cut(b.world, 60) || '-'}\nAmaç: ${cut(b.goal, 300) || '-'}\nBitti ölçüsü: ${cut(b.done_crit, 300) || '-'}\nBaşlangıç: ${isDate(b.start_date) ? b.start_date : today}\nBitiş: ${isDate(b.end_date) ? b.end_date : 'belirsiz'}`;
  if (b.mode === 'tasks') {
    const st = b.step ?? {};
    const system = `Tankut'un projesindeki AÇIK ADIMI somut görevlere bölüyorsun. ${STYLE}
Bugün ${today}. 3-7 görev yaz; her biri tek oturumda yapılabilecek, fiille biten kısa bir iş (en çok 8 kelime). Sırayla yaz. Var olanları tekrar etme.
due_date: adım tarihine kadar makul bir gün (YYYY-MM-DD) ya da emin değilsen boş metin. Bugünden önce tarih verme.`;
    const user = `${head}\n\nAÇIK ADIM: ${cut(st.title, 160)}\nTamam ölçüsü: ${cut(st.done_crit, 300) || '-'}\nAdım tarihi: ${isDate(st.due_date) ? st.due_date : '-'}\n\nVAR OLAN GÖREVLER:\n${existing.join('\n') || '-'}`;
    const r = await callClaude(uid, system, user, TASKS_SCHEMA);
    // deno-lint-ignore no-explicit-any
    return { tasks: (r.tasks ?? []).slice(0, 7).map((t: any) => ({ title: String(t.title).slice(0, 140), due_date: isDate(t.due_date) && t.due_date >= today ? t.due_date : null })) };
  }
  const system = `Tankut'un projesi için ANA ADIMLARI öneriyorsun (görev değil, büyük aşamalar). ${STYLE}
Bugün ${today}. 3-7 adım, uygulama sırasıyla. Her adım: kısa ad (en çok 6 kelime), tek cümlelik "tamam ölçüsü" (ne olunca bu adım bitti) ve bitiş tarihi (YYYY-MM-DD). Tarihleri başlangıçtan bitişe makul dağıt; bitiş belirsizse adım başına 1-3 hafta ver. Var olan adımları tekrar etme.`;
  const user = `${head}\n\nVAR OLAN ADIMLAR:\n${existing.join('\n') || '-'}`;
  const r = await callClaude(uid, system, user, STEPS_SCHEMA);
  // deno-lint-ignore no-explicit-any
  return { steps: (r.steps ?? []).slice(0, 7).map((x: any) => ({ title: String(x.title).slice(0, 120), done_crit: String(x.done_crit ?? '').slice(0, 200), due_date: isDate(x.due_date) && x.due_date >= today ? x.due_date : null })) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: true });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const uid = token ? (await admin.auth.getUser(token)).data.user?.id ?? null : null;
    if (!uid) return json({ error: 'auth', message: 'Oturum yok.' }, 401);
    // deno-lint-ignore no-explicit-any
    const body: any = await req.json().catch(() => ({}));
    return json(body.mode === 'trip' ? await trip(uid, body) : body.mode === 'pay' ? await pay(uid, body) : await project(uid, body));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: 'server', message: 'Claude şu an cevap veremedi.' }, 500);
  }
});
