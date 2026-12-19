import { expect, test, type Page } from './fixtures';
import type { AppContext } from '../src/app/router';
import type { EditorStore } from '../src/editor/store';
import type { Course, Part } from '../src/model/types';
import type { RaceCamera } from '../src/race/camera';
import { worldToScreen } from '../src/render/view';
import type { RaceSim } from '../src/sim/raceSim';
import { audioStats, hasWebAudio, installAudioSpy } from './audioSpy';

/** What the e2e build puts on window.__mr (src/app/debug.ts). */
type Mr = { ctx: AppContext; race: RaceSim; raceCamera: RaceCamera; store: EditorStore };
type Point = { x: number; y: number };

/** A course on top of createCourse's start (80, 3): the goal marker and any extra parts. */
interface CourseSpec {
  goal: { x?: number; y: number; w: number };
  parts?: Record<string, unknown>[];
}

const floor = { id: 'floor', kind: 'shape', shape: 'rect', mobility: 'fixed', x: 80, y: 5, w: 9, h: 0.25, angle: 0, nails: [] };
const domino = { id: 'domino', kind: 'shape', shape: 'rect', mobility: 'free', x: 80, y: 4.2, w: 0.2, h: 1.2, angle: 0.3, nails: [] };

/** The goal sits 3u under the start, 9u wide: all eight marbles fall straight into it. */
const quickCourse: CourseSpec = { goal: { y: 6, w: 9 } };
/** A 9u floor 2u under the start catches the marbles, and the goal is far away: nobody finishes. */
const stuckCourse: CourseSpec = { goal: { y: 30, w: 3 }, parts: [floor] };
/**
 * The same, with a block far to the right. The race shows 2 screens at its closest, wider than the small course around the start,
 * so without it there would be nowhere to pan sideways; the block makes the course wide enough to drag around in.
 */
const wideStuckCourse: CourseSpec = {
  goal: { y: 30, w: 3 },
  parts: [floor, { id: 'far', kind: 'shape', shape: 'rect', mobility: 'fixed', x: 140, y: 5, w: 1, h: 1, angle: 0, nails: [] }],
};
/** The same, with a tilted domino standing on the floor, which falls over during the race. */
const dominoCourse: CourseSpec = { goal: { y: 30, w: 3 }, parts: [floor, domino] };

let courseId = '';
let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto('./');
  // Start every test from an empty database, then reload so the app reads it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase('marblerun');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve();
      }),
  );
  await page.reload();
  await page.waitForFunction(() => window.__mr?.ctx !== undefined);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

/** Saves a course straight into the repository and opens its race screen. */
async function openRace(page: Page, spec: CourseSpec): Promise<void> {
  courseId = await page.evaluate(async (spec) => {
    const mr = window.__mr as unknown as Mr;
    const marker = (kind: string, x: number, y: number, w: number, h: number): Record<string, unknown> => ({
      id: crypto.randomUUID(), kind, x, y, angle: 0, w, h,
    });
    const now = Date.now();
    const course = {
      schemaVersion: 1,
      id: crypto.randomUUID(),
      seq: 1,
      width: 160,
      height: 180,
      parts: [marker('start', 80, 3, 4.8, 0.8), marker('goal', spec.goal.x ?? 80, spec.goal.y, spec.goal.w, 0.6), ...(spec.parts ?? [])],
      createdAt: now,
      updatedAt: now,
    };
    await mr.ctx.repo.put(course as unknown as Course);
    return course.id;
  }, spec);
  await page.evaluate((id) => (location.hash = `#/race/${id}`), courseId);
  await page.waitForFunction(() => window.__mr?.race !== undefined && window.__mr?.raceCamera !== undefined);
}

async function savedCourse(page: Page): Promise<Course | null> {
  return page.evaluate((id) => (window.__mr as unknown as Mr).ctx.repo.get(id), courseId);
}

async function savedPart(page: Page, id: string): Promise<Part> {
  return (await savedCourse(page))!.parts.find((p) => p.id === id)!;
}

