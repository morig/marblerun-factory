import { expect, test } from './fixtures';

test('[REQ-TEC-04][REQ-APP-05] the manifest is served for a landscape app that opens full screen on Android', async ({ page, request }) => {
  await page.goto('./');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(href).toMatch(/manifest\.webmanifest$/); // 日本語の端末は日本語のマニフェストのまま（REQ-LNG-04）
  const m = await (await request.get(new URL(href!, page.url()).toString())).json();
  expect(m).toMatchObject({ name: 'まーぶるらん', short_name: 'まーぶるらん', display: 'standalone', orientation: 'landscape' });
  // Android の Chrome は display_override の fullscreen で開き、読まない iPhone は standalone のまま（DES-18）
  expect(m.display_override).toEqual(['fullscreen', 'standalone']);
  expect(m.icons.map((i: any) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
});

test('[REQ-TEC-04] the apple-touch-icon is served as an image (iOS uses it, not the manifest icons)', async ({ page, request }) => {
  await page.goto('./');
  const href = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
  expect(href).not.toBeNull();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^image\//);
});

test('[REQ-TEC-02][REQ-TEC-04] the app starts offline after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright の WebKit は Service Worker のオフライン再現が不安定。実機は MC-06 で確認');
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
});

test('[REQ-ENV-03] the core flow works on both iPhone and Android emulation', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await page.getByRole('button', { name: 'はしらせる' }).click();
  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
});
