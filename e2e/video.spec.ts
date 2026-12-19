import { expect, test, type Locator, type Page } from './fixtures';
import { VIDEO_TYPES } from '../src/config';

/** What the e2e build puts on window.__mr (src/app/debug.ts). */
type Mr = { racePhase: () => 'countdown' | 'running' | 'done'; race: { time: number } };

const FILE_NAME = /^marblerun-\d{8}-\d{6}\.(mp4|webm)$/;

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Start every test from an empty database and a switch that was never touched, then reload so the app reads them.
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
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await expect(page).toHaveURL(/#\/edit\//);
  await page.waitForFunction(() => window.__mr?.editor !== undefined);
});

const toggleOf = (page: Page): Locator => page.getByTestId('video-toggle');
const saveButtonOf = (page: Page): Locator => page.getByTestId('save-video');
const phaseOf = (page: Page) => page.evaluate(() => (window.__mr as unknown as Mr).racePhase());

/** Can this browser record video at all? The same questions the app asks (DES-21 canRecord). */
function browserCanRecord(page: Page): Promise<boolean> {
  return page.evaluate(
    (types) =>
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
      types.some((type) => MediaRecorder.isTypeSupported(type)),
    [...VIDEO_TYPES],
  );
}

/** Where the browser cannot record there must be no どうが button; there is nothing more to test, so skip. */
async function skipUnlessRecordable(page: Page): Promise<void> {
  if (await browserCanRecord(page)) {
    await expect(toggleOf(page)).toBeVisible();
    return;
  }
  await expect(toggleOf(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'はしらせる' })).toBeVisible(); // the rest of the column is there
  test.skip(true, 'this browser cannot record video (no MediaRecorder, captureStream or usable type), so there is no どうが button');
}

/** Switches どうが on, opens the page again (the init scripts apply to a new load), and checks that it stayed on. */
async function switchOnAndReload(page: Page): Promise<void> {
  await expect(toggleOf(page)).toHaveAttribute('aria-pressed', 'false');
  await toggleOf(page).click();
  await expect(toggleOf(page)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.waitForFunction(() => window.__mr?.editor !== undefined);
  await expect(toggleOf(page)).toHaveAttribute('aria-pressed', 'true'); // remembered
}

/** はしらせる, through the countdown to the race, and おわり. Returns when the result is up. */
async function runAndEnd(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'はしらせる' }).click();
  await page.waitForFunction(() => window.__mr?.racePhase !== undefined);
  // it counts down 3 seconds first: the marbles stand still...
  expect(await phaseOf(page)).toBe('countdown');
  expect(await page.evaluate(() => (window.__mr as unknown as Mr).race.time)).toBe(0);
  // ...and then the race runs
  await expect.poll(() => phaseOf(page), { timeout: 10_000 }).toBe('running');
  await expect.poll(() => page.evaluate(() => (window.__mr as unknown as Mr).race.time)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
  expect(await phaseOf(page)).toBe('done');
}

test('[REQ-RAC-12][REQ-RAC-13][REQ-RAC-14] record a race: switch on, count down, finish, save as a file', async ({ page }) => {
  await skipUnlessRecordable(page);
  // The same path everywhere: where a phone could share the file, take the download instead.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: undefined });
  });

  // The switch sits directly left of ▶ はしらせる, in the same top row, with the same width, and the row fits the screen.
  const toggle = (await toggleOf(page).boundingBox())!;
  const run = (await page.getByRole('button', { name: 'はしらせる' }).boundingBox())!;
  const undo = (await page.getByRole('button', { name: 'もどす' }).boundingBox())!;
  expect(toggle.width).toBe(run.width);
  expect(toggle.height).toBe(undo.height);
  expect(toggle.x + toggle.width).toBeLessThanOrEqual(run.x);
  expect(run.x - (toggle.x + toggle.width)).toBeLessThan(16);
  expect(toggle.y).toBeLessThan(run.y + run.height); // the same row: they overlap vertically
  expect(run.y).toBeLessThan(toggle.y + toggle.height);
  expect(undo.x + undo.width).toBeLessThanOrEqual(toggle.x);
  expect(run.x + run.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  // grey ○ when off, red ● when on
  const iconColor = (): Promise<string> => toggleOf(page).locator('.editor-btn-icon').evaluate((el) => getComputedStyle(el).color);
  await expect(toggleOf(page).locator('.editor-btn-icon')).toHaveText('○');
  expect(await iconColor()).toBe('rgb(158, 158, 158)');

  await switchOnAndReload(page);
  await expect(toggleOf(page).locator('.editor-btn-icon')).toHaveText('●');
  expect(await iconColor()).toBe('rgb(229, 57, 53)');

  await runAndEnd(page);
  // The recording runs on for 2 seconds after the result; until it is finished the button is there but cannot be pressed,
  // and says the video is being made.
  await expect(saveButtonOf(page)).toBeVisible();
  await expect(saveButtonOf(page)).toBeDisabled();
  await expect(saveButtonOf(page)).toHaveText('どうがを じゅんびちゅう');
  const againBefore = (await page.getByRole('button', { name: 'もういっかい' }).boundingBox())!;
  await expect(saveButtonOf(page)).toBeEnabled({ timeout: 15_000 });
  await expect(saveButtonOf(page)).toHaveText('どうがを ほぞん');
  // the shorter words do not move the buttons: もういっかい stays under the finger
  expect((await page.getByRole('button', { name: 'もういっかい' }).boundingBox())!).toEqual(againBefore);
  const panel = (await page.locator('.result-panel').boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(panel.y + panel.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  // Saving downloads the file, and can be done again.
  for (let i = 0; i < 2; i++) {
    const [download] = await Promise.all([page.waitForEvent('download'), saveButtonOf(page).click()]);
    expect(download.suggestedFilename()).toMatch(FILE_NAME);
    expect(await download.failure()).toBeNull();
  }
  await expect(saveButtonOf(page)).toBeEnabled();
});

test('[REQ-RAC-14] on a phone that can share files, saving opens the share sheet with the video', async ({ page }) => {
  await skipUnlessRecordable(page);
  // A phone: the browser can share files. Record what it was asked to share.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        const shared = ((window as unknown as { shared?: unknown[] }).shared ??= []);
        for (const file of data.files ?? []) shared.push({ name: file.name, type: file.type, size: file.size });
      },
    });
  });
  await switchOnAndReload(page);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true); // touch is the main pointer, as on a phone

  await runAndEnd(page);
  await expect(saveButtonOf(page)).toBeEnabled({ timeout: 15_000 });
  await saveButtonOf(page).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { shared?: unknown[] }).shared ?? []))
    .toEqual([{ name: expect.stringMatching(FILE_NAME), type: expect.stringMatching(/^video\/(mp4|webm)$/), size: expect.any(Number) }]);
  const [file] = await page.evaluate(() => (window as unknown as { shared: Array<{ size: number }> }).shared);
  expect(file.size).toBeGreaterThan(0);
  await expect(saveButtonOf(page)).toBeEnabled(); // and it can be pressed again
});

test('[REQ-RAC-12] with the switch off the race starts at once and there is no save button', async ({ page }) => {
  await skipUnlessRecordable(page);
  await expect(toggleOf(page)).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'はしらせる' }).click();
  await page.waitForFunction(() => window.__mr?.racePhase !== undefined);
  expect(await phaseOf(page)).toBe('running');
  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
  await expect(saveButtonOf(page)).toHaveCount(0);
});
