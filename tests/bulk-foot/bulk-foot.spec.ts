import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 502: the Bulk edit table fills down to a normal-height bar. Issue 507: at 900 and up the View and Aa buttons sit
 * inside that bar, at its right end, instead of floating over the rows. Measured on the fixture routes (BULK_FOOT_PORT's
 * server, see playwright.config.ts), by element boxes and text lines only:
 *
 *   pnpm exec playwright test -c tests/bulk-foot/playwright.config.ts
 *
 * At 900 and up the frame runs to the window bottom, the bar under the table is 69 px (its padding and the 44 px line of
 * Add activity are in it), and the View and Aa buttons are 44 px squares inside its right end, 12 px above the window
 * bottom. The table has no room under its last row: scrolled to the end the last row ends at the bar's top. Under 900
 * nothing changes: the numbers the phone and tablet sizes had on main are held here.
 */


const EDITOR = '/dev/v3/R301-table-key-roles-open';
const VIEWER = '/dev/v3/R301-view-only-person-table';

/** The bar's height at 900 and up: its border, the padding (--s3 top and bottom) and the 44 px line of the Add activity button. */
const BAR_PX = 69;

/** Rows as [top, height] on main (a48dcc74) at 820 and 390, not scrolled and scrolled to the end. */
const MAIN_ROWS_820_TOP: number[][] = [
  [448.78, 75], [523.78, 75], [598.78, 94.25], [693.03, 55], [748.03, 55], [803.03, 96.03], [899.06, 55],
  [954.06, 96.03], [1050.09, 115], [1165.09, 55], [1220.09, 135], [1355.09, 94.25], [1449.34, 94.25],
];
const MAIN_ROWS_820_END: number[][] = [
  [-182.22, 75], [-107.22, 75], [-32.22, 94.25], [62.03, 55], [117.03, 55], [172.03, 96.03], [268.06, 55],
  [323.06, 96.03], [419.09, 115], [534.09, 55], [589.09, 135], [724.09, 94.25], [818.34, 94.25],
];
const MAIN_ROWS_390_TOP: number[][] = [
  [613.23, 75], [688.23, 75], [763.23, 94.25], [857.48, 55], [912.48, 55], [967.48, 96.03], [1063.52, 55],
  [1118.52, 96.03], [1214.55, 115], [1329.55, 55], [1384.55, 135], [1519.55, 94.25], [1613.8, 94.25],
];
const MAIN_ROWS_390_END: number[][] = [
  [-517.77, 75], [-442.77, 75], [-367.77, 94.25], [-273.52, 55], [-218.52, 55], [-163.52, 96.03], [-67.48, 55],
  [-12.48, 96.03], [83.55, 115], [198.55, 55], [253.55, 135], [388.55, 94.25], [482.8, 94.25],
];

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
  width: number;
}

interface Measure {
  vw: number;
  vh: number;
  frame: Box | null;
  wrap: (Box & { scrollTop: number; maxScroll: number }) | null;
  head: Box | null;
  rows: Box[];
  selected: Box | null;
  bar: Box | null;
  barItems: Box[];
  buttons: { view: Box | null; aa: Box | null };
}

const OUT = path.join(__dirname, '..', '..', '.scratch', 'bulk-foot', 'measured');

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page, route: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(route);
  await page.locator('.v3-bk-foot').waitFor({ state: 'visible', timeout: 120_000 });
  await page.locator('.v3-ws-fab').waitFor({ state: 'visible' });
  // The server's HTML is visible before React takes it over. A row removed before that is drawn again by React.
  await page.waitForFunction(() => Object.keys(document.querySelector('.v3-bk-foot') ?? {}).some((key) => key.startsWith('__reactProps$')));
  await settle(page);
}

async function scrollToEnd(page: Page) {
  await page.evaluate(() => {
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
    if (wrap) wrap.scrollTop = wrap.scrollHeight;
  });
  await settle(page);
}

async function measure(page: Page, title: string): Promise<Measure> {
  const m = await page.evaluate((): Measure => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height, width: b.width };
    };
    const first = (...selectors: string[]) => {
      for (const s of selectors) {
        const el = document.querySelector(s);
        if (el) return el;
      }
      return null;
    };
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
    const bar = document.querySelector('.v3-bk-foot');
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      frame: box(document.querySelector('.v3-ws-bulk')),
      wrap: wrap ? { ...box(wrap)!, scrollTop: wrap.scrollTop, maxScroll: wrap.scrollHeight - wrap.clientHeight } : null,
      head: box(document.querySelector('.v3-bk-grid thead tr')),
      rows: [...document.querySelectorAll('.v3-bk-grid tbody tr[data-row]')].map((el) => box(el)!),
      selected: box(first('.v3-bk-grid tbody td[data-selected]', '.v3-bk-grid tbody th[data-selected]')),
      bar: box(bar),
      barItems: bar ? [...bar.children].filter((el) => getComputedStyle(el).display !== 'none').map((el) => box(el)!) : [],
      buttons: {
        view: box(first('.v3-ws-fab .v3-fab-eye', '.v3-ws-fab')),
        aa: box(first('.tc-aa', '.tc-float')),
      },
    };
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.json'), JSON.stringify(m, null, 1) + '\n');
  return m;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Two boxes share some area. Touching edges do not count. */
