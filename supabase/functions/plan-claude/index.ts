// Planlayıcı Claude ucu. Yapay zeka anahtarı yalnızca burada (Supabase gizli değişkeni ANTHROPIC_API_KEY), uygulamada değil.
// Kimlik: uygulamadan gelen kullanıcı oturumu (Authorization: Bearer <oturum>) ya da plan-capture'ın iç çağrısı (servis anahtarı + user_id).
// İşler (body.action):
//   classify  Inbox'taki kayıtları dünyanın görev listesine (w_inbox = yeni) atar; saklanacak bilgi Notlar'a sayfa olur. Emin olmadıklarını needs_review=true bırakır.
//   ask       "Claude'a sor": notlar, sayfalar, işler ve takvimden cevap verir.
//   week      Haftalık Planlama için hafta özeti + dünyalardan bu haftaya öneriler (plan_claude'a kaydedilir).
//   world     Bir dünya için "bu dünyada şimdi" özeti + notlardan bulunan tarihler (plan_claude'a kaydedilir).
//   summarize Link sayfasının özetini çıkarır.
//   status    Anahtar var mı, bu ay ne kadar harcandı.
//   set_key   Uygulamadaki "Claude anahtarı" kutusu: anahtarı dener, plan_secrets'a yazar. Anahtar istemciye asla geri dönmez.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const MODEL = 'claude-opus-5-5';
const PRICE_IN = 4 / 1e6; // $/token (Claude Opus 5.5)
const PRICE_OUT = 20 / 1e6;
const CAP_USD = Number(Deno.env.get('PLAN_CLAUDE_CAP_USD') ?? '10'); // aylık tavan
const ENV_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const admin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE, { auth: { persistSession: false } });

// Anahtar: önce Supabase gizli değişkeni, yoksa kullanıcının plan_secrets satırı (yalnızca sunucu okur).
const clients = new Map<string, { c: Anthropic | null; at: number }>();
async function clientFor(uid: string): Promise<Anthropic | null> {
  if (ENV_KEY) return new Anthropic({ apiKey: ENV_KEY });
  const hit = clients.get(uid);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.c;
  const { data } = await admin.from('plan_secrets').select('anthropic_key').eq('user_id', uid).maybeSingle();
  const c = data?.anthropic_key ? new Anthropic({ apiKey: data.anthropic_key }) : null;
  clients.set(uid, { c, at: Date.now() });
  return c;
}

async function setKey(uid: string, key: string) {
  key = key.trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) throw new HttpError(400, 'bad_key', 'Bu bir Anthropic anahtarına benzemiyor (sk-ant- ile başlamalı).');
  try {
    await new Anthropic({ apiKey: key }).models.retrieve(MODEL);
  } catch (e) {
    const st = (e as { status?: number })?.status;
    throw new HttpError(400, 'bad_key', st === 401 || st === 403 ? 'Anthropic bu anahtarı kabul etmedi. Yeni bir anahtar oluşturup tekrar dene.' : 'Anahtar denenemedi, biraz sonra tekrar dene.');
  }
  const { error } = await admin.from('plan_secrets').upsert({ user_id: uid, anthropic_key: key, updated_at: new Date().toISOString() });
  if (error) throw new HttpError(500, 'server', 'Anahtar kaydedilemedi.');
  clients.delete(uid);
  return { ok: true };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });

class HttpError extends Error {
  constructor(public status: number, public code: string, msg: string) { super(msg); }
}

