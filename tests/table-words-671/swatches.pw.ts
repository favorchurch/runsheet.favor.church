import path from 'path';
import { expect, test, type Page, type TestInfo } from 'playwright/test';

/**
 * Issue 671, R3-1 (Gold Stamped by Rico): on a phone, when the swatches of Text colour or Highlight open over the selected
 * words, the table moves on until the last line of the words is 8px above the swatches. The first line never goes under the
 * headings, nothing moves back when the swatches shut, and at the end of the table the swatches may lie on the words. The
 * words are selected and the tools tapped; every position is measured in the page.
 *
 *   pnpm exec playwright test -c tests/table-words-671/playwright.config.ts swatches
 *
 * WORDS_SHOTS names a folder for a picture before and after each move.
 */

/** The gap between the last line of the words and the swatches, in px. */
const GAP = 8;
const TOLERANCE = 1;
const SIZES = {
  390: { width: 390, height: 844 },
  820: { width: 820, height: 1180 },
} as const;
const TOOLS = ['Text colour', 'Highlight'] as const;
/** Typed on to make the cell run over more lines than the room above the swatches. */
const LONG = ' ' + 'the words of a longer cell run on across the lines of the table.'.repeat(12);

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

const table = (page: Page) => page.locator('.v3-bk-wrap');
const editor = (page: Page) => page.locator('.v3-bk-grid .ProseMirror');
const cellBar = (page: Page) => page.locator('.v3-cb');
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Format the selected words' });
const tool = (page: Page, name: string) => tools(page).getByRole('button', { name, exact: true });
const swatches = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });

/** The box of the selected words, from the top of the first line to the bottom of the last, as the page draws them. */
const words = (page: Page) =>
  page.evaluate(() => {
    const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null;
    const lines = Array.from(range?.getClientRects() ?? []).filter((box) => box.height > 0);
    return lines.length ? { top: Math.min(...lines.map((box) => box.top)), bottom: Math.max(...lines.map((box) => box.bottom)) } : null;
  });
const selectedText = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '');
const scrollTop = (page: Page) => table(page).evaluate((el) => el.scrollTop);
/** Where the table's header ends: the strip, the position bar and the column headings cover the top of the table. */
const headBottom = (page: Page) =>
  table(page).evaluate(
    (wrap) =>
      wrap.getBoundingClientRect().top +
      ['.v3-bk-strip', '.v3-bk-top', '.v3-bk-grid thead'].reduce((sum, part) => sum + (wrap.querySelector(part)?.getBoundingClientRect().height ?? 0), 0),
  );
const barTop = async (page: Page) => (await cellBar(page).boundingBox())!.y;
const swatchTop = async (page: Page, name: string) => (await swatches(page, name).boundingBox())!.y;
/** Scrolls the table by `by` px, down positive, as a finger does. */
const scrollBy = (page: Page, by: number) =>
  table(page).evaluate((el, delta) => {
    el.scrollTop += delta;
  }, by);

/**
 * The cell's words stand just above the cell bar before any tool is tapped, as the gap pictures stand them. The picture
 * places them once the bar has settled; a test first corrects any drift it finds, then checks the place.
 */
async function standAboveBar(page: Page) {
  await expect(tools(page)).toBeVisible();
  // The scene places the table once, after the cell has settled: a scroll made before that would be undone by it.
  await expect(page.locator('html[data-s671-stood]')).toBeAttached();
  for (let tries = 0; tries < 3; tries++) {
    const box = await words(page);
    const off = box ? box.bottom - ((await barTop(page)) - GAP) : 0;
    if (Math.abs(off) <= TOLERANCE) break;
    await scrollBy(page, off);
  }
  await expect
    .poll(async () => {
      const box = await words(page);
      return box ? Math.abs(box.bottom - ((await barTop(page)) - GAP)) : null;
    })
    .toBeLessThanOrEqual(TOLERANCE);
}

