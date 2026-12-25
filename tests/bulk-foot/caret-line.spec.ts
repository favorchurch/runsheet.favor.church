import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 504: the line being typed stays in view. The Detail note of the first row of the key roles table gets 30 made-up
 * lines with Shift+Enter between them, then the typed letters. After each step the caret's line must sit fully between the
 * header row and the bottom edge: the top of the bar at 900 px and up (the bar is pinned there), the bottom of the table under
 * 900 px. The caret's box is measured with a marker inserted at the caret and removed again.
 *
 *   pnpm exec playwright test -c tests/bulk-foot/playwright.config.ts caret-line
 *
 * Numbers go to .scratch/bulk-foot/caret/, one JSON file per size.
 */

const EDITOR = '/dev/v3/R301-table-key-roles-open';
const CELL = '[data-cell="0:3"]';
const LINES = 30;
const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';
const OUT = path.join(__dirname, '..', '..', '.scratch', 'bulk-foot', 'caret');
/** Screenshots for the PR (office submit copies this directory): the note right after a line break. */
const ARTIFACTS = path.join(__dirname, '..', '..', 'OFFICE_ARTIFACTS');
/** The start of the note: the document start on macOS, Ctrl+Home elsewhere. */
const NOTE_START = process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home';

const SIZES = [
  { width: 900, height: 700 },
  { width: 1280, height: 680 },
  { width: 1440, height: 780 },
  { width: 1920, height: 950 },
  { width: 820, height: 700 },
  { width: 390, height: 844 },
];

interface Box {
  top: number;
  bottom: number;
  height: number;
}

interface Scene {
  label: string;
  /** The bottom edge the caret's line must clear: the bar's top when pinned, else the table's bottom. */
  edge: number;
  pinned: boolean;
  /** The header row's bottom, from its sticky cells: the row itself scrolls away with the table. */
  head: number;
  barTop: number | null;
  barHeight: number | null;
  wrapBottom: number;
  scrollTop: number;
  /** The cell that holds the caret. */
  cell: Box | null;
  /** The caret's line: a zero-width marker inserted at the caret, measured, and removed. */
  caret: Box | null;
}

async function settle(page: Page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page, width: number, height: number, textSize?: number) {
  if (textSize !== undefined) {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [TYPE_PREFS_KEY, JSON.stringify({ v: 2, size: textSize })] as [string, string],
    );
  }
  await page.setViewportSize({ width, height });
  await page.goto(EDITOR);
  await page.locator('.v3-bk-foot').waitFor({ state: 'visible', timeout: 120_000 });
  await page.locator('.v3-ws-fab').waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

/** Opens the Detail cell of the first row and types the note; the caret ends on the empty line after the last break. */
async function typeNote(page: Page) {
  await page.locator(CELL).dblclick();
  await expect(page.locator(CELL + ' .ProseMirror')).toBeFocused({ timeout: 20_000 });
  for (let i = 0; i < LINES; i++) {
    await page.keyboard.type('line ' + i);
    await page.keyboard.press('Shift+Enter');
  }
  await settle(page);
}

async function scene(page: Page, label: string): Promise<Scene> {
  const s = await page.evaluate((): Omit<Scene, 'label' | 'edge'> => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, height: b.height };
    };
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
    const bar = document.querySelector<HTMLElement>('.v3-bk-foot');
    const sel = getSelection();
    let caret: Box | null = null;
    if (sel && sel.rangeCount && wrap.contains(sel.focusNode)) {
      const at = sel.getRangeAt(0).cloneRange();
      at.collapse(false);
      const marker = document.createElement('span');
      marker.textContent = String.fromCharCode(8203);
      at.insertNode(marker);
      caret = box(marker);
      marker.remove();
    }
    const barBox = box(bar);
    return {
      pinned: !!bar && parseFloat(getComputedStyle(bar).bottom) === 0,
      head: box(document.querySelector('.v3-bk-grid thead th'))!.bottom,
      barTop: barBox?.top ?? null,
      barHeight: barBox?.height ?? null,
      wrapBottom: box(wrap)!.bottom,
      scrollTop: wrap.scrollTop,
      cell: box(document.activeElement?.closest('td, th') ?? null),
      caret,
    };
  });
  const edge = s.pinned ? s.barTop! : s.wrapBottom;
  return { label, edge, ...s };
}

