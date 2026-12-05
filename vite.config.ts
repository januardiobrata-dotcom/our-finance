import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
// base './' membuat aplikasi jalan di GitHub Pages walau nama repositorinya berbeda.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', // versi baru diumumkan dengan tombol, tidak memotong form yang sedang diisi
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'OUR FINANCE', short_name: 'OUR FINANCE', description: 'Keuangan keluarga Dio dan Novi',
        lang: 'id', start_url: './', scope: './', display: 'standalone', background_color: '#F4F7FF', theme_color: '#3B5BFF',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest}'],
        runtimeCaching: [{ urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i, handler: 'CacheFirst',
          options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 31536000 }, cacheableResponse: { statuses: [0, 200] } } }],
      },
    }),
  ],
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