// ---------- tarih yardımcıları (İstanbul, UTC+3) ----------
const DAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
function istDate(offsetDays = 0) {
  return new Date(Date.now() + 3 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
}
function addDays(d: string, n: number) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
const dayName = (d: string) => DAYS_TR[new Date(d + 'T00:00:00Z').getUTCDay()];
const istTime = (ts: string) => new Date(new Date(ts).getTime() + 3 * 3600_000).toISOString().slice(11, 16);
const istDay = (ts: string) => new Date(new Date(ts).getTime() + 3 * 3600_000).toISOString().slice(0, 10);
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: unknown): s is string => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
// "Hatırlat" denip saat söylenmediyse: sabah 08:30. Bugün için ve 08:30 geçtiyse yarım saat sonrası (5 dk'ya yuvarlı).
// Saati olan işler Google Takvim'e bildirimli etkinlik olarak gider; saatsiz hatırlatma hiç çalmazdı.
function reminderTime(text: string, date: string): string | null {
  if (!/hat[ıi]rlat|unutma|remind/i.test(text)) return null;
  if (date > istDate()) return '08:30';
  if (date < istDate()) return null;
  const ist = new Date(Date.now() + 3 * 3600_000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (mins < 8 * 60 + 30) return '08:30';
  const t = Math.min(Math.ceil((mins + 30) / 5) * 5, 23 * 60 + 55);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
const ageDays = (ts: string) => Math.floor((Date.now() - new Date(ts).getTime()) / 86400_000);
const cut = (s: string | null | undefined, n: number) => (s ? (s.length > n ? s.slice(0, n) + '…' : s) : '');

// ---------- Claude çağrısı, harcama tavanı ----------
async function spentThisMonth(uid: string) {
  const { data } = await admin.from('plan_claude_usage').select('cost_usd').eq('user_id', uid).eq('month', istDate().slice(0, 7)).maybeSingle();
  return Number(data?.cost_usd ?? 0);
}

async function record(uid: string, inTok: number, outTok: number) {
  const month = istDate().slice(0, 7);
  const { data } = await admin.from('plan_claude_usage').select('*').eq('user_id', uid).eq('month', month).maybeSingle();
  const row = {
    user_id: uid, month,
    calls: (data?.calls ?? 0) + 1,
    input_tokens: Number(data?.input_tokens ?? 0) + inTok,
    output_tokens: Number(data?.output_tokens ?? 0) + outTok,
    cost_usd: Number(data?.cost_usd ?? 0) + inTok * PRICE_IN + outTok * PRICE_OUT
  };
  await admin.from('plan_claude_usage').upsert(row);
}

// deno-lint-ignore no-explicit-any
async function callClaude(uid: string, opts: { system: string; user: string; schema?: Record<string, unknown>; effort?: string; maxTokens?: number }): Promise<any> {
  const claude = await clientFor(uid);
  if (!claude) throw new HttpError(503, 'no_key', 'Claude anahtarı henüz eklenmedi.');
  if ((await spentThisMonth(uid)) >= CAP_USD) throw new HttpError(429, 'cap', `Bu ayki Claude tavanı (${CAP_USD} $) doldu.`);
  // deno-lint-ignore no-explicit-any
  const req: any = {
    model: MODEL,
    max_tokens: opts.maxTokens ?? 8000,
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
    output_config: { effort: opts.effort ?? 'low', ...(opts.schema ? { format: { type: 'json_schema', schema: opts.schema } } : {}) },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default'
  };
  const res = await claude.beta.messages.create(req);
  await record(uid, res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal') throw new HttpError(422, 'refusal', 'Claude bu isteği yanıtlamadı.');
  // deno-lint-ignore no-explicit-any
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!opts.schema) return text;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, 'bad_output', 'Claude cevabı okunamadı.');
  }
}

// ---------- link okuma ----------
const isInstagram = (u: string) => {
  try { return /(^|\.)instagram\.com$/i.test(new URL(u).hostname); } catch { return /instagram\.com/i.test(u); }
};

async function readLink(url: string): Promise<string> {
  try {
    if (isInstagram(url)) return '';
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Planlayici link ozeti)', 'accept-language': 'tr,en;q=0.8' } });
    clearTimeout(t);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('html')) return '';
    const html = (await r.text()).slice(0, 400_000);
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const desc = html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']*)/i)?.[1] ?? '';
    const body = html
      .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
    return `Başlık: ${title.trim()}\nAçıklama: ${desc.trim()}\nMetin: ${body.slice(0, 6000)}`;
  } catch {
    return '';
  }
}

// ---------- ortak veri ----------
interface Ctx { uid: string; worlds: { id: string; name: string }[]; projects: { id: string; name: string; world_id: string }[]; folders: { id: string; world_id: string; name: string }[] }

async function loadCtx(uid: string): Promise<Ctx> {
  const [w, p, f] = await Promise.all([
    admin.from('plan_worlds').select('id,name').eq('user_id', uid).eq('archived', false).order('sort_order'),
    admin.from('plan_projects').select('id,name,world_id').eq('user_id', uid).eq('archived', false),
    admin.from('plan_folders').select('id,world_id,name').eq('user_id', uid).eq('is_archive', false)
  ]);
  return { uid, worlds: w.data ?? [], projects: p.data ?? [], folders: f.data ?? [] };
}

const STYLE = `Kullanıcı Tankut. Türkçe yaz; kısa, sade, telefonda okunacak cümleler. Emoji kullanma. İş dünyasında yalnızca başlık düzeyinde konuş, teknik ayrıntı ekleme.`;

