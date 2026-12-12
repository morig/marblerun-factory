import { defineConfig, devices } from '@playwright/test';

const BASE_URL = 'http://localhost:4173/marblerun-factory/';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: BASE_URL },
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