/** A world point (u) as a page point (CSS px), through the race camera as it is now. */
async function worldPoint(page: Page, at: Point): Promise<Point> {
  const box = (await page.locator('canvas').boundingBox())!;
  const view = await page.evaluate(() => (window.__mr as unknown as Mr).raceCamera.view);
  const s = worldToScreen(at, view, { width: box.width, height: box.height });
  return { x: box.x + s.x, y: box.y + s.y };
}

const cameraMode = (page: Page): Promise<string> =>
  page.evaluate(() => (window.__mr as unknown as Mr).raceCamera.mode);

test('[REQ-RAC-05][REQ-RAC-08] finished marbles appear in order, then the result shows all eight', async ({ page }) => {
  await openRace(page, quickCourse);
  await expect(page.getByTestId('finish-dot')).toHaveCount(8, { timeout: 10_000 });
  await expect(page.getByTestId('result-row')).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'もういっかい' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'なおす' })).toBeVisible();
  await expect(page.getByText('けっか')).toBeVisible();
  // The result lists the marbles in the order the dots appeared, ranked 1 to 8.
  const dotColors = await page.getByTestId('finish-dot').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.color));
  const rowColors = await page.getByTestId('result-row').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.color));
  expect(rowColors).toEqual(dotColors);
  expect(new Set(dotColors).size).toBe(8);
  for (let i = 0; i < 8; i++) {
    const row = page.getByTestId('result-row').nth(i);
    await expect(row).toHaveAttribute('data-status', 'finished');
    await expect(row).toHaveText(String(i + 1));
  }
});

test('[REQ-RAC-05] the おわり button is at the top left and the finish dots run in one row just under it', async ({ page }) => {
  await openRace(page, quickCourse);
  await expect(page.getByTestId('finish-dot')).toHaveCount(8, { timeout: 10_000 });
  const canvas = (await page.locator('canvas').boundingBox())!;
  const end = (await page.getByRole('button', { name: 'おわり' }).boundingBox())!;
  expect(end.x).toBeLessThan(canvas.x + canvas.width * 0.25);
  expect(end.y).toBeLessThan(canvas.y + canvas.height * 0.25);
  const dots = await page.getByTestId('finish-dot').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  for (const d of dots) expect(d.y + d.height).toBeLessThan(canvas.y + canvas.height * 0.25);
  // One row, in finish order, left to right, under the おわり button (8 dots do not fit beside it on a portrait screen) and inside the screen.
  for (let i = 1; i < dots.length; i++) expect(dots[i].x).toBeGreaterThan(dots[i - 1].x);
  for (const d of dots) {
    expect(d.y).toBeGreaterThanOrEqual(end.y + end.height);
    expect(d.y).toBe(dots[0].y);
    expect(d.x + d.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  }
});

test('[REQ-RAC-08][REQ-PHY-05] もういっかい restarts the race on the same course', async ({ page }) => {
  await openRace(page, quickCourse);
  await expect(page.getByTestId('result-row')).toHaveCount(8, { timeout: 10_000 });
  const url = page.url();
  await page.evaluate(() => ((window as unknown as { oldRace: unknown }).oldRace = (window.__mr as unknown as Mr).race));
  await page.getByRole('button', { name: 'もういっかい' }).click();
  await expect(page.getByTestId('finish-dot')).toHaveCount(0);
  await expect(page.getByTestId('result-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'おわり' })).toBeVisible();
  expect(page.url()).toBe(url);
  // A new simulation (new seed), published for the e2e tests again.
  expect(
    await page.evaluate(() => (window.__mr as unknown as Mr).race !== (window as unknown as { oldRace: unknown }).oldRace),
  ).toBe(true);
  await expect(page.getByTestId('finish-dot')).toHaveCount(8, { timeout: 10_000 });
  await expect(page.getByTestId('result-row')).toHaveCount(8);
});

test('[REQ-RAC-07] おわり ends the race at once and running marbles are unranked', async ({ page }) => {
  await openRace(page, stuckCourse);
  await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.locator('[data-testid=result-row][data-status=unranked]')).toHaveCount(8);
  // Unranked marbles show their colour but no rank numeral.
  await expect(page.getByTestId('result-row').first()).toHaveText('');
  await expect(page.getByTestId('finish-dot')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'もういっかい' })).toBeVisible();
});

