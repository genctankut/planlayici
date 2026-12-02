# Planlayıcı

Kişisel planlama uygulaması (PWA). React + Vite, veri Supabase'de (`plan_` önekli tablolar, satır güvenliği açık), yayın Netlify ve GitHub Pages (`/planlayici/` alt yolu, `.github/workflows/pages.yml`).

Ekranlar: Yakala, Bugün, Haftalık Planlama (7 gün, "Dünyaya at" şeridi, Inbox, Onay bekleyenler, Çekmecede unutulanlar; sürükle-bırak ya da dokun-seç), Çekmece (Bekler sayacı, Someday, Inbox, tekrarlayanlar). Geniş ekranda bilgisayar ana ekranı (bugünün işleri, hızlı not, takvim).

Ortam değişkenleri (Netlify ortamında tanımlı; Pages için iş akışında yazılı, ikisi de herkese açık değerler): `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (publishable anahtar).

```
npm install
npm run dev
```
