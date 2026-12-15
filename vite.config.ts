import type { Plugin } from 'vite';
import { VitePWA, type ManifestOptions } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';

const BASE = '/marblerun-factory/';

/** 日本語と英語のマニフェストに共通の中身。違うのは name・short_name・lang だけ（REQ-LNG-04, DES-23）。 */
const MANIFEST_COMMON: Partial<ManifestOptions> = {
  start_url: BASE,
  scope: BASE,
  display: 'standalone',
  // Android の Chrome のホーム画面版は、時計の列と操作バーも消した全画面で開く。iPhone は読まずに standalone のまま（REQ-APP-05）
  display_override: ['fullscreen', 'standalone'],
  orientation: 'landscape',
  // style.css の body の背景色
  theme_color: '#fff7e0',
  background_color: '#fff7e0',
  icons: [
    { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

/**
 * 英語のマニフェストを manifest.en.webmanifest として出す。英語の端末では lang.ts の setLanguage が link をこちらに向ける。
 * 出すのは VitePWA がサービスワーカーの precache を作る前なので、オフラインでも取れる（DES-18）。
 */
function englishManifest(): Plugin {
  return {
    name: 'marblerun-english-manifest',
    generateBundle() {
      const manifest = { ...MANIFEST_COMMON, name: 'Marble Run', short_name: 'Marble Run', lang: 'en' };
      this.emitFile({ type: 'asset', fileName: 'manifest.en.webmanifest', source: JSON.stringify(manifest) });
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [
    englishManifest(),
    // generateSW: precaches every built file, so the app (and Rapier's WASM, inlined in the main chunk) starts offline (DES-18).
    // start_url and scope are the same as the plugin defaults, which follow `base`; they are written out so the English manifest matches.
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5_000_000,
      },
      manifest: { ...MANIFEST_COMMON, name: 'まーぶるらん', short_name: 'まーぶるらん', lang: 'ja' },
    }),
  ],
  test: {
    // Vitest 5's file module cache served stale modules after edits ("Cannot read properties of undefined (reading 'config')"); turning it off costs about 0.3 s.
    fsModuleCache: false,
    // Two projects, run one after the other by sequence.groupOrder: every ordinary
    // test file first (in parallel as usual), then the wall-clock checks in tests/perf/
    // on their own, so they never compete with other workers for the CPU.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'tests/perf/**'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'perf',
          include: ['tests/perf/**/*.test.ts'],
          fileParallelism: false,
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