/** The caret's line is fully between the header row and the bottom edge. */
const inRoom = (s: Scene) => !!s.caret && s.caret.top >= s.head - 0.5 && s.caret.bottom <= s.edge + 0.5;

function save(name: string, data: unknown) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 1) + '\n');
}

for (const size of SIZES) {
  test(`${size.width}x${size.height}: the caret line stays between the header row and the bottom edge while the note is typed`, async ({ page }) => {
    await open(page, size.width, size.height);
    await typeNote(page);
    const newline = await scene(page, 'after a line break, nothing typed');
    if (size.width === 1280 || size.width === 820) {
      mkdirSync(ARTIFACTS, { recursive: true });
      await page.screenshot({ path: path.join(ARTIFACTS, 'caret-' + size.width + 'x' + size.height + '-after-line-break.png') });
    }

    await page.keyboard.type('last');
    await settle(page);
    const last = await scene(page, 'after the last letter');

    await page.keyboard.press(NOTE_START);
    await settle(page);
    const startBefore = await scene(page, 'at the start, before typing');
    await page.keyboard.type('x');
    await settle(page);
    const startAfter = await scene(page, 'at the start, after typing');

    for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowDown');
    await settle(page);
    const middleBefore = await scene(page, 'in the middle, before typing');
    await page.keyboard.type('x');
    await settle(page);
    const middleAfter = await scene(page, 'in the middle, after typing');

    save(size.width + 'x' + size.height, { newline, last, startBefore, startAfter, middleBefore, middleAfter });

    for (const s of [newline, last, startAfter, middleAfter]) {
      expect.soft(inRoom(s), s.label + ': the caret line is between the header and the bottom edge, ' + JSON.stringify({ caret: s.caret, head: s.head, edge: s.edge })).toBe(true);
    }
    if (inRoom(startBefore)) expect.soft(startAfter.scrollTop, 'at the start, a line already in view does not scroll').toBe(startBefore.scrollTop);
    if (inRoom(middleBefore)) expect.soft(middleAfter.scrollTop, 'in the middle, a line already in view does not scroll').toBe(middleBefore.scrollTop);
    if (size.width >= 900) {
      expect.soft(last.cell!.bottom, 'on the last line the end of the cell is 4 px above the bar').toBeLessThanOrEqual(last.edge - 4);
    }
    if (size.width === 820) expect.soft(last.scrollTop, 'scroll after the last letter, as on main').toBe(215);
    if (size.width === 390) {
      // Issue 520: the table's scroll now holds Key roles whole. Main capped their body at 46% of the window's height,
      // so the scroll is main's and what shows beyond that cap.
      const beyond = await page.evaluate(() => {
        const height = document.querySelector('.v3-kr .v3-ws-disc-b')!.getBoundingClientRect().height;
        return height - Math.min(height, window.innerHeight * 0.46);
      });
      expect.soft(beyond, 'Key roles show beyond the cap they had').toBeGreaterThan(0);
      expect.soft(Math.abs(last.scrollTop - (71 + beyond)), 'scroll after the last letter, as on main, and the Key roles beyond the cap').toBeLessThanOrEqual(1);
    }
  });
}

test('1280x680 at text size 3: the caret line is measured against the bar at its real height', async ({ page }) => {
  await open(page, 1280, 680, 3);
  await typeNote(page);
  const newline = await scene(page, 'after a line break, nothing typed');
  await page.keyboard.type('last');
  await settle(page);
  const last = await scene(page, 'after the last letter');
  save('1280x680-text-size-3', { newline, last });
  expect.soft(inRoom(newline), 'after a line break').toBe(true);
  expect.soft(inRoom(last), 'after the last letter').toBe(true);
  expect.soft(last.cell!.bottom, 'the end of the cell is 4 px above the bar').toBeLessThanOrEqual(last.edge - 4);
});

