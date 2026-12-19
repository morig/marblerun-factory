import { expect, test, type Locator, type Page } from './fixtures';
import type { AppContext } from '../src/app/router';
import type { EditorController } from '../src/editor/controller';
import type { EditorStore } from '../src/editor/store';
import type { Part } from '../src/model/types';
import { handlePositions, type HandleId } from '../src/render/handles';
import { explorableBounds, visibleSize, type CameraView } from '../src/render/view';
import { audioStats, hasWebAudio, installAudioSpy } from './audioSpy';

/** What the e2e build puts on window.__mr (src/app/debug.ts). */
type Mr = { store: EditorStore; editor: EditorController; ctx: AppContext };
type Point = { x: number; y: number };

let courseId = '';

test.beforeEach(async ({ page }) => {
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
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await expect(page).toHaveURL(/#\/edit\//);
  courseId = decodeURIComponent(new URL(page.url()).hash.slice('#/edit/'.length));
  await page.waitForFunction(() => window.__mr?.editor !== undefined);
});

async function canvasBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  return (await page.locator('canvas').boundingBox())!;
}

async function center(locator: Locator): Promise<Point> {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A world point (u) as a page point (CSS px). */
async function worldPoint(page: Page, x: number, y: number): Promise<Point> {
  const box = await canvasBox(page);
  const s = await page.evaluate(([x, y]) => (window.__mr as unknown as Mr).editor.worldToScreen({ x, y }), [x, y]);
  return { x: box.x + s.x, y: box.y + s.y };
}

async function dragTo(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

async function tap(page: Page, at: Point): Promise<void> {
  await page.mouse.click(at.x, at.y);
}

async function parts(page: Page): Promise<Part[]> {
  return page.evaluate(() => (window.__mr as unknown as Mr).store.course.parts);
}

async function shapes(page: Page): Promise<Part[]> {
  return (await parts(page)).filter((p) => p.kind === 'shape');
}

async function partById(page: Page, id: string): Promise<Part | undefined> {
  return (await parts(page)).find((p) => p.id === id);
}

async function view(page: Page): Promise<CameraView> {
  return page.evaluate(() => (window.__mr as unknown as Mr).editor.view);
}

/** Drags a tile of a tab onto the world point (x, y) and returns the id of the part it added. */
async function place(page: Page, tab: string, tile: string, x: number, y: number): Promise<string> {
  await page.getByRole('tab', { name: tab }).click();
  const before = new Set((await parts(page)).map((p) => p.id));
  await dragTo(page, await center(page.getByTestId(`tile-${tile}`)), await worldPoint(page, x, y));
  const added = (await parts(page)).filter((p) => !before.has(p.id));
  expect(added).toHaveLength(1);
  return added[0].id;
}

/** Where a selection handle of a part is drawn, as a page point. */
async function handleAt(page: Page, id: string, handle: HandleId): Promise<Point> {
  const box = await canvasBox(page);
  const part = (await partById(page, id))!;
  const at = handlePositions(part, await view(page), { width: box.width, height: box.height })[handle];
  return { x: box.x + at.x, y: box.y + at.y };
}

/** The right edge of the visible world (u). */
async function rightEdge(page: Page): Promise<number> {
  const box = await canvasBox(page);
  const v = await view(page);
  return v.cx + visibleSize({ width: box.width, height: box.height }, v.zoom).w / 2;
}

async function explorableMaxX(page: Page): Promise<number> {
  return explorableBounds(await page.evaluate(() => (window.__mr as unknown as Mr).store.course)).maxX;
}

/** Drags empty space (the row y = 15u, where nothing is placed in these tests) to the left, several times. */
async function scrollLeft(page: Page, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    const box = await canvasBox(page);
    const row = await worldPoint(page, 0, 15);
    const from = { x: box.x + box.width * 0.7, y: row.y };
    await dragTo(page, from, { x: from.x - 250, y: from.y });
  }
}

test('[REQ-EDT-01] the top row shows back, the course number, undo and run, above the canvas', async ({ page }) => {
  const canvas = (await page.locator('canvas').boundingBox())!;
  const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const n of ['もどる', 'もどす', 'はしらせる']) {
    const b = (await page.getByRole('button', { name: n }).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(canvas.y + 1);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
    boxes[n] = b;
  }
  const number = (await page.getByTestId('course-number').boundingBox())!;
  expect(number.y + number.height).toBeLessThanOrEqual(canvas.y + 1);
  // one row: back at the left end, then the number and undo, and run at the right end
  expect(boxes['もどる'].x).toBeLessThan(number.x);
  expect(number.x).toBeLessThan(boxes['もどす'].x);
  expect(boxes['もどす'].x).toBeLessThan(boxes['はしらせる'].x);
  await expect(page.getByTestId('course-number')).toHaveText('1');
});

test('[REQ-EDT-02] each tray tab shows its parts, in the tray under the canvas', async ({ page }) => {
  await page.getByRole('tab', { name: 'うごく' }).click();
  const canvas = (await page.locator('canvas').boundingBox())!;
  for (const t of ['rect', 'circle', 'triangle', 'nail']) {
    await expect(page.getByTestId(`tile-${t}`)).toBeVisible();
    const tile = (await page.getByTestId(`tile-${t}`).boundingBox())!;
    expect(tile.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1);
    expect(tile.x + tile.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1); // the row of tiles fits the screen width
  }
  const tab = (await page.getByRole('tab', { name: 'うごく' }).boundingBox())!;
  expect(tab.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1);
  await page.getByRole('tab', { name: 'ちから' }).click();
  for (const t of ['spring', 'cannon', 'fan']) await expect(page.getByTestId(`tile-${t}`)).toBeVisible();
});

test('[REQ-EDT-02][REQ-PRT-01] dragging a tile onto the course adds a part of that group', async ({ page }) => {
  await page.getByRole('tab', { name: 'うごく' }).click();
  await dragTo(page, await center(page.getByTestId('tile-rect')), await worldPoint(page, 80, 8));
  const added = await shapes(page);
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ kind: 'shape', shape: 'rect', mobility: 'free' });
});