// ---------- 1) sınıflandırma ----------
const CLASSIFY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'world', 'project_id', 'folder', 'title', 'when', 'date', 'time', 'summary', 'confident', 'reason'],
  properties: {
    kind: { type: 'string', enum: ['task', 'resource', 'project_task'] },
    world: { type: 'string', description: 'Listedeki dünya adı, emin değilsen boş' },
    project_id: { type: 'string', description: 'project_task ise proje kimliği, yoksa boş' },
    folder: { type: 'string', description: 'resource ise o dünyanın klasör adı, yoksa boş' },
    title: { type: 'string', description: 'Kısa, temiz başlık (en fazla 70 karakter)' },
    when: { type: 'string', enum: ['date', 'week', 'waiting'] },
    date: { type: 'string', description: 'YYYY-MM-DD ya da boş' },
    time: { type: 'string', description: 'HH:MM ya da boş' },
    summary: { type: 'string', description: 'Link varsa 1-2 cümle özet, yoksa boş' },
    confident: { type: 'boolean' },
    reason: { type: 'string', description: 'Tek kısa cümle gerekçe' }
  }
};

// deno-lint-ignore no-explicit-any
async function classifyOne(ctx: Ctx, t: any) {
  const now = new Date().toISOString();
  const text = [t.title, t.notes].filter(Boolean).join('\n');
  const link: string | null = t.link ?? text.match(/https?:\/\/\S+/)?.[0] ?? null;

  // Instagram okunamaz: Kaynak'a "Instagram – incelenecek" olarak konur, onay gerekmez.
  if (link && isInstagram(link)) {
    let w = ctx.worlds.find((x) => x.name.toLocaleLowerCase('tr') === 'instagram');
    if (!w) {
      const { data } = await admin.from('plan_worlds').insert({ user_id: ctx.uid, name: 'Instagram', sort_order: 99 }).select('id,name').single();
      if (data) { w = data; ctx.worlds.push(data); }
    }
    if (w) {
      // Linkin yanına yazılan kelime bir klasörün adına uyuyorsa (ör. "tarif" → Tarifler) o klasörün dünyasına gider.
      const extra: string = String(t.title).replace(link, '').trim();
      const words = extra.toLocaleLowerCase('tr').split(/[^\p{L}]+/u).filter((x) => x.length >= 4);
      const hit = words.length
        ? ctx.folders.find((f) => f.name.toLocaleLowerCase('tr').split(/[^\p{L}]+/u).some((fw) => words.some((x) => fw.startsWith(x) || x.startsWith(fw) && fw.length >= 4)))
        : undefined;
      if (hit) w = ctx.worlds.find((x) => x.id === hit.world_id) ?? w;
      // Dünyanın gelen kutusuna düşer; sonrasını Tankut yönlendirir.
      await admin.from('plan_tasks').update({
        area: w.name, bucket: 'plan', scheduled_date: null, w_inbox: true, needs_review: false, claude_at: new Date().toISOString(),
        claude_title: 'Instagram – incelenecek', claude_note: 'Claude Instagram içeriğini okuyamıyor; sen bak.'
      }).eq('id', t.id).eq('user_id', ctx.uid);
      return { id: t.id, placed: 'Instagram' };
    }
  }

  const page = link ? await readLink(link) : '';
  const worldList = ctx.worlds.map((w) => {
    const fs = ctx.folders.filter((f) => f.world_id === w.id).map((f) => f.name);
    return `- ${w.name}${fs.length ? ` (klasörler: ${fs.join(', ')})` : ''}`;
  }).join('\n');
  const projList = ctx.projects.map((p) => `- ${p.id}: ${p.name} (${ctx.worlds.find((w) => w.id === p.world_id)?.name ?? '?'})`).join('\n') || '- yok';
  const today = istDate();

  const system = `Tankut'un kişisel planlayıcısında Inbox'a düşen notları yerleştiriyorsun. ${STYLE}
Bugün ${today} ${dayName(today)} (İstanbul).

Dünyalar (alanlar):
${worldList}

Açık projeler:
${projList}

Karar kuralları:
- kind=task: yapılacak bir iş. when=date ise tarih (ve söylendiyse saat) ver; "bugün", "yarın", "cuma", "15'inde" gibi ifadeleri bugüne göre gerçek tarihe çevir. "Sabah" denip saat verilmediyse 08:30, "öğlen" 12:30, "akşam" 19:00 yaz. "Hatırlat" diyen not mutlaka when=date olsun (gün söylenmediyse bugün). Tarih yoksa when=week. Başkasından cevap/teslim bekleniyorsa when=waiting.
- Uygulama Apple Anımsatıcılar gibi çalışır: yakalananların çoğu yapılacak iştir (kind=task). Emin değilsen task seç.
- kind=resource: yalnızca açıkça yapılacak değil, saklanacak bilgi ise (tarif, fikir notu, bilgi, saklanacak link). Dünyanın Notlar bölümüne not olarak konur.
- kind=project_task: açık projelerden birine ait iş; project_id ver.
- world: listedeki adlardan biri. Hiçbiri uymuyorsa boş bırak. Kısaltma: "Bold" (ör. "Bold post at", "Bold toplantı") her zaman Bold Union dünyasıdır.
- title: kısa, anlaşılır başlık; kullanıcının dilini koru, tarih/saat ifadesini başlıktan çıkar.
- summary: link içeriği verildiyse 1-2 cümle özet; yoksa boş. Mekan (restoran, kafe, bar…) ise özetin ilk satırı "Kategori: …" olsun (ör. Kahvaltı, Kahve, Restoran, Meyhane, Tatlı, Bar; şehir/semt biliniyorsa ekle). Yemek tarifi ise ilk satır "Tür: …" olsun (ör. Çorba, Ana yemek, Tatlı, Salata, Hamur işi).
- confident: dünya ve tür konusunda gerçekten eminsen true. Kararsızsan false; kullanıcı onaylar.`;
  const user = `Not:\n${text}${link ? `\n\nLink: ${link}` : ''}${page ? `\n\nLink içeriği:\n${page}` : ''}`;

  const r = await callClaude(ctx.uid, { system, user, schema: CLASSIFY_SCHEMA, maxTokens: 3000 });

  // Kısaltma kuralı: "bold" geçen not Bold Union'a gider (Claude boş bıraksa da).
  const alias = /(^|[^\p{L}])bold([^\p{L}]|$)/iu.test(text) ? ctx.worlds.find((w) => w.name === 'Bold Union') : undefined;
  if (alias && !r.world) { r.world = alias.name; r.confident = true; }
  const world = ctx.worlds.find((w) => w.name === r.world) ?? null;
  const project = r.kind === 'project_task' ? ctx.projects.find((p) => p.id === r.project_id) ?? null : null;
  const confident = !!r.confident && (!!world || !!project);
  const title = String(r.title || '').trim().slice(0, 200);
  const claude_title = title && title !== t.title.trim() ? title : null;
  const summary = String(r.summary || '').trim();

  // Saklanacak bilgi (emin olunan) dünyanın Notlar bölümüne sayfa olur; gerisi görev olarak dünyanın listesine düşer.
  if (r.kind === 'resource' && world && confident) {
    const url = link || null;
    const body = [summary, t.title.trim() !== title ? t.title : '', t.notes].filter(Boolean).join('\n\n') || null;
    const { error } = await admin.from('plan_pages').insert({
      user_id: ctx.uid, world_id: world.id, folder_id: ctx.folders.find((f) => f.world_id === world.id && f.name === r.folder)?.id ?? null, title: (title || t.title).slice(0, 120),
      kind: url ? 'link' : 'note', module: url ? 'link' : 'note', url, body, claude_new: true
    });
    if (!error) {
      await admin.from('plan_tasks').delete().eq('id', t.id).eq('user_id', ctx.uid);
      return { id: t.id, placed: world.name, note: true };
    }
  }
  // Görev: dünyanın listesine "yeni" işaretiyle (w_inbox) düşer. Tarihli iş ayrıca takvimde görünür.
  // deno-lint-ignore no-explicit-any
  const patch: Record<string, any> = {
    claude_at: now,
    claude_title,
    claude_note: summary || String(r.reason || '').slice(0, 300) || null,
    needs_review: !confident,
    w_inbox: !!world && !project
  };
  if (project) {
    Object.assign(patch, { bucket: 'project', project_id: project.id, project_stage: 'todo', area: ctx.worlds.find((w) => w.id === project.world_id)?.name ?? null, due_date: isDate(r.date) ? r.date : null });
  } else {
    if (world) patch.area = world.name;
    if (r.when === 'date' && isDate(r.date)) Object.assign(patch, { bucket: 'plan', scheduled_date: r.date, time_of_day: isTime(r.time) ? r.time : reminderTime(text, r.date) });
    // Claude hiçbir zaman çekmeceye (someday) atmaz: Tankut göremiyor. Dünyası belli iş dünyanın listesinde bekler.
    else if (world && r.when === 'waiting') Object.assign(patch, { bucket: 'waiting', waiting_since: istDate() });
    else if (world) Object.assign(patch, { bucket: 'plan', scheduled_date: null });
  }
  await admin.from('plan_tasks').update(patch).eq('id', t.id).eq('user_id', ctx.uid);
  return { id: t.id, placed: world?.name ?? project?.name ?? null, review: !confident };
}

