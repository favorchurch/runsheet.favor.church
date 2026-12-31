import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { LINK_PLACEHOLDER } from '../../src/v3/bulk/links/linkModel';

/**
 * Issue 671, G and H: on a phone with the keyboard up, the tools for the selected words take the place of the cell's name
 * and arrows in the cell bar. Words are selected by script, as the mouse specs do; the presses are taps, as a finger sends.
 *
 *   pnpm exec playwright test -c tests/table-words-671/playwright.config.ts phone
 */

const PHONE = { width: 390, height: 844 };
/** The on-screen keyboard of the phone pictures, in px: the cell bar sits on top of it. */
const KEYBOARD = 291;
const TABLE = '/dev/v3/S670-tabs?view=bulk';
const DETAIL = 3;
const LAST_ROW = 12;

test.use({ hasTouch: true, viewport: PHONE });

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The keyboard is up: the visual viewport is shorter than the layout viewport by its height, from the first script on.
  await page.addInitScript((keyboard: number) => {
    const view = {
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      get height() {
        return window.innerHeight - keyboard;
      },
      get width() {
        return window.innerWidth;
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => view });
  }, KEYBOARD);
});
test.afterEach(() => expect(errors).toEqual([]));

const cellAt = (page: Page, row: number, col: number) => page.locator(`.v3-bk-grid [data-cell="${row}:${col}"]`);
const editor = (page: Page) => page.locator('.v3-bk-grid .ProseMirror');
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Format the selected words' });
const tool = (page: Page, name: string) => tools(page).getByRole('button', { name, exact: true });
const cellBar = (page: Page) => page.locator('.v3-cb');

/**
 * ProseMirror looks at the selection again 20ms after its editor is focused, and writes its own back over one it has not
 * read yet. A timer queued now with the same delay fires after that look, so this returns once it has happened.
 */
const afterFocusCheck = (page: Page) => page.evaluate(() => new Promise<void>((done) => void setTimeout(done, 20)));

/** Opens the Detail cell of the last row: a tap selects it, a second tap opens it. */
async function openLastDetail(page: Page) {
  await page.goto(TABLE);
  await expect(page.locator('.v3-bk-grid tbody tr[data-row]')).toHaveCount(13);
  await cellAt(page, LAST_ROW, DETAIL).tap();
  await cellAt(page, LAST_ROW, DETAIL).tap();
  await expect(editor(page)).toBeFocused();
  await afterFocusCheck(page);
}

/** Selects the first `count` words of the open cell, and answers with their text. */
async function selectWords(page: Page, count: number): Promise<string> {
  return editor(page).evaluate((el, words) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const end = [...(text.textContent ?? '').matchAll(/\S+/g)][words - 1];
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, end.index! + end[0].length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return range.toString();
  }, count);
}

test('makes two words of the last row bold above the keyboard, without scrolling', async ({ page }) => {
  await openLastDetail(page);
  const words = await selectWords(page, 2);
  await expect(tools(page)).toBeVisible();
  // The tools take the name's place; Done stays.
  await expect(cellBar(page).getByRole('button', { name: 'Next cell' })).toHaveCount(0);
  await expect(cellBar(page).getByRole('button', { name: 'Hide keyboard' })).toBeVisible();

  const scrolled = () => page.evaluate(() => ({ x: window.scrollX, y: window.scrollY, table: document.querySelector('.v3-bk-wrap')?.scrollTop, side: document.documentElement.scrollLeft }));
  const before = await scrolled();
  await tool(page, 'Bold').tap();
  await expect(editor(page).locator('strong')).toHaveText(words);
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'true');
  // The keyboard stays up: the cell still has the focus.
  await expect(editor(page)).toBeFocused();
  expect(await scrolled()).toEqual(before);

  // The cell is in the room above the cell bar.
  const cell = await cellAt(page, LAST_ROW, DETAIL).boundingBox();
  const bar = await cellBar(page).boundingBox();
  expect(cell!.y + cell!.height).toBeLessThanOrEqual(bar!.y);
});

test('adds a link to the selected words the same way, and the cell keeps the focus', async ({ page }) => {
  await openLastDetail(page);
  await selectWords(page, 2);
  await tool(page, 'Attach link').tap();
  const field = page.getByPlaceholder(LINK_PLACEHOLDER);
  await expect(field).toBeVisible();
  await field.fill('https://example.org/eve');
  await field.press('Enter');
  // The link belongs to the cell, as in the desktop bar: its chip shows in the cell.
  await expect(cellAt(page, LAST_ROW, DETAIL).getByRole('link', { name: 'Open example.org' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollLeft)).toBe(0);
});

/**
 * The four pictures of the phone's tools, each with the keyboard up. WORDS_SHOTS names a folder for a picture of each scene.
 */
const PICTURES: Record<string, (page: Page) => Promise<void>> = {
  'S671-phone': async (page) => expect(page.getByRole('button', { name: 'Next cell' })).toBeVisible(),
  'S671-phone-words': async (page) => expect(page.locator('.v3-cb-scroll')).toBeVisible(),
  'S671-phone-colour': async (page) => expect(page.getByRole('dialog', { name: 'Text colour' })).toBeVisible(),
  'S671-phone-link': async (page) => expect(page.getByPlaceholder(LINK_PLACEHOLDER)).toBeVisible(),
};
for (const [scene, ready] of Object.entries(PICTURES)) {
  test(`the picture ${scene} stands with the keyboard up`, async ({ page }) => {
    await page.goto(`/dev/v3/${scene}`);
    await expect(page.locator('.v3-cb')).toBeVisible();
    await ready(page);
    const folder = process.env.WORDS_SHOTS;
    if (folder) await page.screenshot({ path: path.join(folder, `${test.info().project.name}-${scene}.png`) });
  });
}