test('[REQ-RAC-08] the result shows up by itself once every marble is out', async ({ page }) => {
  // The goal is far to the side and there is no floor: all eight fall out of the course.
  await openRace(page, { goal: { x: 140, y: 30, w: 3 } });
  await expect(page.locator('[data-testid=result-row][data-status=out]')).toHaveCount(8, { timeout: 15_000 });
  await expect(page.getByTestId('finish-dot')).toHaveCount(0);
});

test('[REQ-RAC-09] going back to edit keeps parts where they were placed', async ({ page }) => {
  await openRace(page, dominoCourse);
  const placed = await savedPart(page, 'domino');
  // The domino topples under the marbles, so the race really did move it.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const pose = (window.__mr as unknown as Mr).race.partPoses().get('domino');
        return pose ? Math.abs(pose.angle - 0.3) : 0;
      }),
    )
    .toBeGreaterThan(0.2);
  await page.getByRole('button', { name: 'おわり' }).click();
  await page.getByRole('button', { name: 'なおす' }).click();
  await expect(page).toHaveURL(new RegExp(`#/edit/${courseId}$`));
  await page.waitForFunction(() => window.__mr?.store !== undefined);
  const edited = await page.evaluate(
    () => (window.__mr as unknown as Mr).store.course.parts.find((p) => p.id === 'domino'),
  );
  expect(edited).toMatchObject({ x: placed.x, y: placed.y, angle: placed.angle });
  expect(await savedPart(page, 'domino')).toEqual(placed);
});

test('[REQ-GEN-01] tapping a part during the race does nothing to the course', async ({ page }) => {
  await openRace(page, dominoCourse);
  const before = await savedCourse(page);
  // Let the marbles settle and the camera catch up, then tap on the floor, and drag from the floor.
  await expect.poll(() => cameraMode(page)).toBe('auto');
  const onFloor = await worldPoint(page, { x: 78, y: 5 });
  await page.mouse.click(onFloor.x, onFloor.y);
  expect(await cameraMode(page)).toBe('auto'); // a tap is not even a camera move
  await expect(page.getByRole('button', { name: 'おわり' })).toBeVisible();
  const from = await worldPoint(page, { x: 78, y: 5 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 60, { steps: 8 });
  await page.mouse.up();
  // Nothing was saved (the autosave delay is 500 ms), and the editor never opened.
  await page.waitForTimeout(800);
  expect(await savedCourse(page)).toEqual(before);
  expect(await page.evaluate(() => (window.__mr as unknown as Mr).store)).toBeUndefined();
});

test('[REQ-RAC-04] dragging during the race switches the camera to manual', async ({ page }) => {
  await openRace(page, wideStuckCourse);
  await expect.poll(() => cameraMode(page)).toBe('auto');
  const before = await page.evaluate(() => (window.__mr as unknown as Mr).raceCamera.view);
  const box = (await page.locator('canvas').boundingBox())!;
  const from = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 120, from.y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => cameraMode(page)).toBe('manual');
  // The view follows the finger: dragging left moves the centre to the right.
  const after = await page.evaluate(() => (window.__mr as unknown as Mr).raceCamera.view);
  expect(after.cx).toBeGreaterThan(before.cx + 1);
});

test('[REQ-RAC-04] the camera goes back to auto a few seconds after the last touch', async ({ page }) => {
  await openRace(page, stuckCourse);
  const box = (await page.locator('canvas').boundingBox())!;
  const from = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 60, from.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => cameraMode(page)).toBe('manual');
  await expect.poll(() => cameraMode(page), { timeout: 8_000 }).toBe('auto');
});

