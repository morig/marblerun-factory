import { expect, test } from './fixtures';

// 言語は端末の言語設定で決まる（DES-23）。playwright.config.ts は既定で ja-JP（ほかの E2E は日本語の画面を前提にしている）。

test.describe('an English device', () => {
  test.use({ locale: 'en-US' });

  test('[REQ-LNG-01] gets English, and ?lang=ja brings Japanese back', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'New' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto('./?lang=ja');
    await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  });
});
