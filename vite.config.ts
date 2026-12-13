import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Netlify'da '/', GitHub Pages'te '/planlayici/' (BASE_PATH ile verilir).
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Planlayıcı',
        short_name: 'Planlayıcı',
        lang: 'tr',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#F5EFE4',
        theme_color: '#F5EFE4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      // Bütçe (/butce/) ayrı bir uygulama: Planlayıcı'nın çevrimdışı katmanı ona karışmasın.
      workbox: { navigateFallback: base + 'index.html', navigateFallbackDenylist: [/\/butce\//], globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], globIgnores: ['butce/**'] }
    })
  ]
});