test('[REQ-EDT-02] tapping a tab while a tile is being dragged changes nothing, and the drag still places its part', async ({ page }) => {
  await page.getByRole('tab', { name: 'うごく' }).click();
  const from = await center(page.getByTestId('tile-rect'));
  const to = await worldPoint(page, 80, 8);
  // One finger drags the tile: touch PointerEvents dispatched in the page, so the mouse is free to be the second
  // finger. A synthetic pointer cannot be captured, so its later events go to the tile, as a capture would send them.
  const touch = (type: string, at: Point, target: 'child' | 'tile') =>
    page.evaluate(
      ([type, at, target]) => {
        const tile = document.querySelector('[data-testid="tile-rect"]')!;
        const el = target === 'child' ? tile.firstElementChild! : tile;
        el.dispatchEvent(new PointerEvent(type, {
          pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0,
          clientX: at.x, clientY: at.y, bubbles: true, cancelable: true,
        }));
      },
      [type, at, target] as const,
    );
  await touch('pointerdown', from, 'child');
  await touch('pointermove', to, 'tile');

  // A second finger taps another tab: the tray stays as it is, so the dragged tile stays in the document.
  await page.getByRole('tab', { name: 'ちから' }).click();
  await expect(page.getByRole('tab', { name: 'うごく' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tile-rect')).toBeVisible();

  await touch('pointerup', to, 'tile');
  const added = await shapes(page);
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ shape: 'rect', mobility: 'free' });
  // Tabs work again once the drag is over.
  await page.getByRole('tab', { name: 'ちから' }).click();
  await expect(page.getByTestId('tile-spring')).toBeVisible();
});

test('[REQ-EDT-03][REQ-PRT-11] tap selects, drag moves, corner resizes, rotate turns, trash deletes', async ({ page }) => {
  const id = await place(page, 'うごかない', 'rect', 80, 8);
  const selection = () => page.evaluate(() => (window.__mr as unknown as Mr).store.selection);

  // Tap: empty space clears the selection, the part selects it.
  await tap(page, await worldPoint(page, 80, 14));
  expect(await selection()).toBeNull();
  await tap(page, await worldPoint(page, 80, 8));
  expect(await selection()).toEqual({ kind: 'part', partId: id });

  // Drag the part: it moves.
  await dragTo(page, await worldPoint(page, 80, 8), await worldPoint(page, 83, 9));
  let p = (await partById(page, id))!;
  expect(p.x).toBeCloseTo(83, 1);
  expect(p.y).toBeCloseTo(9, 1);

  // Drag the se corner to the lower right: w and h both grow.
  const before = p;
  const se = await handleAt(page, id, 'se');
  await dragTo(page, se, { x: se.x + 40, y: se.y + 30 });
  p = (await partById(page, id))!;
  expect(p.w).toBeGreaterThan(before.w);
  expect(p.h).toBeGreaterThan(before.h);

  // Drag ↻ along an arc around the centre, an eighth of a turn clockwise.
  const c = await worldPoint(page, p.x, p.y);
  const r = await handleAt(page, id, 'rotate');
  const radius = Math.hypot(r.x - c.x, r.y - c.y);
  const start = Math.atan2(r.y - c.y, r.x - c.x);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const a = start + (Math.PI / 4) * (i / 10);
    await page.mouse.move(c.x + Math.cos(a) * radius, c.y + Math.sin(a) * radius);
  }
  await page.mouse.up();
  p = (await partById(page, id))!;
  expect(p.angle).not.toBe(0);
  expect(p.angle).toBeCloseTo(Math.PI / 4, 1);

  // Tap 🗑: the part is gone.
  await tap(page, await handleAt(page, id, 'trash'));
  expect(await partById(page, id)).toBeUndefined();
});