async function classify(uid: string, ids?: string[]) {
  let q = admin.from('plan_tasks').select('id,title,notes,link,created_at')
    .eq('user_id', uid).eq('bucket', 'inbox').is('done_at', null).is('claude_at', null).order('created_at').limit(12);
  if (ids?.length) q = q.in('id', ids);
  const { data: rows } = await q;
  if (!rows?.length) return { done: [] };
  const ctx = await loadCtx(uid);
  const done = [];
  for (let i = 0; i < rows.length; i += 4) {
    const part = await Promise.all(rows.slice(i, i + 4).map((t) => classifyOne(ctx, t).catch((e) => {
      if (e instanceof HttpError && (e.code === 'no_key' || e.code === 'cap')) throw e;
      return { id: t.id, error: String(e?.message ?? e) };
    })));
    done.push(...part);
  }
  return { done };
}

// ---------- 2) Claude'a sor ----------
async function ask(uid: string, question: string, worldName?: string) {
  if (!question?.trim()) throw new HttpError(400, 'empty', 'Soru boş.');
  const ctx = await loadCtx(uid);
  const since = addDays(istDate(), -60);
  const [tasks, pages, notes, events, recs] = await Promise.all([
    admin.from('plan_tasks').select('title,area,bucket,scheduled_date,time_of_day,done_at,notes,claude_note,created_at').eq('user_id', uid)
      .or(`done_at.is.null,done_at.gte.${since}`).order('created_at', { ascending: false }).limit(400),
    admin.from('plan_pages').select('title,kind,body,url,items,world_id,updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(200),
    admin.from('plan_notes').select('day,kind,body').eq('user_id', uid).gte('day', since).order('day', { ascending: false }).limit(200),
    admin.from('plan_events').select('title,starts_at,ends_at,all_day').eq('user_id', uid).gte('starts_at', new Date(Date.now() - 86400_000).toISOString()).order('starts_at').limit(120),
    admin.from('plan_recurrences').select('title,area,rrule,time_of_day').eq('user_id', uid).eq('active', true)
  ]);
  const wName = (id: string) => ctx.worlds.find((w) => w.id === id)?.name ?? '?';
  const focus = worldName ? ctx.worlds.find((w) => w.name === worldName) : null;
  const pageLines = (pages.data ?? [])
    .sort((a, b) => Number(focus && b.world_id === focus.id) - Number(focus && a.world_id === focus.id))
    // deno-lint-ignore no-explicit-any
    .map((p: any) => {
      const items = Array.isArray(p.items) && p.items.length ? ' | ' + p.items.slice(0, 25).map((i: { t: string; v?: string; done?: boolean }) => `${i.done ? '[x] ' : ''}${i.t}${i.v ? ': ' + i.v : ''}`).join('; ') : '';
      return `[${wName(p.world_id)}] ${p.title} (${p.updated_at.slice(0, 10)})${p.url ? ' ' + p.url : ''}: ${cut(p.body, 700)}${items}`;
    }).join('\n');
  const taskLines = (tasks.data ?? []).map((t) =>
    `[${t.area ?? '-'}] ${t.title}${t.scheduled_date ? ' @' + t.scheduled_date + (t.time_of_day ? ' ' + t.time_of_day.slice(0, 5) : '') : ''} (${t.done_at ? 'bitti ' + t.done_at.slice(0, 10) : t.bucket})${t.notes ? ' — ' + cut(t.notes, 200) : ''}`
  ).join('\n');
  const noteLines = (notes.data ?? []).map((n) => `${n.day} (${n.kind === 'is' ? 'İş' : 'Kişisel'}): ${cut(n.body, 300)}`).join('\n');
  const evLines = (events.data ?? []).map((e) => `${istDay(e.starts_at)} ${e.all_day ? 'tüm gün' : istTime(e.starts_at)} ${e.title}`).join('\n');
  const recLines = (recs.data ?? []).map((r) => `${r.title} [${r.area ?? '-'}] ${r.rrule}`).join('\n');

  const system = `Tankut'un planlayıcısındaki verilerden soru cevaplıyorsun. ${STYLE}
Bugün ${istDate()} ${dayName(istDate())}. Yalnızca aşağıdaki verilere dayan; bulamazsan "Notlarda bulamadım" de ve nereye eklenebileceğini söyle. Tarih sorulursa gün ve ay ile yaz. En fazla 5 cümle; gerekiyorsa kısa madde listesi.${focus ? `\nSoru "${focus.name}" dünyasından soruluyor.` : ''}

KAYNAK SAYFALARI:
${pageLines || '-'}

İŞLER:
${taskLines || '-'}

GÜNLÜK NOTLAR:
${noteLines || '-'}

TAKVİM (iş toplantıları):
${evLines || '-'}

RUTİNLER:
${recLines || '-'}`;
  const answer = await callClaude(uid, { system, user: question.trim(), effort: 'medium', maxTokens: 4000 });
  return { answer };
}

// ---------- 3) hafta özeti ve öneriler ----------
const WEEK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'suggestions'],
  properties: {
    summary: { type: 'array', items: { type: 'string' }, description: '2-4 kısa cümle' },
    suggestions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['task_id', 'day', 'reason'],
        properties: { task_id: { type: 'string' }, day: { type: 'string', description: 'YYYY-MM-DD' }, reason: { type: 'string' } }
      }
    }
  }
};

