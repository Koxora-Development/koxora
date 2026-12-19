import retainPreviousAssets from './previous-assets.ts';
import { spawnSync } from 'node:child_process';
import manifest from './package.json' with { type: 'json' };
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Release jobs can check out an earlier commit than the one running the workflow.
const revision = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
  cwd: import.meta.dirname,
  encoding: 'utf8',
}).stdout?.trim();
const repository = 'https://github.com/Koxora-Development/koxora';
const sourceUrl =
  revision && /^[a-f0-9]{40}$/.test(revision)
    ? `${repository}/tree/${revision}`
    : repository;

export default defineConfig({
  define: {
    'import.meta.env.KOXORA_VERSION': JSON.stringify(manifest.version),
    'import.meta.env.KOXORA_TEST_BUILD': JSON.stringify(
      process.env.KOXORA_TEST_BUILD === '1',
    ),
    'import.meta.env.KOXORA_SOURCE_URL': JSON.stringify(sourceUrl),
  },
  // Keep the editor and each language independently cacheable. The PWA
  // precaches all JS chunks so switching languages also works offline.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              debugName: 'External icon libraries',
              test: /[/\\]editor-core[/\\]src[/\\]artwork[/\\][\w-]+\.json$/,
              name: (id) =>
                'icons-' +
                id
                  .split(/[/\\]/)
                  .pop()!
                  .replace(/\.json$/, ''),
            },
            {
              debugName: 'Studio languages',
              test: /[/\\]packages[/\\]i18n[/\\]src[/\\]locales[/\\][\w-]+\.json$/,
              name: (id) =>
                'language-' +
                id
                  .split(/[/\\]/)
                  .pop()!
                  .replace(/\.json$/, ''),
            },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    ...(process.env.KOXORA_DESKTOP
      ? []
      : [
          {
            name: 'studio-worker-entry',
            apply: 'build' as const,
            generateBundle(_options, bundle) {
              const entry = Object.values(bundle).find(
                (file) => file.type === 'chunk' && file.isEntry,
              );
              if (!entry) throw new Error('Missing Studio entry');
              this.emitFile({
                type: 'asset',
                fileName: 'sw-entry.js',
                source: `(${retainPreviousAssets.toString()})(${JSON.stringify(entry.fileName)},${JSON.stringify(Object.keys(bundle).filter((file) => file.startsWith('assets/')))});
                self.addEventListener('message', event => {
                  if (event.data?.type === 'KOXORA_ENTRY')
                    event.ports[0]?.postMessage(${JSON.stringify('/' + entry.fileName)});
                });`,
              });
            },
          } satisfies import('vite').Plugin,
          VitePWA({
            registerType: 'prompt',
            includeManifestIcons: false,
            manifest: {
              id: '/',
              name: 'Koxora Studio',
              short_name: 'Koxora',
              start_url: '/',
              scope: '/',
              display: 'standalone',
              theme_color: '#101323',
              background_color: '#101323',
              categories: ['productivity', 'graphics'],
              icons: [
                {
                  src: '/icons/studio-192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
                {
                  src: '/icons/studio-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                },
                {
                  src: '/icons/maskable-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
              ],
            },
            workbox: {
              clientsClaim: true,
              importScripts: ['sw-entry.js'],
              globPatterns: [
                '**/*.{js,css,html,svg,png}',
                'licenses/*.txt',
                'fonts/*.woff2',
              ],
              navigateFallbackDenylist: [/^\/api\//],
            },
          }),
        ]),
  ],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
