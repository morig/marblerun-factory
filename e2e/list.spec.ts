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
