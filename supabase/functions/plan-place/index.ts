// Link listeleri için bilgi: Maps linkinden ad/tür/konum; ürün ya da genel linkten ad/tür/fiyat ya da site.
// mode: place (Yerler), clothes (Kıyafet), tech (Teknoloji), link (genel).
// Kimlik: uygulamanın kullanıcı oturumu. Anahtar plan-claude ile aynı yerden (gizli değişken ya da plan_secrets), aynı aylık tavan.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const MODEL = 'claude-opus-5-5';
const PRICE_IN = 4 / 1e6;
const PRICE_OUT = 20 / 1e6;
const CAP_USD = Number(Deno.env.get('PLAN_CLAUDE_CAP_USD') ?? '10');
const ENV_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });
const month = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7);

async function keyFor(uid: string) {
  if (ENV_KEY) return ENV_KEY;
  const { data } = await admin.from('plan_secrets').select('anthropic_key').eq('user_id', uid).maybeSingle();
  return data?.anthropic_key ?? '';
}

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const isMaps = (u: string) => /(^|\.)(google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl|g\.co)$/i.test(new URL(u).hostname);

// Kısa linki aç, Google onay sayfasını atla; son adresi ve sayfanın başlık/açıklamasını döndür.
async function resolve(url: string): Promise<{ final: string; title: string; desc: string; price?: string; site?: string }> {
  let cur = url;
  for (let i = 0; i < 6; i++) {
    if (!isPublic(cur)) break;
    const r = await fetch(cur, { redirect: 'manual', headers: { 'user-agent': UA, 'accept-language': 'tr,en;q=0.8', cookie: 'CONSENT=YES+; SOCS=CAI' } });
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) { cur = new URL(loc, cur).toString(); await r.body?.cancel(); continue; }
    const u = new URL(cur);
    if (u.hostname.startsWith('consent.') && u.searchParams.get('continue')) { cur = u.searchParams.get('continue')!; await r.body?.cancel(); continue; }
    const html = (r.headers.get('content-type') ?? '').includes('html') ? (await r.text()).slice(0, 300_000) : '';
    const meta = (p: string) => html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${p}["'][^>]+content=["']([^"']*)`, 'i'))?.[1] ?? '';
    const ldP = html.match(/"price"\s*:\s*"?(\d[\d.,]*)/)?.[1], ldC = html.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/)?.[1];
    const amt = meta('product:price:amount') || meta('og:price:amount');
    const price = amt ? `${amt} ${meta('product:price:currency') || meta('og:price:currency')}`.trim() : ldP ? `${ldP} ${ldC ?? ''}`.trim() : '';
    const title = meta('og:title') || meta('name') || (html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? '').trim();
    return { final: cur, title, desc: meta('og:description') || meta('description'), price, site: meta('og:site_name') };
  }
  return { final: cur, title: '', desc: '' };
}

function fromUrl(u: string) {
  const x = new URL(u);
  const place = x.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
  const q = x.searchParams.get('q') || x.searchParams.get('query');
  const name = decodeURIComponent((place || q || '').replace(/\+/g, ' ')).trim();
  const at = u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  return { name, coords: at ? `${at[1]},${at[2]}` : '' };
}

const PLACE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['name', 'kind', 'location'],
  properties: {
    name: { type: 'string', description: 'Mekanın adı' },
    kind: { type: 'string', description: 'Tür ve mutfak/alt tür, "Ana · Alt" biçiminde: Restoran · Pizza, Restoran · Burger, Restoran · Kebap, Restoran · Sushi, Kahve · Üçüncü dalga, Tatlı · Dondurma, Bar · Kokteyl, Meyhane, Balık, Kahvaltı, Fırın, Müze, Park, Plaj, Alışveriş, Otel, Manzara. Alt türü bilmiyorsan yalnızca ana türü yaz.' },
    location: { type: 'string', description: 'Semt, şehir (ör. Moda, İstanbul). Bilinmiyorsa boş.' }
  }
};

type Mode = 'place' | 'clothes' | 'tech' | 'link';
const ITEM: Record<Exclude<Mode, 'place'>, { what: string; kind: string; extra: string }> = {
  clothes: { what: 'kıyafet/aksesuar ürünü', kind: 'Ürün türü ve marka, "Tür · Marka" biçiminde: Mont · Zara, Spor ayakkabı · Nike, Gömlek · Massimo Dutti. Marka bilinmiyorsa yalnızca tür.', extra: 'Fiyat ve para birimi (ör. 2.499 TL). Sayfada yoksa boş.' },
  tech: { what: 'teknoloji ürünü', kind: 'Ürün türü ve marka, "Tür · Marka" biçiminde: Kulaklık · Sony, Telefon · Apple, Monitör · LG. Marka bilinmiyorsa yalnızca tür.', extra: 'Fiyat ve para birimi (ör. 12.999 TL). Sayfada yoksa boş.' },
  link: { what: 'link', kind: 'Kısa tür: Makale, Video, Ürün, Tarif, Mekan, Fikir, Araç, Kurs, Diğer. Gerekirse "Tür · Konu" (Video · Koşu).', extra: 'Sitenin adı (ör. YouTube, Trendyol, Medium).' }
};
const itemSchema = (m: Exclude<Mode, 'place'>) => ({
  type: 'object', additionalProperties: false, required: ['name', 'kind', 'extra'],
  properties: {
    name: { type: 'string', description: m === 'link' ? 'Linkin kısa, anlaşılır başlığı' : 'Ürünün kısa adı (model dahil, gereksiz kod ve beden olmadan)' },
    kind: { type: 'string', description: ITEM[m].kind },
    extra: { type: 'string', description: ITEM[m].extra }
  }
});
// İç ağ adreslerine istek atılmasın.
const isPublic = (u: string) => { const h = new URL(u).hostname; return !/^(localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(h) && h.includes('.'); };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const uid = token ? (await admin.auth.getUser(token)).data.user?.id : null;
    if (!uid) return json({ error: 'auth', message: 'Oturum yok.' }, 401);
    const body = await req.json().catch(() => ({}));
    const url = String(body.url ?? '').trim();
    const mode: Mode = (['place', 'clothes', 'tech', 'link'] as const).includes(body.mode) ? body.mode : 'place';
    if (!/^https?:\/\//.test(url) || !isPublic(url)) return json({ error: 'bad_url', message: 'Geçerli bir link değil.' }, 400);
    if (mode === 'place' && !isMaps(url)) return json({ error: 'bad_url', message: 'Bu bir Google Maps linki değil.' }, 400);

    const r: { final: string; title: string; desc: string; price?: string; site?: string } = await resolve(url).catch(() => ({ final: url, title: '', desc: '' }));
    const p = mode === 'place' ? fromUrl(r.final) : { name: '', coords: '' };
    const base = { name: p.name || r.title.split(mode === 'place' ? '·' : '|')[0].trim(), kind: '', location: '', extra: mode === 'place' ? '' : (r.price || r.site || ''), url };

    const key = await keyFor(uid);
    if (!key) return json(base);
    const { data: use } = await admin.from('plan_claude_usage').select('*').eq('user_id', uid).eq('month', month()).maybeSingle();
    if (Number(use?.cost_usd ?? 0) >= CAP_USD) return json(base);

    const claude = new Anthropic({ apiKey: key });
    // deno-lint-ignore no-explicit-any
    const res: any = await claude.beta.messages.create({
      model: MODEL, max_tokens: 1000,
      ...(mode === 'place' ? {} : {
        system: `Bir ${ITEM[mode].what} linkinden gelen bilgiyle satırı dolduruyorsun. Türkçe, kısa. Sayfa bilgisi azsa linkin adresindeki kelimelerden ve bu ürünü/siteyi tanıyorsan bilgine dayanarak çıkar; emin olmadığını boş bırak, fiyat uydurma.`,
        messages: [{ role: 'user', content: `Link: ${r.final}\nSayfa başlığı: ${r.title || '-'}\nAçıklama: ${(r.desc || '-').slice(0, 500)}\nSayfadaki fiyat: ${r.price || '-'}\nSite: ${r.site || '-'}` }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: itemSchema(mode) } }
      }),
      ...(mode !== 'place' ? {} : {
      system: 'Google Maps linkinden gelen bilgiyle mekanı tanımlıyorsun. Türkçe, kısa. Türü mümkün olduğunca belirgin yaz: restoransa ne yemeği (pizza, burger, kebap, balık, sushi, ev yemeği...). Mekanın adından, sayfa açıklamasından ya da bu mekanı tanıyorsan bilgine dayanarak çıkar; emin değilsen alt türü boş bırak, uydurma. Konum için adres ya da koordinattan semt ve şehri çıkar.',
      messages: [{ role: 'user', content: `Link: ${r.final}\nAd: ${base.name || '-'}\nSayfa başlığı: ${r.title || '-'}\nAçıklama/adres: ${r.desc || '-'}\nKoordinat: ${p.coords || '-'}` }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PLACE_SCHEMA } }
      }),
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'
      // deno-lint-ignore no-explicit-any
    } as any);
    const inT = res.usage?.input_tokens ?? 0, outT = res.usage?.output_tokens ?? 0;
    await admin.from('plan_claude_usage').upsert({
      user_id: uid, month: month(), calls: (use?.calls ?? 0) + 1,
      input_tokens: Number(use?.input_tokens ?? 0) + inT, output_tokens: Number(use?.output_tokens ?? 0) + outT,
      cost_usd: Number(use?.cost_usd ?? 0) + inT * PRICE_IN + outT * PRICE_OUT
    });
    // deno-lint-ignore no-explicit-any
    const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    const out = JSON.parse(text);
    const extra = String(out.extra || out.location || base.extra || '').slice(0, 80);
    return json({ name: String(out.name || base.name).slice(0, 120), kind: String(out.kind || '').slice(0, 50), location: extra, extra, url });
  } catch (e) {
    console.error(e);
    return json({ error: 'server', message: 'Yer bilgisi alınamadı.' }, 500);
  }
});
