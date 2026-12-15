import { test as base } from '@playwright/test';

/**
 * ホーム画面版として開く test（DES-22）。`navigator.standalone` を true にするので、スマホのブラウザ向けの
 * 「ホーム画面に追加」の案内が出ず、ほかの E2E の操作をじゃましない。案内そのものは e2e/install.spec.ts が
 * `@playwright/test` から直接 import して確かめる。
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
    });
    await use(page);
  },
});

export { expect } from '@playwright/test';
export type { Locator, Page } from '@playwright/test';