function overlaps(a: Box | null, b: Box | null): boolean {
  return !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The type-size preference the app boots from (src/v3/type-controls/prefs.ts). */
const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';

async function openSized(page: Page, route: string, width: number, height: number, size: number) {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [TYPE_PREFS_KEY, JSON.stringify({ v: 2, size })] as [string, string],
  );
  await open(page, route, width, height);
  // Size 0 is the default: the attribute is removed (src/v3/type-controls/useTypePrefs.ts).
  if (size === 0) await expect(page.locator('html')).not.toHaveAttribute('data-tc-size');
  else await expect(page.locator('html')).toHaveAttribute('data-tc-size', String(size));
}

/** The table's CSS zoom as set by the grid: '' at 100%, otherwise the scale as text. */
const zoomOf = (page: Page) => page.evaluate(() => document.querySelector<HTMLTableElement>('.v3-bk-grid')?.style.zoom ?? '');

/**
 * Ctrl+wheel over the table, one event at a time, until stop(zoom) holds or the zoom stops moving. A positive deltaY
 * zooms out (src/v3/bulk/zoom/zoomModel.ts: wheelScale). Issue 520: the frame starts with the header and Key roles,
 * which do not zoom, so the pointer goes to the middle of what shows of the table, above the bar.
 */
async function wheelZoom(page: Page, deltaY: number, stop: (zoom: string) => boolean): Promise<string> {
  const over = await page.evaluate(() => {
    const frame = document.querySelector('.v3-bk-wrap')!.getBoundingClientRect();
    const table = document.querySelector('.v3-bk-grid')!.getBoundingClientRect();
    const bar = document.querySelector('.v3-bk-foot')!.getBoundingClientRect();
    return { x: frame.left + frame.width / 2, top: Math.max(frame.top, table.top), bottom: Math.min(frame.bottom, table.bottom, bar.top) };
  });
  expect(over.bottom - over.top, 'some of the table shows').toBeGreaterThan(0);
  await page.mouse.move(over.x, (over.top + over.bottom) / 2);
  await page.keyboard.down('Control');
  let zoom = await zoomOf(page);
  try {
    let still = 0;
    for (let step = 0; step < 200 && !stop(zoom); step++) {
      await page.mouse.wheel(0, deltaY);
      await settle(page);
      const next = await zoomOf(page);
      still = next === zoom ? still + 1 : 0;
      zoom = next;
      if (still >= 4) break;
    }
  } finally {
    await page.keyboard.up('Control');
    await settle(page);
  }
  return zoom;
}

const ZOOM_SIZES = [
  { width: 1280, height: 680 },
  { width: 1440, height: 780 },
  { width: 900, height: 700 },
];
/** At text size 3 the hint is left out below 1440 px and shown from there. */
const TEXT_SIZE_WIDTHS = [
  { width: 900, hint: false },
  { width: 1100, hint: false },
  { width: 1200, hint: false },
  { width: 1230, hint: false },
  { width: 1439, hint: false },
  { width: 1440, hint: true },
];
const WIDE = [
  { width: 1280, height: 680, rows: 2 },
  { width: 1440, height: 780, rows: 4 },
  { width: 1920, height: 950, rows: 7 },
];
const SHORT = [
  { width: 1280, height: 680 },
  { width: 1440, height: 780 },
  { width: 1920, height: 950 },
];
const SIZES = [...WIDE.map(({ width, height }) => ({ width, height })), { width: 900, height: 700 }];

/** The window sizes the bar, View and Aa are checked at (widths are the breakpoints tokens.test.ts allows). */
const SIX = [
  { width: 900, height: 700 },
  { width: 1100, height: 700 },
  { width: 1180, height: 700 },
  { width: 1280, height: 680 },
  { width: 1440, height: 780 },
  { width: 1920, height: 950 },
];


/** A box lies inside another (touching edges count). */
function inside(a: Box | null, b: Box | null): boolean {
  return !!a && !!b && a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
}

/** The rows as they show: a row under the bar is hidden by it, so only the part above the bar's top counts. */
function visibleRows(m: Measure): Box[] {
  const top = m.bar ? m.bar.top : Infinity;
  return m.rows.map((r) => ({ ...r, bottom: Math.min(r.bottom, top) })).filter((r) => r.bottom > r.top);
}

/** Waits until no CSS animation or transition runs, so a box is measured where it rests. */
async function settleMotion(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 10_000 });
}

/** The number of text lines in the first element matching a selector (null when there is none). */
async function lineCount(page: Page, selector: string): Promise<number | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    // The lines of text: the tops of the text runs. An icon or a box beside the text does not start a line.
    const tops: number[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.height > 0 && r.width > 0) tops.push(r.top);
      }
    }
    tops.sort((a, b) => a - b);
    let lines = 0;
    let lineTop = -Infinity;
    for (const top of tops) {
      if (top - lineTop > 4) {
        lines++;
        lineTop = top;
      }
    }
    return lines;
  }, selector);
}

/** The box of a selector in the page, as the Box type. */
async function boxOf(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height, width: b.width };
  }, selector);
}

/** The window's size, read from the page. */
async function windowSize(page: Page): Promise<{ vw: number; vh: number }> {
  return page.evaluate(() => ({ vw: window.innerWidth, vh: window.innerHeight }));
}

/** The Timeline route: its View and Aa are the ones the table's message rule must not move (issue 507, A1). */
const TIMELINE = '/dev/v3/A308-timeline';

/** Where the app draws a message: inside the table's frame, beside the workspace (offline and connected), or at the update prompt's place. */
const MESSAGE_PLACES = ['workspace', 'beside the workspace', 'update prompt'] as const;
type MessagePlace = (typeof MESSAGE_PLACES)[number];

