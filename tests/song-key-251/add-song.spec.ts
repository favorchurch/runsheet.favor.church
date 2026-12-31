import { expect, test, type Locator, type Page } from 'playwright/test';

/**
 * Issue 251, add-song: Add song sits on the right of its activity's start-time line, out of the flow, so no row changes
 * height. Where it is shown it covers neither the start time, nor the pencil or day tag beside it, nor the drag grip, nor
 * the title box below. On a phone, and at large text, it is not shown where there is no room. The first activity of the
 * S251 table has the prep pencil and its day tag. Run with tests/song-key-251/playwright.config.ts.
 */

const TABLE = '/dev/v3/S251-table';
const VIEWER = '/dev/v3/R301-view-only-person-table';
const ROWS = 'tbody tr';
const PIN = { name: 'Pin the Activity column' };
const WIDTHS = [340, 360, 390, 820, 1440] as const;
const PHONES = [340, 360, 390] as const;
const LONG = 'Glass River Hymn';

type Box = { x: number; y: number; width: number; height: number };

/** The first activity with no song: its Add song button is the one under test. */
const songless = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') }).first();
const songlessRows = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.v3-bk-song-add') });
/** The row whose start time has the prep pencil and its day tag. */
const pencilRow = (page: Page) => page.locator(ROWS).filter({ has: page.locator('.tc-act-time .v3-prep-pencil-tbl') }).first();
const titleOf = (row: Locator) => row.locator('th').first();
const opacity = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);
const displayOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).display);
const heights = (page: Page) => page.locator(ROWS).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
/** The boxes of the start-time text, its pencil and day tag: each fragment of the line, not the full-width block. */
const timeBoxes = (row: Locator): Promise<Box[]> =>
  row.locator('.tc-act-time').evaluateAll((els) =>
    els.flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
    }),
  );
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const setDisplay = (page: Page, value: string) =>
  page.locator('.v3-bk-song-add').evaluateAll((els, v) => els.forEach((el) => ((el as HTMLElement).style.display = v)), value);

async function openTable(page: Page, size?: '2' | '3') {
  await page.goto(TABLE, { timeout: 240_000 });
  await songless(page).waitFor({ timeout: 240_000 });
  if (size) await page.evaluate((s) => document.documentElement.setAttribute('data-tc-size', s), size);
  await page.mouse.move(1, 1);
}

/** One row: a shown button clears the start time and its pencil and day tag, the grip and the title box below. True when shown. */
async function checkRow(row: Locator, label: string): Promise<boolean> {
  const add = row.locator('.v3-bk-song-add');
  if ((await add.count()) === 0 || (await displayOf(add)) === 'none') return false;
  const box = (await add.boundingBox())!;
  for (const time of await timeBoxes(row)) expect(overlaps(box, time), label + ' start time').toBe(false);
  const grip = row.locator('.v3-bk-grip');
  if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!), label + ' grip').toBe(false);
  const title = (await row.locator('textarea').first().boundingBox())!;
  expect(box.y + box.height, label + ' button bottom').toBeLessThanOrEqual(title.y + 0.5);
  return true;
}

/** Every songless row. Returns how many buttons were shown. */
async function expectClear(page: Page, label: string): Promise<number> {
  const rows = songlessRows(page);
  const count = await rows.count();
  expect(count, label + ' songless rows').toBeGreaterThan(0);
  let shown = 0;
  for (let i = 0; i < count; i += 1) if (await checkRow(rows.nth(i), label + ' row ' + (i + 1))) shown += 1;
  return shown;
}

