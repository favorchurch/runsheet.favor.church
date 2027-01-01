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
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

/** The keyboard is up: the visual viewport is shorter than the layout viewport by its height, from the first script on. */
const raiseKeyboard = (page: Page) =>
  page.addInitScript((keyboard: number) => {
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

test.describe('a finger on the tools', () => {
  test.beforeEach(({ page }) => raiseKeyboard(page));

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
});

/** The room between the headings and the cell bar, and how many activities stand whole in it. */
const room = (page: Page) =>
  page.evaluate(() => {
    const wrap = document.querySelector('.v3-bk-wrap')!;
    const top = wrap.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom;
    const floor = Math.min(wrap.getBoundingClientRect().bottom, document.querySelector('.v3-cb')!.getBoundingClientRect().top);
    const rows = [...wrap.querySelectorAll('tbody tr[data-row]')].map((el) => el.getBoundingClientRect());
    return { height: Math.round(floor - top), whole: rows.filter((r) => r.top >= top - 0.5 && r.bottom <= floor + 0.5).length };
  });

/** The boxes of what the foot holds. Its own box runs on to the table's end with blank padding. */
const footParts = (page: Page) =>
  page.locator('.v3-bk-foot > *').evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => ({ top: r.top, bottom: r.bottom })));

/** The table is at its end, with Add activity and the foot above the cell bar. */
async function expectAtEnd(page: Page) {
  await expect.poll(() => page.locator('.v3-bk-wrap').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
  const bar = (await cellBar(page).boundingBox())!;
  for (const part of [page.getByRole('button', { name: 'Add activity' }), page.locator('.v3-bk-foot')]) {
    const box = (await part.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 0.5);
  }
}

/** The last row stands whole under the headings and just above the cell bar, with Add activity and the foot out of view. */
async function expectLastRowAtBar(page: Page) {
  const last = page.locator(`.v3-bk-grid tbody tr[data-row="${LAST_ROW}"]`);
  const head = page.locator('.v3-bk-grid thead th').first();
  const gap = async () => (await cellBar(page).boundingBox())!.y - (await last.boundingBox().then((box) => box!.y + box!.height));
  await expect.poll(gap).toBeGreaterThanOrEqual(-0.5);
  await expect.poll(gap).toBeLessThanOrEqual(16);
  const headings = (await head.boundingBox())!;
  expect((await last.boundingBox())!.y).toBeGreaterThanOrEqual(headings.y + headings.height - 0.5);
  const bar = (await cellBar(page).boundingBox())!;
  expect((await page.getByRole('button', { name: 'Add activity' }).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y - 0.5);
  const foot = await footParts(page);
  expect(foot.length).toBeGreaterThan(0);
  expect(Math.min(...foot.map((part) => part.top))).toBeGreaterThanOrEqual(bar.y - 0.5);
}

/** The tool row: whether tools are off its right edge, and whether its soft end is drawn. */
const toolRow = (page: Page) =>
  page.locator('.v3-cb-scroll').evaluate((el) => {
    const style = getComputedStyle(el);
    const mask = style.getPropertyValue('mask-image') || style.getPropertyValue('-webkit-mask-image');
    // Soft means a fade that runs to the right edge and ends clear there.
    return { more: el.scrollLeft + el.clientWidth < el.scrollWidth - 1, soft: /^linear-gradient\((to right|90deg),.*(transparent|rgba\(0, 0, 0, 0\))( 100%)?\)$/.test(mask) };
  });
const scrollToolRow = (page: Page, to: 'start' | 'end') => page.locator('.v3-cb-scroll').evaluate((el, end) => void (el.scrollLeft = end ? el.scrollWidth : 0), to === 'end');

const selected = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '');

/** "Christmas Eve" is selected and stands between the headings and the cell bar. */
async function expectWordsInView(page: Page) {
  await expect.poll(() => selected(page)).toBe('Christmas Eve');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const words = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
        const top = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom;
        const floor = document.querySelector('.v3-cb')!.getBoundingClientRect().top;
        return words.top >= top - 0.5 && words.bottom <= floor + 0.5;
      }),
    )
    .toBe(true);
}

/**
 * The pictures of the phone's tools, each with the keyboard up, after a plain navigation: the scene itself raises the
 * keyboard, opens the cell and takes its place. WORDS_SHOTS names a folder for a picture of each scene.
 */
