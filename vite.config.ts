import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/gps-cam-sd.svg', 'icons/apple-touch-icon.png', 'icons/gps-cam-sd-192.png', 'icons/gps-cam-sd-512.png'],
      manifest: {
        name: 'GPS Camera SD',
        short_name: 'GPS Camera',
        description: 'Capture and stamp photographs with transparent location and time information.',
        theme_color: '#0b1115',
        background_color: '#0b1115',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: './icons/gps-cam-sd-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: './icons/gps-cam-sd-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          { src: './icons/gps-cam-sd.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
        ]
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/[abc]\.tile\.openstreetmap\.org\//,
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 } }
          }
        ]
      }
    })
  ],
  build: { outDir: 'dist', sourcemap: false, target: 'es2022' }
});
