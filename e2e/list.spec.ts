import { expect, test } from './fixtures';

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
});

test('[REQ-CRS-04] a new course opens and then appears in the list with its number', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await expect(page).toHaveURL(/#\/edit\//);
  await page.getByRole('button', { name: 'もどる' }).click();
  await expect(page.getByTestId('course-card')).toHaveCount(1);
  await expect(page.getByTestId('course-card')).toContainText('1');
});

test('[REQ-CRS-04] the list shows square cards, as many to a row as fit the width (at least two), filling it', async ({ page }) => {
  for (let i = 0; i < 6; i++) {
    await page.getByRole('button', { name: 'あたらしく つくる' }).click();
    await page.getByRole('button', { name: 'もどる' }).click();
  }
  const cards = page.getByTestId('course-card');
  await expect(cards).toHaveCount(6);
  const thumbs = cards.locator('.course-thumb');
  await expect(thumbs.first().locator('img')).toBeVisible();
  // [width, height, columns]: phones stay at two; a foldable opened up or a tablet gets more, each card at least 180px wide.
  const sizes = [[320, 640, 2], [393, 852, 2], [430, 932, 2], [700, 900, 3], [1000, 1300, 5]] as const;
  for (const [width, height, columns] of sizes) {
    await page.setViewportSize({ width, height });
    const boxes = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => (await thumbs.nth(i).boundingBox())!));
    const first = boxes[0];
    const row = boxes.filter((box) => Math.abs(box.y - first.y) <= 1);
    expect(row.length, `${width}px wide`).toBe(columns);
    for (const box of boxes) expect(Math.abs(box.height - box.width)).toBeLessThanOrEqual(1); // square
    const last = row[row.length - 1];
    const grid = (await page.locator('.course-grid').boundingBox())!;
    expect(Math.abs(first.x - grid.x)).toBeLessThanOrEqual(1); // the row fills the list from edge to edge
    expect(Math.abs(last.x + last.width - (grid.x + grid.width))).toBeLessThanOrEqual(1);
    expect(boxes[columns].y).toBeGreaterThan(first.y + first.height); // the next card starts the next row
    expect(Math.abs(boxes[columns].x - first.x)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 393, height: 852 });
  const a = (await thumbs.first().boundingBox())!;
  const band = (await cards.first().locator('.course-number').boundingBox())!;
  expect(band.y).toBeGreaterThanOrEqual(a.y + a.height - 1); // the number stays in a band under the picture
  const natural = await thumbs.first().locator('img').evaluate((el: HTMLImageElement) => ({ w: el.naturalWidth, h: el.naturalHeight }));
  expect(natural.w).toBe(natural.h); // and drawn square, not a tall picture cropped
});

test('[REQ-CRS-04] a course saved before revision 8 with a wide or tall thumbnail gets a square one in the list', async ({ page }) => {
  for (const [oldPrefix, w, h] of [['thumb:', 320, 180], ['thumb-tall:', 180, 320]] as const) {
    await page.getByRole('button', { name: 'あたらしく つくる' }).click();
    await page.getByRole('button', { name: 'もどる' }).click();
    await expect(page.getByTestId('course-card').locator('img').first()).toBeVisible();
    // Put it back as it was stored before revision 8: a picture of the old shape under the old key, none under the new key.
    await page.evaluate(
      ([prefix, width, height]) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('marblerun');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('kv', 'readwrite');
            const kv = tx.objectStore('kv');
            const keys = kv.getAllKeys();
            keys.onsuccess = () => {
              const canvas = document.createElement('canvas');
              canvas.width = width;
              canvas.height = height;
              for (const key of keys.result as string[]) {
                if (!key.startsWith('thumb-square:')) continue;
                kv.delete(key);
                kv.put(canvas.toDataURL('image/jpeg'), `${prefix}${key.slice('thumb-square:'.length)}`);
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      [oldPrefix, w, h] as const,
    );
    await page.reload();
    const img = page.getByTestId('course-card').locator('img').first();
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalHeight === el.naturalWidth)).toBe(true);
    await page.reload(); // and it was saved: still square, straight from storage
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalHeight === el.naturalWidth)).toBe(true);
    await page.getByRole('button', { name: 'けす' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'けす' }).click();
    await expect(page.getByTestId('course-card')).toHaveCount(0);
  }
});

test('[REQ-CRS-04] deleting a course asks for confirmation first', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await page.getByRole('button', { name: 'もどる' }).click();
  await page.getByRole('button', { name: 'けす' }).first().click();
  await expect(page.getByText('けしても いい？')).toBeVisible();
  await page.getByRole('button', { name: 'やめる' }).click();
  await expect(page.getByTestId('course-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'けす' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'けす' }).click();
  await expect(page.getByTestId('course-card')).toHaveCount(0);
});

test('[REQ-ENV-02] landscape shows the rotate overlay, and portrait does not', async ({ page }) => {
  await expect(page.getByText('スマホを たてむきに してね')).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByText('スマホを たてむきに してね')).toBeVisible();
});

test('[REQ-ENV-02] the rotate message breaks only between words, never inside one', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 400 }); // just wider than tall: the message is about as wide as the short side, so it has to wrap
  const lines = await page.getByText('スマホを たてむきに してね').evaluate((el) => {
    const node = el.firstChild as Text;
    const out: string[] = [];
    let top = Number.NaN;
    for (let i = 0; i < node.length; i++) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const charTop = Math.round(range.getBoundingClientRect().top);
      if (node.data[i] !== ' ' && charTop !== top) {
        out.push('');
        top = charTop;
      }
      out[out.length - 1] += node.data[i];
    }
    return out.map((line) => line.trim());
  });
  const words = ['スマホを', 'たてむきに', 'してね'];
  for (const line of lines) for (const word of line.split(' ')) expect(words).toContain(word);
});

test('[REQ-CRS-04] tapping a card opens that course in the editor', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await expect(page).toHaveURL(/#\/edit\//);
  const editorUrl = page.url();
  await page.getByRole('button', { name: 'もどる' }).click();
  await page.getByTestId('course-card').getByRole('button').first().click();
  await expect(page).toHaveURL(editorUrl);
  await expect(page.getByRole('button', { name: 'もどる' })).toBeVisible();
});

test('[REQ-CRS-04] a course that does not exist goes back to the list', async ({ page }) => {
  await page.goto('./#/edit/no-such-course');
  await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
  await expect(page).not.toHaveURL(/#\/edit\//);
});