async function picture(page: Page, info: TestInfo, name: string) {
  const folder = process.env.WORDS_SHOTS;
  if (folder) await page.screenshot({ path: path.join(folder, `${info.project.name}-${name}.png`) });
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`at ${size} wide`, () => {
    test.use({ hasTouch: true, viewport });

    // The mc1 cell stands above the cell bar at 390 only: at 820 it sits too high in the table, so the sermon cell stands for both.
    const gapScene = size === '390' ? 'S671-phone-gap-mc1' : 'S671-phone-gap-sermon';
    const gapScenes = size === '390' ? ['S671-phone-gap-mc1', 'S671-phone-gap-sermon'] : ['S671-phone-gap-sermon'];
    for (const scene of gapScenes) {
      for (const name of TOOLS) {
        test(`${scene}: ${name} moves the selected words clear of the swatches`, async ({ page }, info) => {
          await page.goto(`/dev/v3/${scene}`);
          await standAboveBar(page);
          const text = await selectedText(page);
          const before = await scrollTop(page);
          await picture(page, info, `${scene}-${size}-before`);

          await tool(page, name).tap();
          await expect(swatches(page, name)).toBeVisible();
          const swatch = await swatchTop(page, name);
          const after = (await words(page))!;
          await picture(page, info, `${scene}-${size}-${name.replace(' ', '-')}-after`);

          // The table moved, and the last line of the words ends GAP px above the swatches.
          expect(await scrollTop(page)).toBeGreaterThan(before);
          expect(Math.abs(after.bottom - (swatch - GAP))).toBeLessThanOrEqual(TOLERANCE);
          // The first line stays clear of the headings.
          expect(after.top).toBeGreaterThanOrEqual((await headBottom(page)) - TOLERANCE);
          // The cell and its selection stay.
          await expect(editor(page)).toBeFocused();
          expect(await selectedText(page)).toBe(text);
        });
      }
    }

    test(`${gapScene}: the table moves only until the first line reaches the headings`, async ({ page }) => {
      await page.goto(`/dev/v3/${gapScene}`);
      await standAboveBar(page);
      // The cell grows to more lines than there is room above the swatches, and all of its words are selected.
      await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.v3-bk-grid .ProseMirror')!);
        range.collapse(false);
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(range);
      });
      await page.keyboard.insertText(LONG);
      await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.v3-bk-grid .ProseMirror')!);
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(range);
      });
      // The first line stands 20px under the headings; the table can move 12px before it reaches them.
      const head = await headBottom(page);
      await scrollBy(page, (await words(page))!.top - (head + 20));
      const placed = (await words(page))!;
      const before = await scrollTop(page);

      await tool(page, 'Text colour').tap();
      await expect(swatches(page, 'Text colour')).toBeVisible();
      const swatch = await swatchTop(page, 'Text colour');
      const after = (await words(page))!;

      expect(Math.abs(after.top - (head + GAP))).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs((await scrollTop(page)) - (before + (placed.top - (head + GAP))))).toBeLessThanOrEqual(TOLERANCE);
      expect(after.bottom, 'the words must still run under the swatches, or the limit did not bind').toBeGreaterThan(swatch - GAP);
    });

    test(`${gapScene}: words already clear of the swatches do not move the table`, async ({ page }) => {
      await page.goto(`/dev/v3/${gapScene}`);
      await standAboveBar(page);
      // Up the table: the words end well above the swatches.
      await scrollBy(page, (await words(page))!.top - ((await headBottom(page)) + 20));
      const text = await selectedText(page);
      const before = await scrollTop(page);

      for (const name of TOOLS) {
        await tool(page, name).tap();
        await expect(swatches(page, name)).toBeVisible();
        expect((await words(page))!.bottom).toBeLessThanOrEqual((await swatchTop(page, name)) - GAP);
        expect(await scrollTop(page)).toBe(before);
        await tool(page, name).tap();
        await expect(swatches(page, name)).toBeHidden();
      }
      await expect(editor(page)).toBeFocused();
      expect(await selectedText(page)).toBe(text);
    });

    test(`${gapScene}: the table does not move back when the swatches shut`, async ({ page }) => {
      await page.goto(`/dev/v3/${gapScene}`);
      await standAboveBar(page);
      const text = await selectedText(page);
      const before = await scrollTop(page);

      await tool(page, 'Text colour').tap();
      await expect(swatches(page, 'Text colour')).toBeVisible();
      const opened = await scrollTop(page);
      expect(opened).toBeGreaterThan(before);

      await tool(page, 'Text colour').tap();
      await expect(swatches(page, 'Text colour')).toBeHidden();
      expect(await scrollTop(page)).toBe(opened);
      await expect(editor(page)).toBeFocused();
      expect(await selectedText(page)).toBe(text);
    });
  });
}

test.describe('at 390 wide, the stamped picture at the end of the table', () => {
  test.use({ hasTouch: true, viewport: SIZES[390] });

  test('S671-phone-colour: words already clear of the swatches do not move the table, and the picture stands as stamped', async ({ page }, info) => {
    await page.goto('/dev/v3/S671-phone-colour');
    await expect(swatches(page, 'Text colour')).toBeVisible();
    await expect(tools(page)).toBeVisible();
    const box = (await words(page))!;
    const swatch = await swatchTop(page, 'Text colour');
    // Clear of the swatches, so the move takes nothing.
    expect(box.bottom).toBeLessThanOrEqual(swatch - GAP);
    const before = await scrollTop(page);
    await page.waitForTimeout(300);
    expect(await scrollTop(page)).toBe(before);
    // As the stamped picture 390-09-words-colour (gap.json): the words at 241px, the swatches at 341px.
    expect(Math.abs(box.top - 241)).toBeLessThanOrEqual(2);
    expect(Math.abs(swatch - 341)).toBeLessThanOrEqual(2);
    await picture(page, info, 'S671-phone-colour');
  });
});
