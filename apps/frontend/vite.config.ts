import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Single source of truth: root package.json version drives both the
// GHCR image tag (read by .github/workflows/build-and-push.yml) and
// the in-app version footer.
const rootPkgPath = fileURLToPath(new URL('../../package.json', import.meta.url));
const rootPkgVersion = JSON.parse(readFileSync(rootPkgPath, 'utf8')).version as string;
const appVersion = process.env.VITE_APP_COMMIT ?? rootPkgVersion;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon.svg', 'icons/*.png'],
      manifest: false, // Use our custom manifest.json in public/
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});