for (const width of WIDTHS) {
  test.describe(`Add song at ${width}px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : 900 } });

    test('no row changes height whether the button is shown or display: none', async ({ page }) => {
      await openTable(page);
      const shown = await heights(page);
      await setDisplay(page, 'none');
      const hidden = await heights(page);
      await setDisplay(page, '');
      expect(shown.length).toBeGreaterThan(1);
      expect(hidden).toEqual(shown);
    });

    test('where shown, the button clears the start time, the grip and the title box, pinned', async ({ page }) => {
      await openTable(page);
      expect(await expectClear(page, 'pinned ' + width)).toBeGreaterThan(0);
    });

    test('where shown, the button clears the start time and the grip, unpinned', async ({ page }) => {
      await openTable(page);
      await page.getByRole('button', PIN).click();
      await expect(page.locator('.v3-bk-grid[data-free]')).toHaveCount(1);
      expect(await expectClear(page, 'unpinned ' + width)).toBeGreaterThan(0);
      const shown = await heights(page);
      await setDisplay(page, 'none');
      expect(await heights(page)).toEqual(shown);
      await setDisplay(page, '');
    });

    test(`at large text, ${width < 600 ? 'no button on a phone' : 'where shown, it clears the start time'}: ${width}px`, async ({ page }) => {
      await openTable(page, '3');
      const shown = await expectClear(page, 'large text ' + width);
      if (width < 600) expect(shown).toBe(0);
      else expect(shown).toBeGreaterThan(0);
    });

    test(`the row with the prep pencil: ${width < 600 ? 'no button on a phone' : 'where shown, it clears the pencil and the day tag'}`, async ({ page }) => {
      await openTable(page);
      const row = pencilRow(page);
      await expect(row.locator('.v3-prep-day-tag').first()).toBeVisible();
      const shown = await checkRow(row, 'pencil row ' + width);
      if (width < 600) expect(shown).toBe(false);
    });

    test(`the row with the prep pencil at large text: ${width}px`, async ({ page }) => {
      await openTable(page, '3');
      const shown = await checkRow(pencilRow(page), 'pencil row large ' + width);
      if (width < 600) expect(shown).toBe(false);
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

    test(`shows ${width <= 360 ? 'the plus alone' : width < 600 ? 'the music note with the plus' : 'the word Song with the plus'}`, async ({ page }) => {
      await openTable(page);
      const add = songless(page).locator('.v3-bk-song-add');
      const note = add.locator('.v3-bk-song-add-note');
      const word = add.locator('.v3-bk-song-add-t');
      await expect(add).toHaveAttribute('aria-label', /^Add song to /);
      if (width <= 360) {
        expect(await displayOf(note)).toBe('none');
        expect(await displayOf(word)).toBe('none');
      } else if (width < 600) {
        expect(await displayOf(note)).not.toBe('none');
        expect(await displayOf(word)).toBe('none');
      } else {
        expect(await displayOf(note)).toBe('none');
        await expect(word).toHaveText('Song');
        expect(await word.isVisible()).toBe(true);
      }
    });
  });
}

for (const width of PHONES) {
  test.describe(`Touch screen at ${width}px`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width, height: 844 } });

    test('Add song ends where the title box begins, on the selected row only, and clears the start time and the grip', async ({ page }) => {
      await openTable(page);
      const row = songless(page);
      const add = row.locator('.v3-bk-song-add');
      const other = songlessRows(page).nth(1);
      await expect(add).toHaveCSS('opacity', '0');
      await titleOf(row).tap({ position: { x: 4, y: 4 } });
      await expect(add).toHaveCSS('opacity', '1');
      await expect(other.locator('.v3-bk-song-add')).toHaveCSS('opacity', '0');

      const box = (await add.boundingBox())!;
      const rowBox = (await row.boundingBox())!;
      const title = (await row.locator('textarea').first().boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(44);
      expect(box.y).toBeGreaterThanOrEqual(rowBox.y);
      expect(box.y + box.height).toBeLessThanOrEqual(title.y + 0.5);
      for (const time of await timeBoxes(row)) expect(overlaps(box, time)).toBe(false);
      const grip = row.locator('.v3-bk-grip');
      if (await grip.count()) expect(overlaps(box, (await grip.boundingBox())!)).toBe(false);
    });

    test('a long song name flows as text: no word broken, its space before the key, and the row grows no more than the line needs', async ({ page }) => {
      await openTable(page);
      const row = page.locator(ROWS).filter({ has: page.locator('button.v3-bk-song .v3-bk-song-t', { hasText: LONG }) }).first();
      const song = row.locator('button.v3-bk-song');
      await expect(song).toContainText('Original key G');

      const text = await song.evaluate((button) => {
        const name = button.querySelector('.v3-bk-song-t') as HTMLElement;
        const key = button.querySelector('.v3-bk-song-k') as HTMLElement;
        const broken: string[] = [];
        const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          const re = /\S+/g;
          for (let m = re.exec(node.textContent ?? ''); m; m = re.exec(node.textContent ?? '')) {
            const range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            if (range.getClientRects().length !== 1) broken.push(m[0]);
          }
        }
        const rect = name.getBoundingClientRect();
        return { broken, spaceBefore: key.previousSibling?.textContent ?? '', keyText: key.textContent, nameWidth: rect.width, buttonWidth: button.getBoundingClientRect().width };
      });
      expect(text.broken).toEqual([]);
      expect(text.spaceBefore).toBe(' ');
      expect(text.keyText).toBe('Original key G');
      expect(text.nameWidth).toBeGreaterThan(text.buttonWidth * 0.5);

      const withMin = await row.evaluate((el) => el.getBoundingClientRect().height);
      const natural = await song.evaluate((el) => {
        const button = el as HTMLElement;
        button.style.minHeight = '0';
        return button.getBoundingClientRect().height;
      });
      const withoutMin = await row.evaluate((el) => el.getBoundingClientRect().height);
      await song.evaluate((el) => ((el as HTMLElement).style.minHeight = ''));
      expect(withMin - withoutMin).toBeLessThanOrEqual(Math.max(0, 44 - natural) + 0.5);
    });
  });
}

test.describe('Phone, large text, Tab', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('at 390 and large text, Tab from the selected title stays in the table', async ({ page }) => {
    await openTable(page, '3');
    const row = songless(page);
    await titleOf(row).click({ position: { x: 4, y: 4 } });
    await expect(titleOf(row)).toHaveAttribute('data-selected', '');
    await page.keyboard.press('Tab');
    const inGrid = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return { inGrid: Boolean(active?.closest('.v3-bk-grid')), cell: active?.getAttribute('data-cell') ?? null };
    });
    expect(inGrid.inGrid).toBe(true);
    expect(inGrid.cell).not.toBeNull();
  });
});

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
