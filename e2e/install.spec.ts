import { expect, test, type Page } from '@playwright/test';

// スマホのブラウザで開いたとき（ホーム画面版でないとき）の案内（DES-22）。ほかの E2E は ./fixtures でホーム画面版として開く。

const guide = (page: Page) => page.getByTestId('install-guide');
const playHere = (page: Page) => page.getByRole('button', { name: /^(このまま|ためしに) あそぶ$/ });

/** エミュレーションが指で触る端末（`(pointer: coarse)`）にならないブラウザでは、案内は出ない。実機は MC-20・MC-21。 */
async function skipUnlessCoarse(page: Page): Promise<void> {
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  test.skip(!coarse, 'このエミュレーションは (pointer: coarse) にならないので、案内が出ない。実機は MC-20・MC-21');
}

test('[REQ-APP-01] in a phone browser the guide opens first, and the child can play from it', async ({ page }) => {
  await page.goto('./');
  await skipUnlessCoarse(page);
  await expect(guide(page)).toBeVisible();
  await expect(guide(page)).toContainText('おうちの方へ');
  await playHere(page).click();
  await expect(guide(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await page.getByRole('button', { name: 'はしらせる' }).click();
  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
});

test('[REQ-APP-01] the guide opens again each time the page opens, and the list has no add button', async ({ page }) => {
  await page.goto('./');
  await skipUnlessCoarse(page);
  await playHere(page).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ホーム画面に追加' })).toHaveCount(0);
  await page.reload();
  await expect(guide(page)).toBeVisible();
});

test('[REQ-APP-02] on Android the guide shows the Chrome menu steps, with no add button even when Chrome could install', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Android の Chrome だけ');
  await page.goto('./');
  await skipUnlessCoarse(page);
  await expect(guide(page)).toBeVisible();
  // Chrome が送る beforeinstallprompt の代わり（本物はタップと 30 秒のあとに届く）
  const prevented = await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }) });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false); // Chrome 自身の追加の表示はじゃましない
  await expect(guide(page)).toContainText('Chrome の右上の ︙ から「ホーム画面に追加」または「アプリをインストール」を押してください');
  await expect(guide(page).getByRole('button')).toHaveText(['このまま あそぶ']);
  // メニューから入れ終わったら
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(guide(page)).toContainText('ホーム画面の「まーぶるらん」から開いてください');
});

test('[REQ-APP-03] on iPhone the guide asks to add first, with the steps and the course note', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', '手順の案内は iPhone だけ');
  await page.goto('./');
  await skipUnlessCoarse(page);
  await expect(page.getByTestId('install-steps').locator('li')).toHaveCount(4);
  await expect(guide(page)).toContainText('遊ぶ前に、ホーム画面に追加してください');
  await expect(page.getByTestId('install-note')).toHaveText('ためしに作ったコースは、引き継がれません。');
  await expect(page.getByTestId('install-note')).toHaveCSS('font-weight', '700');
  await expect(page.getByRole('button', { name: 'ためしに あそぶ' })).toBeVisible();
});

test.describe('an English device', () => {
  test.use({ locale: 'en-US' });

  test('[REQ-LNG-03] on iPhone the guide is in English', async ({ page, browserName }) => {
    test.skip(browserName !== 'webkit', '手順の案内は iPhone だけ');
    await page.goto('./');
    await skipUnlessCoarse(page);
    await expect(guide(page)).toContainText('For parents');
    await expect(guide(page)).toContainText('Add this to your Home Screen before you play');
    await expect(page.getByTestId('install-steps').locator('li')).toHaveCount(4);
    await expect(page.getByTestId('install-note')).toHaveText('Courses made while trying it out will not carry over.');
    await expect(page.getByRole('button', { name: 'Try it out' })).toBeVisible();
  });

  test('[REQ-LNG-03] on Android the guide is in English', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Android の Chrome だけ');
    await page.goto('./');
    await skipUnlessCoarse(page);
    await expect(guide(page)).toContainText('For parents');
    await expect(guide(page)).toContainText('Add to your home screen to play full screen');
    await expect(guide(page)).toContainText('In Chrome, tap');
    await expect(page.getByRole('button', { name: 'Play in the browser' })).toBeVisible();
  });
});

test('[REQ-APP-01] on a short portrait Safari screen the play button can still be reached', async ({ page }) => {
  await page.goto('./');
  await skipUnlessCoarse(page);
  await page.setViewportSize({ width: 390, height: 520 });
  await playHere(page).scrollIntoViewIfNeeded();
  await playHere(page).click();
  await expect(guide(page)).toHaveCount(0);
});

test('[REQ-APP-05] on Android the browser goes full screen from "このまま あそぶ"', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'ブラウザの中の全画面は Android の Chrome だけ（iPhone は動画のほかはできない）');
  await page.goto('./');
  await skipUnlessCoarse(page);
  await playHere(page).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
});