async function week(uid: string, start: string) {
  if (!isDate(start)) throw new HttpError(400, 'bad_date', 'Hafta başlangıcı eksik.');
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const end = days[6];
  const today = istDate();
  const [evs, sched, pool, strava, done] = await Promise.all([
    admin.from('plan_events').select('title,starts_at,ends_at,all_day').eq('user_id', uid)
      .gte('starts_at', new Date(start + 'T00:00:00+03:00').toISOString()).lt('starts_at', new Date(addDays(end, 1) + 'T00:00:00+03:00').toISOString()),
    admin.from('plan_tasks').select('title,area,scheduled_date,time_of_day,done_at,recurrence_id').eq('user_id', uid).eq('bucket', 'plan').gte('scheduled_date', start).lte('scheduled_date', end),
    admin.from('plan_tasks').select('id,title,area,bucket,created_at,updated_at,due_date,project_id').eq('user_id', uid).is('done_at', null).eq('needs_review', false)
      .in('bucket', ['plan', 'someday', 'project']).is('scheduled_date', null).limit(250),
    admin.from('plan_claude').select('body').eq('user_id', uid).eq('kind', 'strava').eq('key', start).maybeSingle(),
    admin.from('plan_tasks').select('area').eq('user_id', uid).gte('done_at', addDays(today, -28) + 'T00:00:00+03:00')
  ]);
  const dayLines = days.map((d) => {
    const e = (evs.data ?? []).filter((x) => istDay(x.starts_at) === d);
    const hours = e.reduce((s, x) => s + (x.all_day || !x.ends_at ? 0 : (new Date(x.ends_at).getTime() - new Date(x.starts_at).getTime()) / 3600_000), 0);
    const lastEnd = e.filter((x) => !x.all_day).map((x) => istTime(x.ends_at ?? x.starts_at)).sort().pop();
    const ts = (sched.data ?? []).filter((t) => t.scheduled_date === d).map((t) => `${t.time_of_day ? t.time_of_day.slice(0, 5) + ' ' : ''}${t.title} [${t.area ?? '-'}]${t.recurrence_id ? ' (rutin)' : ''}`);
    return `${d} ${dayName(d)}${d < today ? ' (geçti)' : ''}: ${e.length} toplantı, ${hours.toFixed(1)} saat${lastEnd ? `, son toplantı ${lastEnd}'de bitiyor` : ''}. İşler: ${ts.join('; ') || 'yok'}`;
  }).join('\n');
  const poolRows = (pool.data ?? []).filter((t) => t.bucket !== 'project' || t.due_date);
  const poolLines = poolRows.map((t) =>
    `${t.id} | ${t.title} | ${t.area ?? 'dünyasız'} | ${t.bucket === 'someday' ? 'çekmece' : t.bucket === 'project' ? 'proje, son tarih ' + t.due_date : 'planlanacak'} | ${ageDays(t.updated_at ?? t.created_at)} gün`
  ).join('\n');
  const bal = new Map<string, number>();
  for (const t of done.data ?? []) bal.set(t.area ?? 'dünyasız', (bal.get(t.area ?? 'dünyasız') ?? 0) + 1);
  const balLine = [...bal.entries()].map(([k, v]) => `${k}: ${v}`).join(', ') || 'yok';

  const system = `Tankut'un Haftalık Planlama ekranı için hafta özeti ve öneri hazırlıyorsun. ${STYLE}
Bugün ${today} ${dayName(today)}.
Hafta özeti: takvim yoğunluğu, boş akşamlar, dikkat isteyen tarihli işler, son 4 haftada ihmal edilen dünyalar (zaman dengesi). En fazla 4 kısa cümle.
Öneriler: aşağıdaki havuzdan bu haftaya uygun en fazla 6 iş seç ve boş akşamlara/hafta sonuna dağıt. Yalnızca havuzdaki kimlikleri kullan; gün bugün ya da sonrası ve bu hafta içinde olsun. İş dünyası işlerini hafta içine, kişisel işleri akşam/hafta sonuna koy. Toplantısı yoğun güne yük bindirme. 60 günü geçen çekmece işlerini ya da son tarihi yaklaşan proje işlerini öne al. Gerekçe tek kısa cümle.`;
  const user = `HAFTA (${start} – ${end}):
${dayLines}

HAVUZ (kimlik | iş | dünya | durum | yaş):
${poolLines || 'boş'}

SON 4 HAFTADA BİTEN İŞLER (dünyaya göre): ${balLine}
${strava?.data?.body ? `\nKOŞU ÖZETİ: ${JSON.stringify(strava.data.body).slice(0, 800)}` : ''}`;

  const r = await callClaude(uid, { system, user, schema: WEEK_SCHEMA, effort: 'medium', maxTokens: 6000 });
  const ids = new Set(poolRows.map((t) => t.id));
  // deno-lint-ignore no-explicit-any
  const suggestions = (r.suggestions ?? []).filter((s: any) => ids.has(s.task_id) && days.includes(s.day) && s.day >= today).slice(0, 8);
  const body = { summary: (r.summary ?? []).slice(0, 5), suggestions, generated_at: new Date().toISOString() };
  await admin.from('plan_claude').upsert({ user_id: uid, kind: 'week', key: start, body }, { onConflict: 'user_id,kind,key' });
  return body;
}

