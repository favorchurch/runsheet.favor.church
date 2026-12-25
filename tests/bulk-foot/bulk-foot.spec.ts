import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 502: the Bulk edit table fills down to a normal-height bar. Measured on the fixture routes (BULK_FOOT_PORT's server,
 * see playwright.config.ts), by element boxes only:
 *
 *   pnpm exec playwright test -c tests/bulk-foot/playwright.config.ts
 *
 * At 900 and up the frame runs to the window bottom, the bar under the table is 69 px (its padding and the 44 px
 * line of Add activity are in it), and the room for the View and Aa buttons is the 72 px gap after the last row, which
 * zooming does not scale. Under 900 nothing changes:
 * the numbers the phone and tablet sizes had on main are held here.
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
  await expect(page.locator('html')).toHaveAttribute('data-tc-size', String(size));
}

/** The table's CSS zoom as set by the grid: '' at 100%, otherwise the scale as text. */
const zoomOf = (page: Page) => page.evaluate(() => document.querySelector<HTMLTableElement>('.v3-bk-grid')?.style.zoom ?? '');

/**
 * Ctrl+wheel over the frame, one event at a time, until stop(zoom) holds or the zoom stops moving. A positive deltaY
 * zooms out (src/v3/bulk/zoom/zoomModel.ts: wheelScale).
 */
async function wheelZoom(page: Page, deltaY: number, stop: (zoom: string) => boolean): Promise<string> {
  const frame = await page.locator('.v3-bk-wrap').boundingBox();
  if (!frame) throw new Error('no frame');
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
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

test.describe('Bulk edit bar and frame at 900 and up (issue 502)', () => {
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
        for (const [name, button] of Object.entries(end.buttons)) {
          expect(button, name).not.toBeNull();
          for (const item of end.barItems) expect(overlaps(button, item), `${name} over a bar item, scrolled`).toBe(false);
          expect(overlaps(button, last), `${name} over the last row`).toBe(false);
          expect(button!.top - last.bottom, `${name} gap under the last row`).toBeGreaterThanOrEqual(8);
        }
      });
    }
  }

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
      test(`short list at ${size.width}x${size.height} with ${keep} row${keep === 1 ? '' : 's'}: the ${BAR_PX} px bar stays on the window bottom and the buttons clear it`, async ({ page }) => {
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
          expect(overlaps(button, bar), `${name} over the bar`).toBe(false);
          for (const item of m.barItems) expect(overlaps(button, item), `${name} over a bar item`).toBe(false);
        }
      });
    }
  }

  for (const size of ZOOM_SIZES) {
    test(`zoomed out to fit, at 100% and at 200%: the buttons clear the last row at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, EDITOR, size.width, size.height);
      const gaps: Record<string, unknown>[] = [];
      const check = async (label: string) => {
        await scrollToEnd(page);
        const m = await measure(page, `editor ${size.width}x${size.height} zoom ${label}`);
        const last = m.rows[m.rows.length - 1];
        expect(last, `${label}: a last row`).toBeDefined();
        const zoom = await zoomOf(page);
        const gap = Math.min(...Object.values(m.buttons).map((b) => b!.top - last.bottom));
        for (const [name, button] of Object.entries(m.buttons)) {
          expect(button, name).not.toBeNull();
          expect(overlaps(button, last), `${label}: ${name} over the last row`).toBe(false);
          expect(overlaps(button, m.bar), `${label}: ${name} over the bar`).toBe(false);
          expect(button!.top - last.bottom, `${label}: ${name} gap under the last row`).toBeGreaterThanOrEqual(8);
        }
        gaps.push({ label, zoom, gap: round2(gap), lastBottom: round2(last.bottom), buttonTop: round2(Math.min(...Object.values(m.buttons).map((b) => b!.top))) });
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

  for (const { width, hint } of TEXT_SIZE_WIDTHS) {
    test(`text size 3 at ${width}x700: the bar stays ${BAR_PX} px, the buttons clear it and Add activity is not squeezed`, async ({ page }) => {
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
        expect(overlaps(button, bar), `${name} over the bar`).toBe(false);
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

  test('under 900 the frame, bar, buttons and rows keep the boxes main has (820x1180 and 390x844)', async ({ page }) => {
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
    expect(phone.frame).toMatchObject({ top: 0, bottom: 784 });
    expect(phone.bar!.height).toBe(207);
    expect(phone.bar!.top).toBeCloseTo(1708, 0);
    expect(phone.buttons.view!.top).toBeCloseTo(728, 0);
    expect(phone.buttons.view!.bottom).toBeCloseTo(772, 0);
    expect(phone.buttons.aa!.top).toBeCloseTo(728, 0);
    expect(phone.buttons.aa!.bottom).toBeCloseTo(772, 0);
    expect(sig(phone)).toEqual(MAIN_ROWS_390_TOP);
    await scrollToEnd(page);
    const phoneEnd = await measure(page, 'editor 390x844 end');
    expect(phoneEnd.bar!.top).toBeCloseTo(577, 0);
    expect(phoneEnd.buttons.view!.top).toBeCloseTo(728, 0);
    expect(phoneEnd.buttons.view!.bottom).toBeCloseTo(772, 0);
    expect(sig(phoneEnd)).toEqual(MAIN_ROWS_390_END);
  });
});
