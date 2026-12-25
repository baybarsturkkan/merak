import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { veriPlugin } from './tools/veri-plugin.ts';

/**
 * İçerik güvenliği politikası: sayfaya bir yoldan yabancı betik sızsa da çalışmasın, token’ı başka bir adrese
 * gönderemesin. GitHub Pages yanıt başlığı eklemeye izin vermediği için sayfanın içine, yalnızca derlemede yazılır.
 */
function securityPolicy(): Plugin {
  return {
    name: 'merak-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        // Tarayıcı satır sonlarını \n sayar; Windows’ta derlenen sayfada da özet tutsun
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, code]) => `'sha256-${createHash('sha256').update(code.replaceAll('\r\n', '\n')).digest('base64')}'`,
        );
        const policy = [
          "default-src 'none'",
          ["script-src 'self'", ...inline].join(' '),
          "style-src 'self'",
          "img-src 'self' data: https://upload.wikimedia.org https://thumb.wikimedia.org",
          "font-src 'self' data:",
          "connect-src 'self' https://api.github.com",
          "manifest-src 'self'",
          "worker-src 'self'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        const first = '<meta charset="UTF-8" />';
        if (!html.includes(first)) throw new Error('index.html: karakter kümesi satırı bulunamadı, politika eklenemedi');
        return html.replace(first, `${first}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}

// GitHub Pages adresi: https://<kullanıcı>.github.io/merak/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/merak/' : '/',
  // Cihazın saati derlemeden önceyi gösteriyorsa yanlıştır (context.tsx)
  define: { __BUILT_AT__: String(Date.now()) },
  plugins: [
    react(),
    veriPlugin(),
    securityPolicy(),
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