// ---------- 4) dünya özeti + notlardaki tarihler ----------
const WORLD_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['status', 'dates'],
  properties: {
    status: { type: 'array', items: { type: 'string' }, description: 'En fazla 3 kısa cümle' },
    dates: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['title', 'date', 'source'],
        properties: { title: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' }, source: { type: 'string' } }
      }
    }
  }
};

async function worldBrief(uid: string, name: string) {
  const ctx = await loadCtx(uid);
  const w = ctx.worlds.find((x) => x.name === name);
  if (!w) throw new HttpError(404, 'no_world', 'Dünya bulunamadı.');
  const today = istDate();
  const [pages, tasks, recs] = await Promise.all([
    admin.from('plan_pages').select('title,kind,body,url,items,updated_at').eq('user_id', uid).eq('world_id', w.id).order('updated_at', { ascending: false }).limit(80),
    admin.from('plan_tasks').select('title,bucket,scheduled_date,done_at,created_at,updated_at').eq('user_id', uid).eq('area', name)
      .or(`done_at.is.null,done_at.gte.${addDays(today, -90)}`).limit(200),
    admin.from('plan_recurrences').select('title,rrule').eq('user_id', uid).eq('area', name).eq('active', true)
  ]);
  // deno-lint-ignore no-explicit-any
  const pageLines = (pages.data ?? []).map((p: any) => {
    const items = Array.isArray(p.items) && p.items.length ? ' | ' + p.items.slice(0, 25).map((i: { t: string; v?: string }) => `${i.t}${i.v ? ': ' + i.v : ''}`).join('; ') : '';
    return `${p.title} (güncelleme ${p.updated_at.slice(0, 10)}): ${cut(p.body, 900)}${items}`;
  }).join('\n');
  const taskLines = (tasks.data ?? []).map((t) => `${t.title} (${t.done_at ? 'bitti ' + t.done_at.slice(0, 10) : t.scheduled_date ? 'tarih ' + t.scheduled_date : t.bucket + ', ' + ageDays(t.updated_at ?? t.created_at) + ' gün'})`).join('\n');
  const system = `Tankut'un "${name}" dünyasının durumunu özetliyorsun. ${STYLE}
Bugün ${today}.
status: bu dünyada şimdi dikkat isteyen en önemli 1-3 şey (yaklaşan tarih, uzun süredir bekleyen iş, eksik bilgi). Somut ol.
dates: Kaynak sayfalarında geçen, bugünden sonraki ve henüz işlerde tarihi olmayan tarihler (sigorta bitişi, muayene, bakım, yıl dönümü gibi). Her biri için kısa iş başlığı, YYYY-MM-DD tarih ve hangi sayfadan bulduğun. Kesin gün yoksa ayın 1'ini yaz. Yoksa boş liste.`;
  const user = `KAYNAK SAYFALARI:\n${pageLines || '-'}\n\nİŞLER:\n${taskLines || '-'}\n\nRUTİNLER:\n${(recs.data ?? []).map((r) => r.title + ' ' + r.rrule).join('\n') || '-'}`;
  const r = await callClaude(uid, { system, user, schema: WORLD_SCHEMA, effort: 'low', maxTokens: 4000 });
  const existing = new Set((tasks.data ?? []).filter((t) => t.scheduled_date).map((t) => t.scheduled_date));
  // deno-lint-ignore no-explicit-any
  const dates = (r.dates ?? []).filter((d: any) => isDate(d.date) && d.date > today && !existing.has(d.date)).slice(0, 8);
  const body = { status: (r.status ?? []).slice(0, 3), dates, generated_at: new Date().toISOString() };
  await admin.from('plan_claude').upsert({ user_id: uid, kind: 'world', key: name, body }, { onConflict: 'user_id,kind,key' });
  return body;
}