/** Draws a message where the app draws it; the update prompt gets its real text and Reload button, inside .v3-update in .v3-main. */
async function drawMessage(page: Page, where: MessagePlace) {
  await page.evaluate((place) => {
    const toast = document.createElement('div');
    toast.className = 'v3-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('data-message', place);
    if (place === 'update prompt') {
      const prompt = document.createElement('div');
      prompt.className = 'v3-update';
      toast.innerHTML = '<span>Runsheet Studio was updated. Your unsaved changes are kept. Reload.</span><button type="button" class="v3-btn">Reload</button>';
      prompt.appendChild(toast);
      document.querySelector('.v3-main')!.appendChild(prompt);
      return;
    }
    toast.innerHTML = '<span>Changes copied as text.</span>';
    if (place === 'workspace') document.querySelector('.v3-ws-bulk')!.appendChild(toast);
    else document.querySelector('.v3-ws')!.insertAdjacentElement('afterend', toast);
  }, where);
}

/** Each item shown inside the container is the top element at its centre, so a press there reaches it. Returns how many were checked and which are covered. */
async function topAtCentre(page: Page, container: string, items: string) {
  return page.evaluate(
    ([box, sel]) => {
      const frame = document.querySelector(box)?.getBoundingClientRect();
      const covered: number[] = [];
      let checked = 0;
      document.querySelectorAll<HTMLElement>(sel).forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const shown = !!frame && x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom;
        if (!shown || x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return;
        checked++;
        const hit = document.elementFromPoint(x, y);
        if (!hit || (hit !== el && !el.contains(hit))) covered.push(i);
      });
      return { checked, covered };
    },
    [container, items] as [string, string],
  );
}

