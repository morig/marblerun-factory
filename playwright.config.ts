import { defineConfig, devices } from '@playwright/test';

const BASE_URL = 'http://localhost:4173/marblerun-factory/';

export default defineConfig({
  testDir: 'e2e',
  // 既定の en-US だと英語の画面になる。ほかの E2E は日本語の画面を前提にしている（英語は e2e/lang.spec.ts）
  use: { baseURL: BASE_URL, locale: 'ja-JP' },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 14 Pro landscape'] } },
    { name: 'android', use: { ...devices['Pixel 7 landscape'] } },
  ],
  webServer: {
    command: 'npm run build:e2e && npx vite preview --mode e2e --port 4173 --strictPort',
    url: BASE_URL,
    reuseExistingServer: true,
  },
});