// ---------- 5) link özeti ----------
async function summarize(uid: string, pageId: string) {
  const { data: p } = await admin.from('plan_pages').select('id,title,url,body').eq('user_id', uid).eq('id', pageId).maybeSingle();
  if (!p?.url) throw new HttpError(400, 'no_url', 'Bu sayfada link yok.');
  if (isInstagram(p.url)) throw new HttpError(422, 'instagram', 'Claude Instagram içeriğini okuyamıyor.');
  const text = await readLink(p.url);
  if (!text) throw new HttpError(422, 'unreadable', 'Link açılamadı ya da okunamadı.');
  const r = await callClaude(uid, {
    system: `Bir web sayfasını Tankut için özetliyorsun. ${STYLE}`,
    user: `Bu sayfayı 1-2 cümleyle özetle, ayrıca 6 kelimeyi geçmeyen bir başlık öner.\nLink: ${p.url}\n\n${text}`,
    schema: { type: 'object', additionalProperties: false, required: ['title', 'summary'], properties: { title: { type: 'string' }, summary: { type: 'string' } } },
    maxTokens: 2000
  });
  const body = [r.summary, p.body].filter(Boolean).join('\n\n');
  const patch = { body, title: !p.title || /^yeni link$/i.test(p.title) ? r.title : p.title, updated_at: new Date().toISOString() };
  await admin.from('plan_pages').update(patch).eq('id', p.id).eq('user_id', uid);
  return { ...patch, summary: r.summary };
}