test.describe('Bulk edit bar and frame at 900 and up (issues 502, 507)', () => {
  for (const size of WIDE) {
    test(`key roles table at ${size.width}x${size.height}: ${size.rows} full rows above a ${BAR_PX} px bar on the window bottom`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const m = await measure(page, `editor ${size.width}x${size.height} top`);
      const bar = m.bar!;
      expect(bar.height).toBeLessThanOrEqual(72);
      expect(bar.height).toBe(BAR_PX);
      expect(bar.bottom).toBeCloseTo(size.height, 0);
      const full = m.rows.filter((r) => r.top >= m.head!.bottom - 0.5 && r.bottom <= bar.top + 0.5).length;
      expect(full).toBeGreaterThanOrEqual(size.rows);
    });
  }

  for (const size of WIDE) {
    test(`view-only table at ${size.width}x${size.height}: a ${BAR_PX} px bar on the window bottom`, async ({ page }) => {
      await open(page, VIEWER, size.width, size.height);
      const m = await measure(page, `viewer ${size.width}x${size.height} top`);
      expect(m.bar!.height).toBe(BAR_PX);
      expect(m.bar!.bottom).toBeCloseTo(size.height, 0);
    });
  }

  for (const size of SIX) {
    for (const textSize of [0, 1, 2, 3]) {
      test(`key roles table at ${size.width}x${size.height}, text size ${textSize}: View and Aa sit in the bar's right end, 44 by 44, clear of its items and rows, and each bar text is one line`, async ({ page }) => {
        await openSized(page, EDITOR, size.width, size.height, textSize);
        for (const state of ['top', 'end'] as const) {
          if (state === 'end') await scrollToEnd(page);
          const m = await measure(page, `editor ${size.width}x${size.height} text ${textSize} ${state}`);
          const bar = m.bar!;
          expect(bar.height, state).toBe(BAR_PX);
          // The frame's bottom can sit a fraction of a pixel above the window's (0.7 px measured at 900 x 700, text size 1).
          expect(Math.abs(bar.bottom - size.height), state).toBeLessThanOrEqual(1);
          for (const [name, button] of Object.entries(m.buttons)) {
            expect(button, `${name} ${state}`).not.toBeNull();
            expect(button!.width, `${name} width, ${state}`).toBeCloseTo(44, 0);
            expect(button!.height, `${name} height, ${state}`).toBeCloseTo(44, 0);
            expect(inside(button, bar), `${name} inside the bar, ${state}`).toBe(true);
            for (const item of m.barItems) expect(overlaps(button, item), `${name} over a bar item, ${state}`).toBe(false);
            for (const row of visibleRows(m)) expect(overlaps(button, row), `${name} over a row, ${state}`).toBe(false);
          }
          expect(overlaps(m.buttons.view, m.buttons.aa), `View over Aa, ${state}`).toBe(false);
        }
        expect(await lineCount(page, '.v3-bk-end'), 'the count is one line').toBe(1);
        expect(await lineCount(page, '.v3-bk-foot .v3-btn'), 'Add activity is one line').toBe(1);
        const cut = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('.v3-bk-end')!;
          return el.scrollWidth > el.clientWidth + 0.5;
        });
        expect(cut, 'the count is not cut').toBe(false);
        const note = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('.v3-bk-note')!;
          return { display: getComputedStyle(el).display, cut: el.scrollWidth > el.clientWidth + 0.5, overflow: getComputedStyle(el).textOverflow };
        });
        // The hint is left out under 1180 px at every text size, and under 1440 px at text size 3.
        const shown = size.width >= 1180 && !(textSize === 3 && size.width < 1440);
        expect(note.display !== 'none', `the hint is ${shown ? 'shown' : 'left out'} at this width and text size`).toBe(shown);
        if (shown) {
          expect(await lineCount(page, '.v3-bk-note'), 'the hint is one line').toBe(1);
          // A hint that does not fit is shortened with an ellipsis, never wrapped into a second line.
          if (note.cut) expect(note.overflow, 'a shortened hint ends in an ellipsis').toBe('ellipsis');
        }
      });
    }
  }

  for (const size of SIX) {
    test(`view-only table at ${size.width}x${size.height}, text size 0: View and Aa sit inside the bar, 44 by 44`, async ({ page }) => {
      await openSized(page, VIEWER, size.width, size.height, 0);
      for (const state of ['top', 'end'] as const) {
        if (state === 'end') await scrollToEnd(page);
        const m = await measure(page, `viewer ${size.width}x${size.height} text 0 ${state}`);
        expect(m.bar!.height, state).toBe(BAR_PX);
        for (const [name, button] of Object.entries(m.buttons)) {
          expect(button, `${name} ${state}`).not.toBeNull();
          expect(button!.width, `${name} width, ${state}`).toBeCloseTo(44, 0);
          expect(button!.height, `${name} height, ${state}`).toBeCloseTo(44, 0);
          expect(inside(button, m.bar), `${name} inside the bar, ${state}`).toBe(true);
          for (const row of visibleRows(m)) expect(overlaps(button, row), `${name} over a row, ${state}`).toBe(false);
        }
      }
    });
  }

  for (const [label, route] of [['key roles table', EDITOR], ['view-only table', VIEWER]] as const) {
    for (const size of SIZES) {
      test(`${label} at ${size.width}x${size.height}: the bar keeps its items on one line and the buttons clear them`, async ({ page }) => {
        await open(page, route, size.width, size.height);
        const top = await measure(page, `${label} ${size.width}x${size.height} top`);
        expect(top.bar!.height).toBe(BAR_PX);
        for (const item of top.barItems) {
          expect(item.top).toBeGreaterThanOrEqual(top.bar!.top - 0.5);
          expect(item.bottom).toBeLessThanOrEqual(top.bar!.bottom + 0.5);
        }
        for (const [name, button] of Object.entries(top.buttons)) {
          expect(button, name).not.toBeNull();
          for (const item of top.barItems) expect(overlaps(button, item), `${name} over a bar item, not scrolled`).toBe(false);
        }

        await scrollToEnd(page);
        const end = await measure(page, `${label} ${size.width}x${size.height} end`);
        const last = end.rows[end.rows.length - 1];
        expect(last, 'a last row').toBeDefined();
        // Issue 507: no room under the last row. Scrolled to the end it ends at the bar's top, within 1 px.
        expect(Math.abs(last.bottom - end.bar!.top), 'the last row ends at the bar top').toBeLessThanOrEqual(1);
        for (const [name, button] of Object.entries(end.buttons)) {
          expect(button, name).not.toBeNull();
          for (const item of end.barItems) expect(overlaps(button, item), `${name} over a bar item, scrolled`).toBe(false);
          expect(overlaps(button, last), `${name} over the last row`).toBe(false);
          expect(inside(button, end.bar), `${name} inside the bar, scrolled`).toBe(true);
        }
      });
    }
  }

  for (const size of SIX) {
    test(`View menu at ${size.width}x${size.height}: opens above its button with its right edge on the button's, inside the window; Escape gives focus back`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const trigger = page.locator('.v3-ws-fab .v3-fab-btn');
      await trigger.click();
      await expect(page.locator('.v3-ws-fab .v3-pop')).toBeVisible();
      await settleMotion(page);
      const btn = (await boxOf(page, '.v3-ws-fab .v3-fab-btn'))!;
      const pop = (await boxOf(page, '.v3-ws-fab .v3-pop'))!;
      const { vw, vh } = await windowSize(page);
      expect(Math.abs(pop.right - btn.right), 'the right edges meet').toBeLessThanOrEqual(1);
      expect(pop.bottom, 'the menu is above the button').toBeLessThanOrEqual(btn.top);
      expect(pop.left, 'inside the window, left').toBeGreaterThanOrEqual(0);
      expect(pop.right, 'inside the window, right').toBeLessThanOrEqual(vw);
      expect(pop.top, 'inside the window, top').toBeGreaterThanOrEqual(0);
      expect(pop.bottom, 'inside the window, bottom').toBeLessThanOrEqual(vh);
      await page.keyboard.press('Escape');
      await expect(page.locator('.v3-ws-fab .v3-pop')).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
  }

  for (const size of SIX) {
    test(`Text sheet at ${size.width}x${size.height}: opens around the Aa button, inside the window; Escape gives focus back`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const aa = page.locator('.tc-aa');
      await aa.click();
      await expect(page.locator('.tc-float')).toHaveAttribute('data-open', '');
      await settleMotion(page);
      const sheet = (await boxOf(page, '.tc-float .tc-sheet'))!;
      const button = (await boxOf(page, '.tc-aa'))!;
      const { vw, vh } = await windowSize(page);
      expect(sheet.left, 'inside the window, left').toBeGreaterThanOrEqual(0);
      expect(sheet.right, 'inside the window, right').toBeLessThanOrEqual(vw);
      expect(sheet.top, 'inside the window, top').toBeGreaterThanOrEqual(0);
      expect(sheet.bottom, 'inside the window, bottom').toBeLessThanOrEqual(vh);
      expect(Math.abs(sheet.right - button.right), 'the sheet lines up with Aa').toBeLessThanOrEqual(16);
      expect(Math.abs(sheet.bottom - button.bottom), 'the sheet lines up with Aa').toBeLessThanOrEqual(16);
      await page.keyboard.press('Escape');
      await expect(page.locator('.tc-float')).not.toHaveAttribute('data-open');
      await expect(aa).toBeFocused();
    });
  }

  for (const size of SIX) {
    for (const where of MESSAGE_PLACES) {
      test('a message ' + where + ' at ' + size.width + 'x' + size.height + ': above the bar line, over neither View nor Aa', async ({ page }) => {
        await open(page, EDITOR, size.width, size.height);
        await drawMessage(page, where);
        await settleMotion(page);
        const sel = '.v3-toast[data-message="' + where + '"]';
        // The table view's rule reaches the message wherever it is drawn: .v3 is an ancestor of the prompt and of the table.
        await expect(page.locator('.v3:has(.v3-ws-bulk) ' + sel)).toHaveCount(1);
        if (where === 'update prompt') await expect(page.locator('.v3-update > ' + sel)).toHaveCount(1);
        const toast = (await boxOf(page, sel))!;
        const bar = (await boxOf(page, '.v3-bk-foot'))!;
        const view = (await boxOf(page, '.v3-ws-fab .v3-fab-btn'))!;
        const aa = (await boxOf(page, '.tc-aa'))!;
        expect(toast.bottom, 'the message ends above the bar').toBeLessThanOrEqual(bar.top + 0.5);
        expect(overlaps(toast, view), 'the message over View').toBe(false);
        expect(overlaps(toast, aa), 'the message over Aa').toBe(false);
      });
    }
  }

  for (const size of SIX) {
    test('with the update prompt on screen at ' + size.width + 'x' + size.height + ': every View option and every Aa control is the top element where it is pressed', async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      await drawMessage(page, 'update prompt');
      await settleMotion(page);
      await page.locator('.v3-ws-fab .v3-fab-btn').click({ timeout: 5_000 });
      await expect(page.locator('.v3-ws-fab .v3-pop')).toBeVisible();
      await settleMotion(page);
      const view = await topAtCentre(page, '.v3-ws-fab .v3-pop', '.v3-ws-fab .v3-pop .v3-opt');
      expect(view.checked, 'View options checked').toBeGreaterThan(0);
      expect(view.covered, 'View options under the message').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.v3-ws-fab .v3-pop')).toHaveCount(0);
      await page.locator('.tc-aa').click({ timeout: 5_000 });
      await expect(page.locator('.tc-float')).toHaveAttribute('data-open', '');
      await settleMotion(page);
      const aa = await topAtCentre(page, '.tc-float .tc-sheet', '.tc-float .tc-sheet button');
      expect(aa.checked, 'Aa controls checked').toBeGreaterThan(0);
      expect(aa.covered, 'Aa controls under the message').toEqual([]);
    });
  }

  test('under 900 a toast stays where it is: 60 px tab bar and 12 px above it (820x1180)', async ({ page }) => {
    await open(page, EDITOR, 820, 1180);
    await page.evaluate(() => {
      const toast = document.createElement('div');
      toast.className = 'v3-toast';
      toast.setAttribute('role', 'status');
      toast.innerHTML = '<span>Changes copied as text.</span>';
      document.querySelector('.v3-ws-bulk')!.appendChild(toast);
    });
    await settleMotion(page);
    const toast = (await boxOf(page, '.v3-ws-bulk > .v3-toast'))!;
    expect(Math.abs(1180 - 72 - toast.bottom)).toBeLessThanOrEqual(1);
  });

  test('key roles table at 1280x680: the selected cell stays fully above the bar while moving down', async ({ page }) => {
    await open(page, EDITOR, 1280, 680);
    await page.locator('.v3-bk-grid tbody tr[data-row="0"] [data-cell]').first().click({ timeout: 20_000 });
    for (let step = 0; step < 14; step++) {
      await page.keyboard.press('ArrowDown');
      await settle(page);
      const m = await measure(page, `editor 1280x680 arrow ${step + 1}`);
      const bar = m.bar!;
      const sel = m.selected!;
      expect(sel, 'a selected cell').not.toBeNull();
      expect(sel.top).toBeGreaterThanOrEqual(m.head!.bottom - 0.5);
      const space = bar.top - m.head!.bottom;
      if (sel.height <= space) expect(sel.bottom, `step ${step + 1}`).toBeLessThanOrEqual(bar.top + 0.5);
      else expect(sel.top, `step ${step + 1}, taller than the space`).toBeLessThanOrEqual(bar.top);
    }
  });

  for (const size of SHORT) {
    for (const keep of [0, 1, 2, 4]) {
      test(`short list at ${size.width}x${size.height} with ${keep} row${keep === 1 ? '' : 's'}: the ${BAR_PX} px bar stays on the window bottom and the buttons sit inside it`, async ({ page }) => {
        await open(page, EDITOR, size.width, size.height);
        await page.evaluate((count) => {
          document.querySelectorAll('.v3-bk-grid tbody tr[data-row]').forEach((row, i) => {
            if (i >= count) row.remove();
          });
        }, keep);
        await settle(page);
        const m = await measure(page, `editor ${size.width}x${size.height} ${keep} rows`);
        expect(m.rows).toHaveLength(keep);
        const bar = m.bar!;
        expect(bar.height).toBe(BAR_PX);
        expect(bar.bottom).toBeCloseTo(size.height, 0);
        for (const item of m.barItems) {
          expect(item.top).toBeGreaterThanOrEqual(bar.top - 0.5);
          expect(item.bottom).toBeLessThanOrEqual(bar.bottom + 0.5);
        }
        for (const [name, button] of Object.entries(m.buttons)) {
          expect(button, name).not.toBeNull();
          expect(inside(button, bar), `${name} inside the bar`).toBe(true);
          for (const item of m.barItems) expect(overlaps(button, item), `${name} over a bar item`).toBe(false);
        }
      });
    }
  }

  for (const size of ZOOM_SIZES) {
    test(`zoomed out to fit, at 100% and at 200%: the last row ends at the bar top and the buttons sit in the bar at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const gaps: Record<string, unknown>[] = [];
      const check = async (label: string) => {
        await scrollToEnd(page);
        const m = await measure(page, `editor ${size.width}x${size.height} zoom ${label}`);
        const last = m.rows[m.rows.length - 1];
        expect(last, `${label}: a last row`).toBeDefined();
        const zoom = await zoomOf(page);
        for (const [name, button] of Object.entries(m.buttons)) {
          expect(button, name).not.toBeNull();
          expect(overlaps(button, last), `${label}: ${name} over the last row`).toBe(false);
          for (const row of visibleRows(m)) expect(overlaps(button, row), `${label}: ${name} over a row`).toBe(false);
          expect(inside(button, m.bar), `${label}: ${name} inside the bar`).toBe(true);
        }
        expect(Math.abs(last.bottom - m.bar!.top), `${label}: the last row ends at the bar top`).toBeLessThanOrEqual(1);
        gaps.push({ label, zoom, lastBottom: round2(last.bottom), barTop: round2(m.bar!.top), viewTop: round2(m.buttons.view!.top), aaTop: round2(m.buttons.aa!.top) });
        mkdirSync(OUT, { recursive: true });
        writeFileSync(path.join(OUT, `zoom-${size.width}x${size.height}.json`), JSON.stringify(gaps, null, 1) + '\n');
      };

      const fit = await wheelZoom(page, 25, () => false);
      expect(Number(fit), 'the zoom is at fit, below 83%').toBeLessThan(0.83);
      await check('fit');

      await wheelZoom(page, -1, (z) => Number(z || 1) >= 1);
      await check('100%');

      const twoHundred = await wheelZoom(page, -25, (z) => z === '2');
      expect(twoHundred, 'the zoom reached 200%').toBe('2');
      await check('200%');
    });
  }

  test('the hint is left out at 1179 px and kept at 1180 px, at text size 0', async ({ page }) => {
    for (const width of [1179, 1180]) {
      await openSized(page, EDITOR, width, 700, 0);
      const display = await page.evaluate(() => getComputedStyle(document.querySelector('.v3-bk-note')!).display);
      if (width === 1179) expect(display, 'the hint at 1179 px').toBe('none');
      else expect(display, 'the hint at 1180 px').not.toBe('none');
    }
  });

  for (const { width, hint } of TEXT_SIZE_WIDTHS) {
    test(`text size 3 at ${width}x700: the bar stays ${BAR_PX} px, the buttons sit inside it and Add activity is not squeezed`, async ({ page }) => {
      await openSized(page, EDITOR, width, 700, 3);
      const m = await measure(page, `editor ${width}x700 text size 3`);
      const bar = m.bar!;
      expect(bar.height).toBe(BAR_PX);
      expect(bar.bottom).toBeCloseTo(700, 0);
      for (const item of m.barItems) {
        expect(item.top).toBeGreaterThanOrEqual(bar.top - 0.5);
        expect(item.bottom).toBeLessThanOrEqual(bar.bottom + 0.5);
      }
      for (const [name, button] of Object.entries(m.buttons)) {
        expect(button, name).not.toBeNull();
        expect(inside(button, bar), `${name} inside the bar`).toBe(true);
        for (const item of m.barItems) expect(overlaps(button, item), `${name} over a bar item`).toBe(false);
      }
      const addActivity = await page.evaluate(() => {
        const b = [...document.querySelectorAll<HTMLButtonElement>('.v3-bk-foot button')].find((el) => el.textContent?.includes('Add activity'));
        return b ? { scrollWidth: b.scrollWidth, clientWidth: b.clientWidth } : null;
      });
      expect(addActivity, 'the Add activity button').not.toBeNull();
      expect(addActivity!.scrollWidth, 'Add activity content fits its button').toBeLessThanOrEqual(addActivity!.clientWidth + 0.5);
      const noteDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.v3-bk-note')!).display);
      if (hint) expect(noteDisplay, 'the hint is shown at this width').not.toBe('none');
      else expect(noteDisplay, 'the hint is hidden at this width').toBe('none');
    });
  }
});

/**
 * Issue 520: Key roles show whole above the table. On a phone main capped their body at 46% of the window's height with
 * a scroll of its own; what shows beyond that cap is above the table now, and is all that moves the rows.
 */
const beyondCap = (page: Page) =>
  page.evaluate(() => {
    const height = document.querySelector('.v3-kr .v3-ws-disc-b')!.getBoundingClientRect().height;
    return height - Math.min(height, window.innerHeight * 0.46);
  });

test.describe('Bulk edit under 900 (issue 502)', () => {
  test('under 900 the frame, bar, buttons and rows keep the boxes main has, moved down only by what Key roles show beyond their old cap (820x1180 and 390x844)', async ({ page }) => {
    const sig = (m: Measure) => m.rows.map((r) => [round2(r.top), round2(r.height)]);
    await open(page, EDITOR, 820, 1180);
    const tablet = await measure(page, 'editor 820x1180 top');
    expect(tablet.frame).toMatchObject({ top: 0, bottom: 1120 });
    expect(tablet.bar!.height).toBe(207);
    expect(tablet.bar!.top).toBeCloseTo(1544, 0);
    expect(tablet.buttons.view!.top).toBeCloseTo(1064, 0);
    expect(tablet.buttons.view!.bottom).toBeCloseTo(1108, 0);
    expect(tablet.buttons.aa!.top).toBeCloseTo(1064, 0);
    expect(tablet.buttons.aa!.bottom).toBeCloseTo(1108, 0);
    expect(sig(tablet)).toEqual(MAIN_ROWS_820_TOP);
    await scrollToEnd(page);
    const tabletEnd = await measure(page, 'editor 820x1180 end');
    expect(tabletEnd.bar!.top).toBeCloseTo(913, 0);
    expect(tabletEnd.buttons.view!.top).toBeCloseTo(1064, 0);
    expect(tabletEnd.buttons.view!.bottom).toBeCloseTo(1108, 0);
    expect(sig(tabletEnd)).toEqual(MAIN_ROWS_820_END);

    await open(page, EDITOR, 390, 844);
    const phone = await measure(page, 'editor 390x844 top');
    const beyond = await beyondCap(page);
    expect(beyond, 'Key roles show beyond the cap they had').toBeGreaterThan(0);
    expect(phone.frame).toMatchObject({ top: 0, bottom: 784 });
    expect(phone.bar!.height).toBe(207);
    expect(phone.bar!.top).toBeCloseTo(1708 + beyond, 0);
    expect(phone.buttons.view!.top).toBeCloseTo(728, 0);
    expect(phone.buttons.view!.bottom).toBeCloseTo(772, 0);
    expect(phone.buttons.aa!.top).toBeCloseTo(728, 0);
    expect(phone.buttons.aa!.bottom).toBeCloseTo(772, 0);
    expect(sig(phone)).toHaveLength(MAIN_ROWS_390_TOP.length);
    sig(phone).forEach(([top, height], row) => {
      expect(height, `row ${row} height`).toBe(MAIN_ROWS_390_TOP[row][1]);
      expect(Math.abs(top - (MAIN_ROWS_390_TOP[row][0] + beyond)), `row ${row} top`).toBeLessThanOrEqual(0.02);
    });
    await scrollToEnd(page);
    const phoneEnd = await measure(page, 'editor 390x844 end');
    expect(phoneEnd.bar!.top).toBeCloseTo(577, 0);
    expect(phoneEnd.buttons.view!.top).toBeCloseTo(728, 0);
    expect(phoneEnd.buttons.view!.bottom).toBeCloseTo(772, 0);
    // The end of the scroll rounds a height with a fraction: a row within half a pixel of main's top is at it.
    expect(sig(phoneEnd)).toHaveLength(MAIN_ROWS_390_END.length);
    sig(phoneEnd).forEach(([top, height], row) => {
      expect(height, `row ${row} height at the end`).toBe(MAIN_ROWS_390_END[row][1]);
      expect(Math.abs(top - MAIN_ROWS_390_END[row][0]), `row ${row} top at the end`).toBeLessThanOrEqual(0.5);
    });
  });
});

test.describe('Messages at the Timeline and under 900 (issue 507, A1)', () => {
  test('on the Timeline a message keeps its place: 24 px from the bottom and right edges at 1440x780', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 780 });
    await page.goto(TIMELINE);
    await page.locator('.v3-ws-fab').waitFor({ state: 'visible' });
    await settle(page);
    await drawMessage(page, 'beside the workspace');
    await settleMotion(page);
    const toast = (await boxOf(page, '.v3-toast[data-message="beside the workspace"]'))!;
    expect(Math.abs(toast.bottom - (780 - 24))).toBeLessThanOrEqual(1);
    expect(Math.abs(toast.right - (1440 - 24))).toBeLessThanOrEqual(1);
  });

  test('under 900 the update prompt keeps its place above the tab bar: 72 px from the bottom (820x1180)', async ({ page }) => {
    await open(page, EDITOR, 820, 1180);
    await drawMessage(page, 'update prompt');
    await settleMotion(page);
    const toast = (await boxOf(page, '.v3-toast[data-message="update prompt"]'))!;
    expect(Math.abs(1180 - 72 - toast.bottom)).toBeLessThanOrEqual(1);
  });
});

/** The computed z-index of the first element a selector finds. */
async function zOf(page: Page, selector: string): Promise<number> {
  return page.evaluate((s) => Number(getComputedStyle(document.querySelector(s)!).zIndex), selector);
}

/** A token of the app's z scale, read from the .v3 root. */
async function zToken(page: Page, name: string): Promise<number> {
  return page.evaluate((n) => Number(getComputedStyle(document.querySelector('.v3')!).getPropertyValue(n).trim()), name);
}

/** The People and Song pickers' z-index (bulk.css, 65): the value the View and Aa controls must stay under. */
const PICKER_Z = 65;

test.describe('View and Aa against the scrim, the sheets, the pickers and the messages at 900 and up (issues 507, A2)', () => {
  for (const size of SIX) {
    test(`View and Aa at ${size.width}x${size.height}: each control lies under the scrim, the sheets and the pickers`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const scrim = await zToken(page, '--z-scrim');
      const sheet = await zToken(page, '--z-sheet');
      await page.locator('.v3-ws-fab .v3-fab-btn').click({ timeout: 5_000 });
      await expect(page.locator('.v3-ws-fab .v3-pop')).toBeVisible();
      const view = await zOf(page, '.v3-ws-fab');
      expect(view, 'View is under the scrim').toBeLessThan(scrim);
      expect(view, 'View is under the sheets').toBeLessThan(sheet);
      expect(view, 'View is under the pickers').toBeLessThan(PICKER_Z);
      await page.keyboard.press('Escape');
      await expect(page.locator('.v3-ws-fab .v3-pop')).toHaveCount(0);
      await page.locator('.tc-aa').click({ timeout: 5_000 });
      await expect(page.locator('.tc-float')).toHaveAttribute('data-open', '');
      const aa = await zOf(page, '.tc-float');
      expect(aa, 'Aa is under the scrim').toBeLessThan(scrim);
      expect(aa, 'Aa is under the sheets').toBeLessThan(sheet);
      expect(aa, 'Aa is under the pickers').toBeLessThan(PICKER_Z);
    });
  }

  for (const where of MESSAGE_PLACES) {
    test(`a message ${where} at 1280x680: one step under an open View or Aa, and back at --z-toast when each closes`, async ({ page }) => {
      await open(page, EDITOR, 1280, 680);
      await drawMessage(page, where);
      await settleMotion(page);
      const sel = `.v3-toast[data-message="${where}"]`;
      const toastZ = await zToken(page, '--z-toast');
      const fabZ = await zToken(page, '--z-fab');
      expect(await zOf(page, sel), 'before a control opens').toBe(toastZ);
      await page.locator('.v3-ws-fab .v3-fab-btn').click({ timeout: 5_000 });
      await expect(page.locator('.v3-ws-fab .v3-pop')).toBeVisible();
      expect(await zOf(page, sel), 'under an open View menu').toBe(fabZ - 1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.v3-ws-fab .v3-pop')).toHaveCount(0);
      expect(await zOf(page, sel), 'after View closes').toBe(toastZ);
      await page.locator('.tc-aa').click({ timeout: 5_000 });
      await expect(page.locator('.tc-float')).toHaveAttribute('data-open', '');
      expect(await zOf(page, sel), 'under an open Aa sheet').toBe(fabZ - 1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.tc-float')).not.toHaveAttribute('data-open');
      expect(await zOf(page, sel), 'after Aa closes').toBe(toastZ);
    });
  }

  test('the People picker at 1280x680: it lies above View and Aa, and it closes when View opens from the keyboard', async ({ page }) => {
    await open(page, EDITOR, 1280, 680);
    const picker = page.locator('.v3-bk-people');
    // One click selects the cell, a double click opens the picker.
    await page.locator('.v3-bk-ppl').first().dblclick({ timeout: 5_000 });
    await expect(picker).toBeVisible();
    expect(await zOf(page, '.v3-bk-people'), 'the picker z-index').toBe(PICKER_Z);
    expect(await zOf(page, '.v3-ws-fab'), 'View under the picker').toBeLessThan(PICKER_Z);
    expect(await zOf(page, '.tc-float'), 'Aa under the picker').toBeLessThan(PICKER_Z);
    // Focus goes to View by script, not by a pointer press: Tab from inside the picker stays in the picker.
    await page.locator('.v3-ws-fab .v3-fab-btn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.v3-ws-fab .v3-pop')).toBeVisible();
    await expect(picker, 'the picker and the View menu are never open together').toHaveCount(0);
  });

  for (const size of [{ width: 900, height: 700 }, { width: 1280, height: 680 }]) {
    for (const [name, button] of [['View menu', '.v3-ws-fab .v3-fab-btn'], ['Aa sheet', '.tc-aa']] as const) {
      for (const how of ['keyboard', 'pointer'] as const) {
        test(`the ${name} open and a message on screen at ${size.width}x${size.height}, then the Share dialog by ${how}: the dialog is on top and its buttons can be pressed`, async ({ page }) => {
          await open(page, EDITOR, size.width, size.height);
          await drawMessage(page, 'update prompt');
          await page.locator(button).click({ timeout: 5_000 });
          await expect(page.locator(button)).toHaveAttribute('aria-expanded', 'true');
          const share = page.getByRole('button', { name: 'Share', exact: true });
          if (how === 'keyboard') {
            // Focus by script and Enter: no pointer press, so the opened control stays open under the dialog.
            await share.focus();
            await page.keyboard.press('Enter');
          } else await share.click({ timeout: 5_000 });
          const dialog = page.locator('.v3-sheet[role="dialog"]');
          await expect(dialog).toBeVisible();
          await expect(page.locator(button)).toHaveAttribute('aria-expanded', how === 'keyboard' ? 'true' : 'false');
          await expect(page.locator('.v3-toast[data-message="update prompt"]')).toBeVisible();
          await settleMotion(page);
          const inDialog = await topAtCentre(page, '.v3-sheet[role="dialog"]', '.v3-sheet[role="dialog"] button');
          expect(inDialog.checked, 'dialog buttons checked').toBeGreaterThanOrEqual(2);
          expect(inDialog.covered, 'dialog buttons under something else').toEqual([]);
          const behind = await page.evaluate((selector) => {
            const box = document.querySelector(selector)!.getBoundingClientRect();
            return Boolean(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)?.closest('.v3-scrim, .v3-sheet'));
          }, button);
          expect(behind, `${name} button behind the dialog's scrim`).toBe(true);
          await dialog.getByRole('button', { name: 'Close', exact: true }).click({ timeout: 5_000 });
          await expect(dialog).toHaveCount(0);
        });
      }
    }
  }
});
