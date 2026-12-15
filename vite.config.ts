import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/marblerun-factory/',
  plugins: [
    // generateSW: precaches every built file, so the app (and Rapier's WASM, inlined in the main chunk) starts offline (DES-18).
    // start_url and scope are left at the plugin defaults, which follow `base`.
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5_000_000,
      },
      manifest: {
        name: 'まーぶるらん',
        short_name: 'まーぶるらん',
        lang: 'ja',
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
      },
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
