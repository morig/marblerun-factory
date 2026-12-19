import { expect, test, type Page } from './fixtures';

// 言語は端末の言語設定で決まる（DES-23）。playwright.config.ts は既定で ja-JP（ほかの E2E は日本語の画面を前提にしている）。

const JAPANESE = /[ぁ-んァ-ヶ一-龠]/;

/** 画面の文字（見える文字と、読み上げの名前）に日本語が残っていない。 */
async function expectNoJapanese(page: Page): Promise<void> {
  const shown = await page.locator('body').innerText();
  const labels = await page.evaluate(() => [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? ''));
  expect(shown).not.toMatch(JAPANESE);
  expect(labels.join(' ')).not.toMatch(JAPANESE);
}

/** どのボタンも、文字がボタンからはみ出していない（横にも縦にも）。 */
async function expectNothingCutOff(page: Page): Promise<void> {
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1).map((b) => b.textContent),
  );
  expect(cut).toEqual([]);
}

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

  test('[REQ-LNG-04] the page and the manifest are named Marble Run', async ({ page, request }) => {
    await page.goto('./');
    await expect(page).toHaveTitle('Marble Run');
    const href = await page.locator('link[rel=manifest]').getAttribute('href');
    expect(href).toMatch(/manifest\.en\.webmanifest$/);
    const fetchJson = async (url: string) => (await request.get(new URL(url, page.url()).toString())).json();
    const { name, short_name, lang, ...rest } = await fetchJson(href!);
    expect({ name, short_name, lang }).toEqual({ name: 'Marble Run', short_name: 'Marble Run', lang: 'en' });
    // 名前と言語のほかは、日本語のマニフェストと同じ
    const { name: _n, short_name: _s, lang: _l, ...restJa } = await fetchJson(href!.replace('manifest.en.webmanifest', 'manifest.webmanifest'));
    expect(rest).toEqual(restJa);
  });

  test('[REQ-LNG-02] the whole flow is English, with no Japanese left and nothing cut off', async ({ page }) => {
    await page.goto('./');
    await expectNoJapanese(page);
    await expectNothingCutOff(page);
    await page.getByRole('button', { name: 'New' }).click();
    for (const tab of ['Still', 'Moving', 'Power']) {
      await page.getByRole('tab', { name: tab }).click();
      await expectNoJapanese(page);
      await expectNothingCutOff(page);
    }
    await page.getByRole('button', { name: 'Go!' }).click();
    await expectNoJapanese(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('result-row')).toHaveCount(8);
    await expect(page.getByText('Results')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fix up' })).toBeVisible();
    await expectNoJapanese(page);
    await expectNothingCutOff(page);
  });

  test('[REQ-LNG-02] the video switch reads Recording ON / OFF, and the video states are English and fit', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'New' }).click();
    await expect(page.getByRole('button', { name: 'Go!' })).toBeVisible(); // the editor is up, so a missing switch really is missing
    const toggle = page.getByTestId('video-toggle');
    if ((await toggle.count()) === 0) test.skip(true, 'this browser cannot record video, so there is no switch');
    const state = toggle.locator('.editor-video-state');
    // the column, down to Go!, stays inside the screen in both states
    const goFits = async () => {
      const box = (await page.getByRole('button', { name: 'Go!' }).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    };
    await expect(toggle).toHaveAccessibleName('Recording');
    await expect(state).toHaveText('OFF');
    // "Recording" takes at most 90% of the button's width, so a phone whose font is a little wider still does not cut it
    const room = await toggle.evaluate((b) => {
      const range = document.createRange();
      range.selectNodeContents(b.querySelector('.editor-btn-label')!);
      return range.getBoundingClientRect().width / b.clientWidth;
    });
    expect(room).toBeLessThanOrEqual(0.9);
    await expectNothingCutOff(page);
    await goFits();
    await toggle.click();
    await expect(state).toHaveText('ON');
    await expectNoJapanese(page);
    await expectNothingCutOff(page);
    await goFits();
    // run it: the result's save button says it is making the video, then Save video
    await page.getByRole('button', { name: 'Go!' }).click();
    await expect.poll(() => page.evaluate(() => (window.__mr as unknown as { racePhase: () => string }).racePhase()), { timeout: 10_000 }).toBe('running');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('result-row')).toHaveCount(8);
    const save = page.getByTestId('save-video');
    await expect(save).toHaveText('Making the video...');
    await expectNothingCutOff(page);
    await expect(save).toBeEnabled({ timeout: 15_000 });
    await expect(save).toHaveText('Save video');
    await expectNoJapanese(page);
    await expectNothingCutOff(page);
  });

  test('[REQ-LNG-02] the landscape message is English and fits the screen', async ({ page }) => {
    await page.goto('./');
    await page.setViewportSize({ width: 844, height: 390 });
    const message = page.getByText('Hold your phone upright');
    await expect(message).toBeVisible();
    const box = (await message.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(844);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(390);
  });

  test('[REQ-LNG-04] a course made in Japanese is still there in English', async ({ page }) => {
    await page.goto('./?lang=ja');
    await page.getByRole('button', { name: 'あたらしく つくる' }).click();
    await page.getByRole('button', { name: 'もどる' }).click();
    await expect(page.getByTestId('course-card')).toHaveCount(1);
    await page.goto('./?lang=en');
    await expect(page.getByRole('button', { name: 'New' })).toBeVisible();
    await expect(page.getByTestId('course-card')).toHaveCount(1);
  });
});