test('[REQ-EDT-03] a part at the right edge of a portrait screen can still be rotated and deleted: ↻ and 🗑 are pulled onto the screen', async ({ page }) => {
  const id = await place(page, 'うごかない', 'rect', (await rightEdge(page)) - 1, 8);
  await tap(page, await worldPoint(page, (await partById(page, id))!.x, 8));
  const box = await canvasBox(page);
  for (const handle of ['rotate', 'trash'] as const) {
    const at = await handleAt(page, id, handle);
    expect(at.x).toBeLessThanOrEqual(box.x + box.width - 1);
    expect(at.x).toBeGreaterThanOrEqual(box.x + 1);
  }
  await tap(page, await handleAt(page, id, 'trash'));
  expect(await partById(page, id)).toBeUndefined();
});

test('[AG-01][REQ-EDT-03][REQ-PRT-04] a plank nailed at its centre can be selected, moved and deleted at the opening zoom, and its nail moved: tap the plank, tap the nail, drag', async ({ page }) => {
  expect((await view(page)).zoom).toBeLessThan(0.7); // the opening view (about 13u across a portrait screen): a default plank is a thumb wide
  const id = await place(page, 'うごく', 'rect', 80, 10);
  const selection = () => page.evaluate(() => (window.__mr as unknown as Mr).store.selection);
  const nails = async () => ((await partById(page, id)) as Extract<Part, { kind: 'shape' }>).nails;

  // Nail it at its centre (the nail tile dropped on the plank).
  await dragTo(page, await center(page.getByTestId('tile-nail')), await worldPoint(page, 80, 10));
  expect(await nails()).toHaveLength(1);
  expect(await selection()).toBeNull();

  // Not selected: a drag that starts on the nail moves the plank (and the nail with it) instead of pulling the nail out.
  await dragTo(page, await worldPoint(page, 80, 10), await worldPoint(page, 82, 10));
  let p = (await partById(page, id))!;
  expect(p.x).toBeCloseTo(82, 1);
  expect(await nails()).toHaveLength(1);

  // Tap the plank on its nail: the plank is selected. Tap the nail again: now the nail is.
  await tap(page, await worldPoint(page, 82, 10));
  expect(await selection()).toEqual({ kind: 'part', partId: id });
  await tap(page, await worldPoint(page, 82, 10));
  expect(await selection()).toEqual({ kind: 'nail', partId: id, index: 0 });

  // With the nail selected, a drag moves the nail along the plank, and the plank stays.
  await dragTo(page, await worldPoint(page, 82, 10), await worldPoint(page, 82.6, 10));
  p = (await partById(page, id))!;
  expect(p.x).toBeCloseTo(82, 1);
  expect((await nails())[0].x).toBeCloseTo(0.6, 1);

  // Tap empty space, tap the plank, and delete it with the trash.
  await tap(page, await worldPoint(page, 80, 14));
  expect(await selection()).toBeNull();
  await tap(page, await worldPoint(page, 81.5, 10));
  expect(await selection()).toEqual({ kind: 'part', partId: id });
  await tap(page, await handleAt(page, id, 'trash'));
  expect(await partById(page, id)).toBeUndefined();
});