const PICTURES: Record<string, (page: Page) => Promise<void>> = {
  'S671-phone': async (page) => {
    await expect(page.getByRole('button', { name: 'Next cell' })).toBeVisible();
    await expectAtEnd(page);
    await expect.poll(() => room(page)).toEqual({ height: 449, whole: 2 });
  },
  'S671-phone-words': async (page) => {
    await expectWordsInView(page);
    await expectAtEnd(page);
    await expect.poll(() => room(page)).toEqual({ height: 449, whole: 2 });
    // The soft end stands before Done while tools remain to the right, and is gone at the last one.
    await expect.poll(() => toolRow(page)).toEqual({ more: true, soft: true });
    await scrollToolRow(page, 'end');
    await expect.poll(() => toolRow(page)).toEqual({ more: false, soft: false });
    await scrollToolRow(page, 'start');
    await expect.poll(() => toolRow(page)).toEqual({ more: true, soft: true });
  },
  'S671-phone-colour': async (page) => {
    const swatches = page.getByRole('dialog', { name: 'Text colour' });
    await expect(swatches).toBeVisible();
    // Short of the table's end, as the stamped 390-09-words-colour stands (swatches.pw.ts).
    const bar = (await cellBar(page).boundingBox())!;
    const add = (await page.getByRole('button', { name: 'Add activity' }).boundingBox())!;
    expect(add.y + add.height).toBeLessThanOrEqual(bar.y + 0.5);
    const foot = await footParts(page);
    expect(foot.length).toBeGreaterThan(0);
    expect(Math.max(...foot.map((part) => part.bottom))).toBeLessThanOrEqual(bar.y + 0.5);
    // The open swatches leave the words in view.
    await expectWordsInView(page);
    const words = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
    expect((await swatches.boundingBox())!.y).toBeGreaterThanOrEqual(words);
  },
  'S671-phone-link': async (page) => {
    await expect(page.getByPlaceholder(LINK_PLACEHOLDER)).toBeVisible();
    // As the stamped picture: the tools stay, with Attach link pressed.
    await expect(tool(page, 'Attach link')).toHaveAttribute('aria-pressed', 'true');
    await expectAtEnd(page);
  },
  'S671-phone-large': async (page) => {
    await expect(page.locator('html')).toHaveAttribute('data-tc-size', '3');
    await expectWordsInView(page);
    await expectLastRowAtBar(page);
    await expect.poll(() => toolRow(page)).toEqual({ more: true, soft: true });
  },
  'S671-phone-end': async (page) => {
    await expectWordsInView(page);
    await expectAtEnd(page);
    await expect.poll(() => toolRow(page)).toEqual({ more: false, soft: false });
    await expect(tool(page, 'Clear formatting')).toBeInViewport({ ratio: 0.99 });
    await expect(tool(page, 'Bold')).not.toBeInViewport({ ratio: 0.99 });
  },
};
for (const [scene, check] of Object.entries(PICTURES)) {
  test(`the picture ${scene} takes its place by itself`, async ({ page }) => {
    await page.goto(`/dev/v3/${scene}`);
    await check(page);
    // Still so once the scene has stopped moving the table.
    await page.waitForTimeout(2500);
    await check(page);
    const folder = process.env.WORDS_SHOTS;
    if (folder) await page.screenshot({ path: path.join(folder, `${test.info().project.name}-${scene}.png`) });
  });
}

test('the colour picture leaves the table where a finger puts it once the swatches are open', async ({ page }) => {
  await page.goto('/dev/v3/S671-phone-colour');
  await expect(page.getByRole('dialog', { name: 'Text colour' })).toBeVisible();
  const table = page.locator('.v3-bk-wrap');
  const moved = await table.evaluate((el) => {
    el.scrollTop -= 40;
    return el.scrollTop;
  });
  // The scene holds the table for 2s where it holds it at all.
  await page.waitForTimeout(2500);
  expect(await table.evaluate((el) => el.scrollTop)).toBe(moved);
});

test('the large picture has larger text in its cells than the plain one', async ({ page }) => {
  const size = async (scene: string) => {
    await page.goto(`/dev/v3/${scene}`);
    await expectWordsInView(page);
    return editor(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  };
  const plain = await size('S671-phone-words');
  expect(await size('S671-phone-large')).toBeGreaterThan(plain);
});
