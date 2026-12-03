# Planlayıcı

Kişisel planlama uygulaması (PWA). React + Vite, veri Supabase'de (`plan_` önekli tablolar, satır güvenliği açık), yayın Netlify ve GitHub Pages (`/planlayici/` alt yolu, `.github/workflows/pages.yml`).

Ekranlar: Yakala, Bugün, Haftalık Planlama (7 gün, "Dünyaya at" şeridi, Inbox, Onay bekleyenler, Çekmecede unutulanlar; sürükle-bırak ya da dokun-seç), Çekmece (Bekler sayacı, Someday, Inbox, tekrarlayanlar). Geniş ekranda bilgisayar ana ekranı (bugünün işleri, hızlı not, takvim).

Ortam değişkenleri (Netlify ortamında tanımlı; Pages için iş akışında yazılı, ikisi de herkese açık değerler): `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (publishable anahtar).

```
npm install
npm run dev
```

## Claude

Claude'lu kısımlar sunucuda, `supabase/functions/plan-claude` içinde çalışır; yapay zeka anahtarı Supabase gizli değişkeni `ANTHROPIC_API_KEY`'dedir (uygulamada anahtar yok). Aylık harcama tavanı `PLAN_CLAUDE_CAP_USD` (varsayılan 10 $), kullanım `plan_claude_usage` tablosunda.

- Anlık yerleştirme: Inbox'a düşen kayıt (uygulama ya da kestirme) dünyaya, güne, projeye ya da Kaynak sayfasına konur; emin olunmayanlar "Onay bekleyenler"de.
- Haftalık Planlama: "Claude önersin" hafta özeti ve öneriler (`plan_claude`, kind `week`).
- Dünya ekranı: "Claude · bu dünyada şimdi", "Claude'a sor", notlarda bulunan tarihler (kind `world`).
- Link sayfası: "Claude özetlesin". Instagram okunamaz; "Instagram – incelenecek" olarak saklanır.
- Zamanlanmış işler (Claude Code): gece 02:47 Inbox süpürmesi, Pazar 19:36 haftalık özet, Pazartesi 08:13 Strava koşu özeti, 07:41 ve 18:41 saatli işleri Google Takvim'e aktarma.
