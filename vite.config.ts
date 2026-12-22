import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { veriPlugin } from './tools/veri-plugin.ts';

// GitHub Pages adresi: https://<kullanıcı>.github.io/merak/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/merak/' : '/',
  plugins: [
    react(),
    veriPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Merak — genel kültür',
        short_name: 'Merak',
        description: 'Bilimsel bulgulara dayalı genel kültür: aralıklı tekrar, ön test, merak ve okuma günlüğü.',
        lang: 'tr',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#070813',
        theme_color: '#070813',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Yazı tiplerinin yalnızca Latin alt kümeleri (Türkçe latin-ext içinde) önbelleğe alınır
        globPatterns: ['**/*.{js,css,html,svg,png,ico}', 'assets/*latin*.woff2'],
        // Büyük ve seyrek gereken dosyalar peşin inmez: ayrıntılı kıyılar ilk kullanımda saklanır, karekod okuyucu zaten internet ister
        globIgnores: ['**/land-50m-*.js', '**/jsQR-*.js'],
        navigateFallback: 'index.html',
        // GitHub API yanıtları önbelleğe alınmaz; veriler IndexedDB'de tutulur
        navigateFallbackDenylist: [/^\/__veri/],
        // Kart görselleri (Wikimedia Commons) ilk görüldüğünde saklanır; çevrimdışı oturumda da görünür
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/assets/land-50m'),
            handler: 'CacheFirst',
            options: { cacheName: 'harita', expiration: { maxEntries: 2 } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'upload.wikimedia.org' || url.hostname === 'thumb.wikimedia.org',
            handler: 'CacheFirst',
            options: {
              cacheName: 'gorseller',
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
}));
