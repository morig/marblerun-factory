import { expect, test, type Page } from './fixtures';

// 端末やブラウザの「戻る」を受け止める（REQ-APP-06, DES-22）。印の履歴は指の操作の中で積むので、戻る前に必ず画面に触れる。

/** What the e2e build puts on window.__mr (src/app/debug.ts). */
type Mr = { racePhase: () => 'countdown' | 'running' | 'done'; race: { time: number } };
const phaseOf = (page: Page) => page.evaluate(() => (window.__mr as unknown as Mr).racePhase());
const raceTime = (page: Page) => page.evaluate(() => (window.__mr as unknown as Mr).race.time);

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Start from an empty database and a video switch that was never touched.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        localStorage.clear();
        const req = indexedDB.deleteDatabase('marblerun');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve();
      }),
  );
  await page.reload();
});

test('[REQ-APP-06] going back on the list, in the editor and in a race keeps the screen', async ({ page }) => {
  const newCourse = page.getByRole('button', { name: 'あたらしく つくる' });
  await page.getByRole('heading', { name: 'まーぶるらん' }).click(); // a touch, so the guard entry is in place
  await page.goBack();
  await expect(newCourse).toBeVisible();

  await newCourse.click();
  await expect(page).toHaveURL(/#\/edit\//);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'はしらせる' })).toBeVisible();
  await expect(page).toHaveURL(/#\/edit\//);

  await page.getByRole('button', { name: 'はしらせる' }).click();
  await expect(page).toHaveURL(/#\/race\//);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'おわり' })).toBeVisible();
  await expect(page).toHaveURL(/#\/race\//);
});

test('[REQ-APP-06] going back during a race does not restart it', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await page.waitForFunction(() => window.__mr?.editor !== undefined);
  const toggle = page.getByTestId('video-toggle');
  const recording = (await toggle.count()) > 0; // only where this browser can record a video
  if (recording) await toggle.click();

  await page.getByRole('button', { name: 'はしらせる' }).click();
  await page.waitForFunction(() => window.__mr?.racePhase !== undefined);
  await expect.poll(() => phaseOf(page), { timeout: 10_000 }).toBe('running');
  await expect.poll(() => raceTime(page)).toBeGreaterThan(0.5);
  const before = await raceTime(page);

  await page.goBack();
  // the same race goes on: no countdown again, and its clock keeps counting from where it was
  expect(await phaseOf(page)).toBe('running');
  await expect.poll(() => raceTime(page)).toBeGreaterThan(before);

  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
  if (recording) await expect(page.getByTestId('save-video')).toBeVisible(); // the recording was kept
});