// ---------- giriş ----------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: true });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    // deno-lint-ignore no-explicit-any
    const body: any = await req.json().catch(() => ({}));
    let uid: string | null = null;
    if (token && token === SERVICE) uid = body.action === 'set_key' ? null : body.user_id ?? null; // plan-capture iç çağrısı
    else if (token) uid = (await admin.auth.getUser(token)).data.user?.id ?? null;
    if (!uid) return json({ error: 'auth', message: 'Oturum yok.' }, 401);

    switch (body.action) {
      case 'status': {
        const { data } = await admin.from('plan_claude_usage').select('calls,cost_usd').eq('user_id', uid).eq('month', istDate().slice(0, 7)).maybeSingle();
        return json({ ready: !!(await clientFor(uid)), cap_usd: CAP_USD, month_calls: data?.calls ?? 0, month_usd: Number(data?.cost_usd ?? 0) });
      }
      case 'set_key': return json(await setKey(uid, String(body.key ?? '')));
      case 'classify': return json(await classify(uid, body.task_ids));
      case 'ask': return json(await ask(uid, String(body.question ?? ''), body.world));
      case 'week': return json(await week(uid, body.week_start));
      case 'world': return json(await worldBrief(uid, String(body.world ?? '')));
      case 'summarize': return json(await summarize(uid, String(body.page_id ?? '')));
      default: return json({ error: 'action', message: 'Bilinmeyen iş.' }, 400);
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: 'server', message: 'Claude şu an cevap veremedi. Biraz sonra tekrar dene.' }, 500);
  }
});