test('[REQ-ENV-04] leaving the race mid-way stops it without errors', async ({ page }) => {
  await openRace(page, stuckCourse);
  await page.evaluate(() => (location.hash = '#/'));
  await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
  await page.waitForTimeout(400); // a few more animation frames
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('[REQ-ENV-02] the race stands still behind the スマホを たてむきに してね overlay and carries on, without a jump, when the phone is turned back', async ({ page }) => {
  // A long fall with nothing to land on: still running for the whole test.
  await openRace(page, { goal: { y: 170, w: 3 } });
  const state = () =>
    page.evaluate(() => {
      const race = (window.__mr as unknown as Mr).race;
      return { time: race.time, ys: race.marbles().map((m) => m.y), now: performance.now() };
    });
  await expect.poll(async () => (await state()).time).toBeGreaterThan(0.2); // running

  const upright = page.viewportSize()!;
  await page.setViewportSize({ width: upright.height, height: upright.width }); // the phone is turned sideways
  await expect(page.getByText('スマホを たてむきに してね')).toBeVisible();
  await page.waitForTimeout(150); // let the frame that was already on its way land
  const frozen = await state();
  await page.waitForTimeout(500);
  const still = await state();
  expect(still.time).toBe(frozen.time); // the physics did not advance...
  expect(still.ys).toEqual(frozen.ys); // ...so no marble moved

  const turnedBack = (await state()).now;
  await page.setViewportSize(upright);
  await expect(page.getByText('スマホを たてむきに してね')).toBeHidden();
  await expect.poll(async () => (await state()).time).toBeGreaterThan(frozen.time); // it runs again
  const resumed = await state();
  expect(resumed.ys[0]).toBeGreaterThan(frozen.ys[0]);
  // Time did not jump: the race advanced no more than the real time that has passed since the phone was turned back.
  expect(resumed.time - frozen.time).toBeLessThanOrEqual((resumed.now - turnedBack) / 1000 + 0.05);
});

test('[REQ-RAC-08] a race for a course that does not exist goes back to the list', async ({ page }) => {
  await page.goto('./#/race/no-such-course');
  await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
  await expect(page).not.toHaveURL(/#\/race\//);
});

test('[REQ-RAC-10] the first goal plays the fanfare once per race, and a tie at the goal adds no chimes on top of it', async ({ page }) => {
  test.skip(!(await hasWebAudio(page)), 'this browser has no Web Audio');
  const FANFARE = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  const CHIME_HIGH = 1318.5; // the second note of the chime; nothing else plays it (the chime itself is unit-tested)
  const count = (hz: number[], note: number): number => hz.filter((h) => h === note).length;
  await installAudioSpy(page);
  await page.reload();
  await page.waitForFunction(() => window.__mr?.ctx !== undefined);

  // No tap yet, so the sound is locked: eight goals make no sound.
  await openRace(page, quickCourse);
  await expect(page.getByTestId('result-row')).toHaveCount(8, { timeout: 10_000 });
  expect((await audioStats(page)).hz).toEqual([]);

  // もういっかい is a tap: it unlocks the sound, and this race is heard. Wait for the context to run, which is what a
  // real iPhone does within a moment of the tap, then check that the race has not got ahead of it.
  await page.getByRole('button', { name: 'もういっかい' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8, { timeout: 15_000 });
  let hz = (await audioStats(page)).hz;
  expect((await audioStats(page)).state).toBe('running');
  // All eight marbles fall into the goal together: one fanfare, and the seven other finishes are swallowed by it (DES-16).
  for (const note of FANFARE) expect(count(hz, note)).toBe(1);
  expect(count(hz, CHIME_HIGH)).toBe(0);

  // The next race starts from a fanfare again.
  await page.getByRole('button', { name: 'もういっかい' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8, { timeout: 15_000 });
  hz = (await audioStats(page)).hz;
  for (const note of FANFARE) expect(count(hz, note)).toBe(2);
  expect(count(hz, CHIME_HIGH)).toBe(0);
});
