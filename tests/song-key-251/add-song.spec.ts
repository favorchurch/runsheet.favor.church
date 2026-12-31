import { expect, test, type Locator, type Page } from 'playwright/test';

/**
 * Issue 251, add-song: an activity with no song shows Add song on the right of its start-time line. It takes no height,
 * so no row changes height whether it is shown or not, and it does not cover the start time. Run with
 * tests/song-key-251/playwright.config.ts.
 */

const TABLE = '/dev/v3/S251-table';
const VIEWER = '/dev/v3/R301-view-only-person-table';
const ROWS = 'tbody tr';
const PIN = { name: 'Pin the Activity column' };

/** The first activity with no song: its Add song button is the one under test. */
const songless = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).first();
const titleOf = (row: Locator) => row.locator('th').first();
const opacity = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);
const heights = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
/** The boxes of the start-time text, its pencil and day tag: each fragment of the line, not the full-width block. */
const timeBoxes = (row: Locator) =>
  row.locator('.tc-act-time').evaluateAll((els) =>
    els.flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
    }),
  );
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

async function openTable(page: Page) {
  await page.goto(TABLE, { timeout: 240_000 });
  await songless(page).waitFor({ timeout: 240_000 });
  await page.mouse.move(1, 1);
}

for (const width of [390, 1440]) {
  test.describe(`Add song at ${width}px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : 900 } });

    test('no row changes height whether the button is shown or display: none', async ({ page }) => {
      await openTable(page);
      const shown = await heights(page);
      await page.locator('.v3-bk-song-add').evaluateAll((els) => els.forEach((el) => ((el as HTMLElement).style.display = 'none')));
      const hidden = await heights(page);
      await page.locator('.v3-bk-song-add').evaluateAll((els) => els.forEach((el) => ((el as HTMLElement).style.display = '')));
      expect(shown.length).toBeGreaterThan(1);
      expect(hidden).toEqual(shown);
    });

    test('the button does not overlap the start-time text, nor the title box below it', async ({ page }) => {
      await openTable(page);
      const rows = page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') });
      const count = await rows.count();
      for (let i = 0; i < count; i += 1) {
        const row = rows.nth(i);
        const add = row.locator('.v3-bk-song-add');
        const box = (await add.boundingBox())!;
        for (const time of await timeBoxes(row)) expect(overlaps(box, time), `row ${i} time box`).toBe(false);
        const title = (await row.locator('textarea').first().boundingBox())!;
        expect(box.y + box.height, `row ${i} button bottom`).toBeLessThanOrEqual(title.y + 0.5);
      }
    });

    test('the overlap holds with the Activity column unpinned', async ({ page }) => {
      await openTable(page);
      await page.getByRole('button', PIN).click();
      await expect(page.locator('.v3-bk-grid[data-free]')).toHaveCount(1);
      const row = songless(page);
      const box = (await row.locator('.v3-bk-song-add').boundingBox())!;
      for (const time of await timeBoxes(row)) expect(overlaps(box, time)).toBe(false);
      const shown = await heights(page);
      await page.locator('.v3-bk-song-add').evaluateAll((els) => els.forEach((el) => ((el as HTMLElement).style.display = 'none')));
      expect(await heights(page)).toEqual(shown);
    });

    test('hover and selection show it, and move no row', async ({ page }) => {
      await openTable(page);
      const row = songless(page);
      const add = row.locator('.v3-bk-song-add');
      const before = await heights(page);
      expect(await opacity(add)).toBe('0');

      await row.hover();
      expect(await opacity(add)).toBe('1');
      expect(await heights(page)).toEqual(before);

      await page.mouse.move(1, 1);
      await titleOf(row).click({ position: { x: 4, y: 4 } });
      await expect(titleOf(row)).toHaveAttribute('data-selected', '');
      expect(await opacity(add)).toBe('1');
      expect(await heights(page)).toEqual(before);
    });
  });
}

test.describe('Add song keys and look', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Tab from the selected title reaches Add song; Enter opens the picker with the search ready; Escape hands back', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await expect(add).toBeFocused();

    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /^Song, / });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByPlaceholder('Search by title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
  });

  test('Shift+Tab goes back to the title, and the arrows move the selection from Add song', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(titleOf(row)).toBeFocused();

    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    await expect(titleOf(row.locator('xpath=following-sibling::tr[1]'))).toHaveAttribute('data-selected', '');
  });

  test('a focused Add song has a visible ring, and a pointer cursor with a mouse', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    await row.hover();
    await expect(add).toHaveCSS('cursor', 'pointer');
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Tab');
    await expect(add).toBeFocused();
    await expect(add).toHaveCSS('outline-style', 'solid');
    await expect(add).toHaveCSS('outline-width', '2px');
  });

  test('a viewer has no Add song', async ({ page }) => {
    await page.goto(VIEWER, { timeout: 240_000 });
    await page.locator(ROWS).first().waitFor({ timeout: 240_000 });
    await expect(page.locator('.v3-bk-song-add')).toHaveCount(0);
  });
});

test.describe('Add song on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('a 44px target that reaches down from the top of the cell, on the selected row only', async ({ page }) => {
    await openTable(page);
    const row = songless(page);
    const add = row.locator('.v3-bk-song-add');
    const other = page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).nth(1);
    await expect(add).toHaveCSS('opacity', '0');
    await titleOf(row).tap({ position: { x: 4, y: 4 } });
    await expect(add).toHaveCSS('opacity', '1');
    await expect(other.locator('.v3-bk-song-add')).toHaveCSS('opacity', '0');

    const box = (await add.boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y).toBeGreaterThanOrEqual(rowBox.y);

    const withSong = page.locator(ROWS).filter({ has: page.locator('button.v3-bk-song .v3-bk-song-t') }).first();
    expect((await withSong.locator('button.v3-bk-song').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});