test('1280x680: typing in Duration and in the Activity title keeps that cell between the header row and the bar', async ({ page }) => {
  await open(page, 1280, 680);
  const rows = await page.locator('.v3-bk-grid tbody tr[data-row]').count();
  for (const name of ['Duration', 'Activity']) {
    const col = await page.evaluate((label) => [...document.querySelectorAll('.v3-bk-grid thead th')].findIndex((th) => (th.textContent ?? '').trim().startsWith(label)), name);
    expect(col, name + ' column').toBeGreaterThanOrEqual(0);
    await page.locator(`.v3-bk-grid [data-cell="${rows - 1}:${col}"]`).dblclick();
    await page.keyboard.type(name === 'Duration' ? '5' : ' x');
    await settle(page);
    const c = await page.evaluate(() => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
      const bar = document.querySelector<HTMLElement>('.v3-bk-foot');
      const cell = document.activeElement?.closest('td, th')?.getBoundingClientRect();
      return {
        top: cell?.top ?? NaN,
        bottom: cell?.bottom ?? NaN,
        head: document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom,
        edge: bar ? bar.getBoundingClientRect().top : wrap.getBoundingClientRect().bottom,
      };
    });
    expect.soft(c.top, name + ': the cell top is below the header row').toBeGreaterThanOrEqual(c.head - 0.5);
    expect.soft(c.bottom, name + ': the cell bottom is above the bottom edge').toBeLessThanOrEqual(c.edge + 0.5);
  }
});

test('1280x680: arrow keys inside the open note do not scroll the table', async ({ page }) => {
  await open(page, 1280, 680);
  await typeNote(page);
  const before = await scene(page, 'before the arrow keys');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await settle(page);
  const after = await scene(page, 'after three ArrowUp presses');
  save('1280x680-arrows', { before, after });
  expect(after.scrollTop, 'the scroll position after the arrow keys').toBe(before.scrollTop);
});

/** A line of text after a Shift+Enter in front of it: it wraps over several lines, so its box is taller than the caret's line. */
const TAIL = 'tail words to wrap across several lines and keep going for a while longer than one line ';

test('1280x680: a Shift+Enter in front of text that wraps over several lines leaves the table where it is while the caret line is in view', async ({ page }) => {
  await open(page, 1280, 680);
  await typeNote(page);
  await page.keyboard.type(TAIL);
  await settle(page);
  // Back to the start of the wrapped text: the caret sits before it, on a line in view.
  for (let i = 0; i < TAIL.length; i++) await page.keyboard.press('ArrowLeft');
  await settle(page);
  const before = await scene(page, 'in front of the wrapped text, before the break');
  expect(inRoom(before), 'the caret line is in view before the break').toBe(true);
  await page.keyboard.press('Shift+Enter');
  await settle(page);
  const after = await scene(page, 'after the break');
  save('1280x680-shift-enter-before-wrapped-text', { before, after });
  expect(inRoom(after), 'the new caret line is between the header and the bottom edge').toBe(true);
  expect(after.scrollTop, 'the scroll position does not change').toBe(before.scrollTop);
});

/** Touch screens: a double tap opens the Detail cell and Return adds a line (touch keyboard state, src/v3/bulk/BulkGrid.tsx). */
test.describe('on-screen keyboard (touch)', () => {
  test.use({ hasTouch: true });

  for (const size of [
    { width: 1180, height: 820 },
    { width: 1366, height: 1024 },
    { width: 820, height: 1180 },
  ]) {
    test(`${size.width}x${size.height} with touch: after a line break at the end of a 40-line note, and after a typed letter, the caret line is above the bottom edge`, async ({ page }) => {
      await open(page, size.width, size.height);
      await page.locator(CELL).tap();
      await page.waitForTimeout(120);
      await page.locator(CELL).tap();
      await expect(page.locator('.v3-bk')).toHaveAttribute('data-kb', 'true');
      await expect(page.locator(CELL + ' .ProseMirror')).toBeFocused({ timeout: 20_000 });
      for (let i = 0; i < 40; i++) {
        await page.keyboard.type('line ' + i);
        await page.keyboard.press('Enter');
      }
      await settle(page);
      const newline = await scene(page, 'after a line break at the end of the note');
      save(size.width + 'x' + size.height + '-touch-line-break', { newline });
      expect.soft(inRoom(newline), JSON.stringify({ caret: newline.caret, head: newline.head, edge: newline.edge })).toBe(true);

      await page.keyboard.type('x');
      await settle(page);
      const letter = await scene(page, 'after a typed letter');
      save(size.width + 'x' + size.height + '-touch-letter', { letter });
      expect.soft(inRoom(letter), JSON.stringify({ caret: letter.caret, head: letter.head, edge: letter.edge })).toBe(true);
    });
  }
});
