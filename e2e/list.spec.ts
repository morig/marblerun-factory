import { expect, test } from '@playwright/test';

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

test('[REQ-ENV-02] portrait shows the rotate overlay', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('よこに してね')).toBeVisible();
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