test('[REQ-EDT-04] undo reverts the last change', async ({ page }) => {
  const undo = page.getByRole('button', { name: 'もどす' });
  await expect(undo).toBeDisabled();
  await place(page, 'うごかない', 'rect', 80, 8);
  expect(await shapes(page)).toHaveLength(1);
  await undo.click();
  expect(await shapes(page)).toHaveLength(0);
  await expect(undo).toBeDisabled();
});

test('[REQ-EDT-05][REQ-EDT-08][AG-02] a free part placed in mid-air stays put and gets a warning ghost', async ({ page }, testInfo) => {
  const id = await place(page, 'うごく', 'rect', 80, 8);
  const placed = (await partById(page, id))!;
  expect(placed.x).toBeCloseTo(80, 1);
  expect(placed.y).toBeCloseTo(8, 1);
  await page.waitForTimeout(1000);
  expect(await partById(page, id)).toEqual(placed);
  const ghosts = await page.evaluate(() => (window.__mr as unknown as Mr).store.ghosts);
  expect(ghosts).toHaveLength(1);
  expect(ghosts[0].partId).toBe(id);
  // The ⚠ on the canvas is checked by eye (Step 5 of the task).
  await page.screenshot({ path: testInfo.outputPath('ghost.png') });
});

test('[REQ-CRS-02] the view scrolls one screen beyond the parts but no further, and the area grows when a part is placed near its edge', async ({ page }) => {
  // A new course's explorable area is about as wide as the first view, so first give it room to scroll sideways.
  await place(page, 'うごかない', 'rect', 86, 6);
  await scrollLeft(page, 6);
  const firstEdge = await rightEdge(page);
  expect(firstEdge).toBeCloseTo(await explorableMaxX(page), 3);

  // A part near the right edge widens the area: the same drags now go further.
  await place(page, 'うごかない', 'rect', firstEdge - 3, 6);
  await scrollLeft(page, 6);
  const secondEdge = await rightEdge(page);
  expect(secondEdge).toBeCloseTo(await explorableMaxX(page), 3);
  expect(secondEdge).toBeGreaterThan(firstEdge + 1);
});

test('[REQ-CRS-01] scrolling empty space moves the view horizontally and vertically', async ({ page }) => {
  // Room to scroll sideways (see the test above).
  await place(page, 'うごかない', 'rect', 86, 6);
  const before = await view(page);
  const box = await canvasBox(page);
  const from = { x: box.x + box.width / 2, y: (await worldPoint(page, 0, 15)).y };
  await dragTo(page, from, { x: from.x - 120, y: from.y - 80 });
  const after = await view(page);
  // The content follows the finger: dragging up and left shows what lies down and to the right.
  expect(after.cx).toBeGreaterThan(before.cx);
  expect(after.cy).toBeGreaterThan(before.cy);
});

test('[REQ-CRS-04] edits survive a reload, and are saved at once when the app is hidden', async ({ page }) => {
  const id = await place(page, 'うごかない', 'rect', 80, 8);
  const saved = await page.evaluate(async (courseId) => {
    const { ctx } = window.__mr as unknown as Mr;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the flush start its write
    const course = await ctx.repo.get(courseId);
    return course?.parts.map((p) => p.id) ?? [];
  }, courseId);
  expect(saved).toContain(id);

  await page.reload();
  await page.waitForFunction(() => window.__mr?.store !== undefined);
  expect((await parts(page)).map((p) => p.id)).toContain(id);
});

test('[REQ-RAC-10] tapping はしらせる makes the audio context and starts it', async ({ page }) => {
  test.skip(!(await hasWebAudio(page)), 'this browser has no Web Audio');
  await installAudioSpy(page);
  await page.reload();
  await page.waitForFunction(() => window.__mr?.editor !== undefined);
  expect(await audioStats(page)).toMatchObject({ created: 0, resumed: 0, state: null }); // nothing before a tap
  await page.getByRole('button', { name: 'はしらせる' }).click();
  await expect(page).toHaveURL(/#\/race\//);
  await expect.poll(async () => (await audioStats(page)).state).toBe('running');
  expect(await audioStats(page)).toMatchObject({ created: 1, resumed: 1 });
});
