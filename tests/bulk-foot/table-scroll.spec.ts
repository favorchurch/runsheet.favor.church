import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 520: the Table view has one scroller. The header (with undo and the view buttons), Key roles and the change bar
 * are at the start of the table's scroll and leave with it, the column headings and the notice strip stick, and the view
 * buttons say Cards and Table. Measured on the fixture routes, by element boxes:
 *
 *   pnpm exec playwright test -c tests/bulk-foot/playwright.config.ts table-scroll
 *
 * The widths are A1's, with the window heights of the stamped design's evidence (docs/v3/520-table-scroll).
 */

const OPEN = '/dev/v3/R301-table-key-roles-open';
const FOLDED = '/dev/v3/R301-table-key-roles-closed-default';
const VIEWER = '/dev/v3/R301-view-only-person-table';
/** A viewer reading offline: the strip, and a change bar above the table. */
const OFFLINE = '/dev/v3/M24?view=bulk';
/** The same, following the browser's own connection: the strip comes and goes with it. */
const CONNECTION = '/dev/v3/M24-connection?view=bulk';
/** Cards, with same-day service toggles beside the view buttons. */
const TOGGLES = '/dev/v3/R307-timeline-toggles';
/** The Table view with a Rock song search, so any activity can be given a song. */
const SONGS = '/dev/v3/R7-grid';

const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';
const SMALLEST = -3;
const LARGEST = 3;

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const LAPTOP = { width: 900, height: 700 };
const DESKTOP = { width: 1280, height: 780 };
const WIDE = { width: 1440, height: 900 };
const SIZES = [PHONE, TABLET, LAPTOP, DESKTOP, WIDE];

type Size = { width: number; height: number };
const at = (size: Size) => size.width + 'x' + size.height;

/**
 * The table area (from the heading row's bottom to the bar over the window's bottom) at rest and after scrolling down,
 * with Key roles open and folded: DESIGN.md's table, and evidence/results.json for the widths between.
 */
const ROOM = [
  { size: PHONE, open: 83, folded: 559, down: 732 },
  { size: TABLET, open: 671, folded: 895, down: 1068 },
  { size: LAPTOP, open: 161, folded: 425, down: 579 },
  { size: DESKTOP, open: 296, folded: 505, down: 659 },
  { size: WIDE, open: 426, folded: 625, down: 779 },
];

async function settle(page: Page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page, route: string, size: Size, textSize?: number) {
  if (textSize !== undefined) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [TYPE_PREFS_KEY, JSON.stringify({ v: 2, size: textSize })] as [string, string]);
  }
  await page.setViewportSize(size);
  await page.goto(route);
  await page.locator('.v3-bk-foot').waitFor({ state: 'visible', timeout: 120_000 });
  await page.locator('.v3-ws-fab').waitFor({ state: 'visible' });
  // The server's HTML is visible before React takes it over.
  await page.waitForFunction(() => Object.keys(document.querySelector('.v3-bk-foot') ?? {}).some((key) => key.startsWith('__reactProps$')));
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

/** The Cards view has no table to wait for. */
async function openCards(page: Page, route: string, size: Size, textSize: number) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [TYPE_PREFS_KEY, JSON.stringify({ v: 2, size: textSize })] as [string, string]);
  await page.setViewportSize(size);
  await page.goto(route);
  await page.getByRole('group', { name: 'View', exact: true }).waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => Object.keys(document.querySelector('.v3-wsbar-li') ?? {}).some((key) => key.startsWith('__reactProps$')));
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

interface Measure {
  wrap: Box;
  clientWidth: number;
  scrollTop: number;
  scrollLeft: number;
  maxScroll: number;
  fits: boolean;
  header: Box | null;
  roles: Box | null;
  strip: Box | null;
  posBar: Box | null;
  head: Box;
  more: Box | null;
  activity: Box;
  bar: Box;
  /** The bar's top where it is pinned (900 and up), else the tab bar's top. */
  floor: number;
  page: { tall: number; wide: number; height: number; width: number; scrollY: number };
}

async function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const box = (el: Element | null | undefined) => {
      if (!el || getComputedStyle(el).display === 'none') return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height };
    };
    const one = (selector: string) => box(document.querySelector(selector));
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
    const root = document.documentElement;
    const tabs = one('.v3-tabbar');
    const bar = one('.v3-bk-foot')!;
    return {
      wrap: box(wrap)!,
      clientWidth: wrap.clientWidth,
      scrollTop: wrap.scrollTop,
      scrollLeft: wrap.scrollLeft,
      maxScroll: wrap.scrollHeight - wrap.clientHeight,
      fits: wrap.scrollWidth <= wrap.clientWidth + 1,
      header: one('.v3-ws-top'),
      roles: one('.v3-kr'),
      strip: one('.v3-bk-strip'),
      posBar: one('.v3-bk-top'),
      head: one('.v3-bk-grid thead th')!,
      more: one('.v3-bk-more'),
      activity: one('.v3-bk-grid tbody th')!,
      bar,
      floor: window.innerWidth >= 900 || !tabs ? bar.top : tabs.top,
      page: { tall: root.scrollHeight, wide: root.scrollWidth, height: window.innerHeight, width: window.innerWidth, scrollY: window.scrollY },
    };
  });
}

/** Scrolls down until the table is 100 px past the point where its headings stick. */
async function scrollDown(page: Page, past = 100) {
  await page.evaluate((by) => {
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
    const table = document.querySelector('.v3-bk-grid')!;
    wrap.scrollTop += table.getBoundingClientRect().top - wrap.getBoundingClientRect().top + by;
  }, past);
  await settle(page);
}

async function scrollTo(page: Page, to: { top?: number; left?: number }) {
  await page.evaluate((position) => {
    const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
    if (position.top !== undefined) wrap.scrollTop = position.top;
    if (position.left !== undefined) wrap.scrollLeft = position.left;
  }, to);
  await settle(page);
}

const near = (actual: number, expected: number, label: string, by = 1) =>
  expect(Math.abs(actual - expected), label + ': ' + actual + ' is within ' + by + ' of ' + expected).toBeLessThanOrEqual(by);

function pageStays(m: Measure, label: string) {
  expect(m.page.tall, label + ': the page does not scroll').toBeLessThanOrEqual(m.page.height);
  expect(m.page.wide, label + ': the page is not wider than the window').toBeLessThanOrEqual(m.page.width);
  expect(m.page.scrollY, label).toBe(0);
}

/** Every element of the Table view that scrolls up and down. */
const scrollers = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector('.v3-ws-bulk')!;
    return [view, ...view.querySelectorAll<HTMLElement>('*')]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.className);
  });

test.describe('one scroll (A1)', () => {
  for (const size of SIZES) {
    for (const [name, route] of [['Key roles open', OPEN], ['Key roles folded', FOLDED], ['viewer', VIEWER], ['change bar and strip', OFFLINE]] as const) {
      test(name + ' at ' + at(size) + ': the blocks above the table are in its scroller, leave downwards and stay put sideways', async ({ page }) => {
        await open(page, route, size);
        const rest = await measure(page);
        pageStays(rest, 'at rest');
        await expect(page.locator('.v3-bk-wrap .v3-kr')).toHaveCount(1);
        if (route === OFFLINE) {
          await expect(page.locator('.v3-bk-wrap .v3-chg-bar')).toHaveCount(1);
          await expect(page.locator('.v3-bk-wrap .v3-off-strip')).toBeVisible();
        }
        for (const block of ['.v3-ws-top', '.v3-kr', '.v3-chg-bar']) {
          const outside = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => !el.closest('.v3-bk-wrap')).length, block);
          expect(outside, block + ' outside the scroller').toBe(0);
        }
        expect(await scrollers(page), 'what scrolls up and down').toEqual(['v3-bk-wrap']);

        await scrollTo(page, { left: 400 });
        const side = await measure(page);
        pageStays(side, 'sideways');
        near(side.header!.left, rest.header!.left, 'the header keeps its left edge');
        near(side.header!.width, side.clientWidth, 'the header is as wide as the frame shows');
        if (side.roles) {
          near(side.roles.left, rest.roles!.left, 'Key roles keep their left edge');
          near(side.roles.width, side.clientWidth, 'Key roles are as wide as the frame shows');
        }

        await scrollDown(page);
        const down = await measure(page);
        pageStays(down, 'scrolled');
        expect(down.header!.bottom, 'the header has left').toBeLessThanOrEqual(down.wrap.top + 0.5);
        if (down.roles) expect(down.roles.bottom, 'Key roles have left').toBeLessThanOrEqual(down.wrap.top + 0.5);
      });
    }
  }

  test.describe('real input', () => {
    test.use({ hasTouch: true });

    /** The middle of what shows of Key roles. */
    const overRoles = (page: Page) =>
      page.evaluate(() => {
        const roles = document.querySelector('.v3-kr')!.getBoundingClientRect();
        return { x: roles.left + roles.width / 2, y: (Math.max(roles.top, 0) + Math.min(roles.bottom, window.innerHeight - 70)) / 2 };
      });

    for (const size of [PHONE, LAPTOP]) {
      test('the wheel over Key roles moves the one scroller at ' + at(size), async ({ page }) => {
        await open(page, OPEN, size);
        const point = await overRoles(page);
        await page.mouse.move(point.x, point.y);
        await page.mouse.wheel(0, 300);
        await expect.poll(async () => (await measure(page)).scrollTop).toBeGreaterThan(200);
        pageStays(await measure(page), 'after the wheel');
      });
    }

    for (const size of [PHONE, TABLET]) {
      test('a swipe over Key roles moves the one scroller, up and sideways, at ' + at(size), async ({ page }) => {
        await open(page, OPEN, size);
        const cdp = await page.context().newCDPSession(page);
        const point = await overRoles(page);
        await cdp.send('Input.synthesizeScrollGesture', { ...point, yDistance: -300, gestureSourceType: 'touch' });
        await expect.poll(async () => (await measure(page)).scrollTop).toBeGreaterThan(200);
        await scrollTo(page, { top: 0 });
        const rest = await measure(page);
        await cdp.send('Input.synthesizeScrollGesture', { ...(await overRoles(page)), xDistance: -200, gestureSourceType: 'touch' });
        await expect.poll(async () => (await measure(page)).scrollLeft).toBeGreaterThan(50);
        const side = await measure(page);
        near(side.roles!.left, rest.roles!.left, 'Key roles keep their left edge');
        pageStays(side, 'after the swipes');
      });
    }
  });
});

/** Ctrl+scroll over the table by steps of e^0.231 (three make 2x or half), until the scale stops or reaches the target. */
async function zoomTo(page: Page, target: number, point?: { x: number; y: number }) {
  const scale = () => page.evaluate(() => Number(document.querySelector<HTMLElement>('.v3-bk-grid')!.style.zoom || 1));
  const where =
    point ??
    (await page.evaluate(() => {
      const table = document.querySelector('.v3-bk-grid')!.getBoundingClientRect();
      const floor = document.querySelector('.v3-bk-foot')!.getBoundingClientRect().top;
      return { x: window.innerWidth / 2, y: (Math.max(table.top, 60) + Math.min(floor, window.innerHeight - 70)) / 2 };
    }));
  await page.mouse.move(where.x, where.y);
  await page.keyboard.down('Control');
  const step = (100 * Math.LN2) / 3;
  let now = await scale();
  for (let i = 0; i < 40 && Math.abs(now - target) > 0.01; i++) {
    // The last step is only as long as it has to be, so it lands on the target and does not jump over it.
    await page.mouse.wheel(0, Math.sign(now - target) * Math.min(step, Math.abs(100 * Math.log(target / now))));
    await settle(page);
    const next = await scale();
    if (next === now) break;
    now = next;
  }
  await page.keyboard.up('Control');
  await settle(page);
  return now;
}

/**
 * The table's rows twice over again, as plain copies, so it is long enough for the headings to stick at the smallest
 * scale and text. The copies carry no cell or row addresses.
 */
async function lengthen(page: Page) {
  await page.evaluate(() => {
    const body = document.querySelector('.v3-bk-grid tbody')!;
    const rows = [...body.querySelectorAll('tr[data-row]')];
    for (const row of [...rows, ...rows]) {
      const copy = row.cloneNode(true) as HTMLElement;
      copy.removeAttribute('data-row');
      copy.querySelectorAll('[data-cell]').forEach((cell) => cell.removeAttribute('data-cell'));
      body.appendChild(copy);
    }
  });
  await settle(page);
}

function headingsStick(m: Measure, label: string) {
  expect(m.posBar, label + ': a position bar in the scroller').not.toBeNull();
  near(m.posBar!.top, m.wrap.top, label + ': the position bar is at the top');
  near(m.posBar!.height, m.fits ? 1 : 8, label + ': the position bar\'s height');
  near(m.head.top, m.posBar!.bottom, label + ': the headings are right under it');
  if (m.more) near(m.more.top, m.head.top, label + ': Show more columns rides with the headings');
}

/** The smallest scale: the one at which the whole table fits the frame (Z1). Read while the table is at 100%. */
const fitOf = (page: Page) =>
  page.evaluate(() => Math.min(1, document.querySelector('.v3-bk-wrap')!.clientWidth / document.querySelector<HTMLElement>('.v3-bk-grid')!.offsetWidth));

test.describe('headings (A2)', () => {
  for (const size of SIZES) {
    test('after a scroll down the bar and headings are at the top and Activity stays, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      await scrollDown(page);
      headingsStick(await measure(page), 'scrolled');
      await scrollTo(page, { left: 300 });
      const side = await measure(page);
      if (!side.fits) near(side.activity.left, side.wrap.left, 'Activity is pinned');
      if (size.width >= 900) {
        near(side.bar.bottom, size.height, 'the bar is on the window bottom');
        near(side.bar.height, 69, 'the bar\'s height');
      }
    });
  }

  for (const [size, targets] of [
    [PHONE, [0.5, 1, 2]],
    [TABLET, [0.5, 1, 2]],
    [DESKTOP, [2]],
  ] as const) {
    test('no gap and no overlap under the position bar at ' + targets.join(', ') + 'x (never below the fit), ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      await lengthen(page);
      await scrollDown(page);
      const fit = await fitOf(page);
      for (const target of targets) {
        const reached = Math.max(target, fit);
        near(await zoomTo(page, reached), reached, 'the scale', 0.02);
        await scrollDown(page);
        headingsStick(await measure(page), 'at ' + target);
      }
    });
  }
});

test.describe('room (A3)', () => {
  for (const { size, open: openRoom, folded, down } of ROOM) {
    for (const [name, route, rest] of [['open', OPEN, openRoom], ['folded', FOLDED, folded]] as const) {
      test('Key roles ' + name + ' at ' + at(size) + ': ' + rest + ' px of table at rest, at least ' + down + ' after scrolling', async ({ page }) => {
        await open(page, route, size);
        const before = await measure(page);
        near(before.floor - before.head.bottom, rest, 'the table area at rest', 2);
        await scrollDown(page);
        const after = await measure(page);
        expect(after.floor - after.head.bottom, 'the table area after scrolling').toBeGreaterThanOrEqual(down);
      });
    }

    test('Key roles have no scroller and no cap of their own, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      const styles = await page.evaluate(() => {
        const body = document.querySelector<HTMLElement>('.v3-kr .v3-ws-disc-b')!;
        const css = getComputedStyle(body);
        return {
          overflow: css.overflowY,
          cap: css.maxHeight,
          cut: body.scrollHeight - body.clientHeight,
          anchor: getComputedStyle(document.querySelector('.v3-bk-wrap')!).overflowAnchor,
        };
      });
      expect(styles).toEqual({ overflow: 'visible', cap: 'none', cut: 0, anchor: 'none' });
    });
  }
});

/** Font sizes of the header's words, the view buttons' names and a Key roles name. */
const fontSizes = (page: Page) =>
  page.evaluate(() => {
    const size = (selector: string) => [...document.querySelectorAll(selector)].map((el) => getComputedStyle(el).fontSize);
    return { header: size('.v3-ws-top h1, .v3-ws-top .v3-ws-sub, .v3-ws-top .v3-btn, .v3-wsbar-li'), roles: size('.v3-kr .v3-rp-cell-v') };
  });

test.describe('text size (A4)', () => {
  for (const size of SIZES) {
    test('the header keeps its sizes at the smallest and largest text while Key roles follow, at ' + at(size), async ({ browser, baseURL }) => {
      const read = async (textSize: number) => {
        const context = await browser.newContext({ baseURL, viewport: size });
        const page = await context.newPage();
        await open(page, OPEN, size, textSize);
        const sizes = await fontSizes(page);
        await lengthen(page);
        await scrollDown(page);
        headingsStick(await measure(page), 'at text size ' + textSize);
        await context.close();
        return sizes;
      };
      const [plain, small, large] = [await read(0), await read(SMALLEST), await read(LARGEST)];
      expect(plain.header.length).toBeGreaterThan(2);
      expect(small.header, 'smallest text').toEqual(plain.header);
      expect(large.header, 'largest text').toEqual(plain.header);
      expect(parseFloat(small.roles[0])).toBeLessThan(parseFloat(plain.roles[0]));
      expect(parseFloat(large.roles[0])).toBeGreaterThan(parseFloat(plain.roles[0]));
    });
  }
});

/** The selected cell, the heading row and the floor under the table. */
const selection = (page: Page) =>
  page.evaluate(() => {
    const cell = document.querySelector('.v3-bk-grid [data-cell][data-selected]')!;
    const bar = document.querySelector('.v3-bk-foot')!.getBoundingClientRect();
    const tabs = document.querySelector('.v3-tabbar');
    const floor = window.innerWidth >= 900 || !tabs ? Math.min(bar.top, window.innerHeight) : tabs.getBoundingClientRect().top;
    const box = cell.getBoundingClientRect();
    return { at: cell.getAttribute('data-cell'), top: box.top, bottom: box.bottom, height: box.height, head: document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom, floor };
  });

/** The top of the first body cell of a column that shows wholly under the headings. */
const firstShowing = (page: Page, column: number) =>
  page.evaluate((col) => {
    const head = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom;
    const cells = [...document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row] > :nth-child(' + (col + 1) + ')')];
    const found = cells.find((cell) => cell.getBoundingClientRect().top >= head - 0.5)!;
    return { row: Number(found.parentElement!.getAttribute('data-row')), head };
  }, column);

const boxOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom };
  });

test.describe('offsets (A5)', () => {
  for (const [size, textSize, scale] of [
    [PHONE, 0, 1],
    [LAPTOP, 0, 1],
    [LAPTOP, LARGEST, 1],
    [WIDE, 0, 2],
    [PHONE, LARGEST, 1],
  ] as const) {
    test('Arrow Down and Up keep the selected cell below the headings, ' + at(size) + ', text ' + textSize + ', ' + scale + 'x', async ({ page }) => {
      await open(page, OPEN, size, textSize);
      if (scale !== 1) await zoomTo(page, scale);
      // With a notice more sticks than a margin for the heading row alone would clear.
      await notice(page, 80);
      await page.locator('[data-cell="0:1"]').click();
      for (const [index, key] of ([...Array(14).fill('ArrowDown'), ...Array(14).fill('ArrowUp')] as string[]).entries()) {
        if (index === 14) {
          const m = await measure(page);
          expect(m.header!.bottom, 'the way down went past the header').toBeLessThanOrEqual(m.wrap.top + 0.5);
        }
        await page.keyboard.press(key);
        await page.waitForTimeout(100);
        const s = await selection(page);
        expect(s.top, key + ' to ' + s.at + ': below the headings').toBeGreaterThanOrEqual(s.head - 0.5);
        if (s.height <= s.floor - s.head) expect(s.bottom, key + ' to ' + s.at + ': above the floor').toBeLessThanOrEqual(s.floor + 0.5);
      }
    });
  }

  for (const size of [PHONE, WIDE]) {
    test('a Key roles jump puts the row right below the headings, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      await page.getByRole('button', { name: /^Preacher: .*Show in the table$/ }).click();
      await page.waitForTimeout(1200);
      const m = await measure(page);
      const row = await boxOf(page, '.v3-bk-grid tr[data-kr-jump]');
      expect(row.top).toBeGreaterThanOrEqual(m.head.bottom - 1);
      // The last rows of a table cannot be scrolled all the way up.
      if (m.scrollTop < m.maxScroll - 1) near(row.top, m.head.bottom, 'the row is under the headings');
    });
  }

  test('a row dragged just below the headings scrolls the table up, at ' + at(WIDE), async ({ page }) => {
    await open(page, OPEN, WIDE);
    await scrollDown(page, 300);
    // Under a notice the headings end far lower than the heading row is tall.
    await notice(page, 80);
    const { row, head } = await firstShowing(page, 0);
    const cell = page.locator('[data-cell="' + (row + 2) + ':0"]');
    await cell.hover();
    const grip = (await cell.locator('.v3-bk-grip').boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    const before = (await measure(page)).scrollTop;
    await page.mouse.move(grip.x + grip.width / 2, head + 20, { steps: 6 });
    await expect.poll(async () => (await measure(page)).scrollTop).toBeLessThan(before);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  /** Scrolls until this row's cell of a column starts at a height on the screen. */
  const placeRow = async (page: Page, cell: string, top: number) => {
    await page.evaluate(
      ([selector, to]) => {
        document.querySelector<HTMLElement>('.v3-bk-wrap')!.scrollTop += document.querySelector(selector as string)!.getBoundingClientRect().top - (to as number);
      },
      [cell, top] as const,
    );
    await settle(page);
  };

  for (const [name, route, column, openIt, popover] of [
    ['People picker', OPEN, 2, async (page: Page, cell: string) => page.locator(cell).dblclick(), '.v3-bk-people'],
    [
      'Song picker',
      SONGS,
      0,
      async (page: Page, cell: string) => {
        await page.locator(cell).click({ button: 'right' });
        await page.locator('.v3-bk-menu .v3-bk-mi', { hasText: /(Add|Change) song/ }).click();
      },
      '.v3-bk-song-pop',
    ],
    ['cell menu', OPEN, 3, async (page: Page, cell: string) => page.locator(cell).click({ button: 'right' }), '.v3-bk-menu'],
  ] as const) {
    test('the ' + name + ' goes no higher than the headings', async ({ page }) => {
      const cell = '[data-cell="6:' + column + '"]';
      await open(page, route, DESKTOP);
      await notice(page, 80);
      await placeRow(page, cell, 300);
      await openIt(page, cell);
      await page.locator(popover).waitFor();
      await page.waitForTimeout(500);
      const height = await page.locator(popover).evaluate((el) => el.getBoundingClientRect().height);
      await page.keyboard.press('Escape');
      await expect(page.locator(popover)).toHaveCount(0);
      // A window with no room for it under the cell, and room over the cell only up into what sticks.
      await page.setViewportSize({ width: DESKTOP.width, height: Math.ceil(2 * height + 120) });
      await settle(page);
      await placeRow(page, cell, height + 80);
      near((await boxOf(page, cell)).top, height + 80, 'the cell is placed', 2);
      const m = await measure(page);
      expect(m.header!.bottom, 'the header has left').toBeLessThanOrEqual(m.wrap.top + 0.5);
      await openIt(page, cell);
      await page.locator(popover).waitFor();
      await page.waitForTimeout(500);
      expect((await boxOf(page, popover)).top).toBeGreaterThanOrEqual(m.head.bottom - 0.5);
    });
  }
});

test.describe('zoom point (A6)', () => {
  /** Where the table is on the screen, its scale, and the scroll with how far it can go. */
  const tableAt = (page: Page) =>
    page.evaluate(() => {
      const table = document.querySelector<HTMLElement>('.v3-bk-grid')!;
      const b = table.getBoundingClientRect();
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap')!;
      return {
        left: b.left,
        top: b.top,
        scale: Number(table.style.zoom || 1),
        x: wrap.scrollLeft,
        y: wrap.scrollTop,
        maxX: wrap.scrollWidth - wrap.clientWidth,
        maxY: wrap.scrollHeight - wrap.clientHeight,
      };
    });
  /** The scroll that keeps the point, held to what the browser can scroll. */
  const kept = (scroll: number, off: number, max: number) => Math.min(max, Math.max(0, scroll + off));

  for (const [name, past] of [['at rest', null], ['scrolled', 1500]] as const) {
    test('the point of the table under the pointer stays under it ' + name + ', 100% to 200% and down to 50% or the fit', async ({ page }) => {
      await open(page, FOLDED, TABLET);
      if (past !== null) {
        await lengthen(page);
        await scrollDown(page, past);
        await scrollTo(page, { left: 300 });
      }
      const point = { x: 500, y: 600 };
      const fit = await fitOf(page);
      for (const target of [2, 1, Math.max(0.5, fit)]) {
        const before = await tableAt(page);
        const u = (point.x - before.left) / before.scale;
        const v = (point.y - before.top) / before.scale;
        await zoomTo(page, target, point);
        const after = await tableAt(page);
        near(after.scale, target, 'the scale', 0.02);
        near(after.x, kept(after.x, after.left + u * after.scale - point.x, after.maxX), target + 'x, across', 2);
        near(after.y, kept(after.y, after.top + v * after.scale - point.y, after.maxY), target + 'x, down', 2);
      }
    });
  }
});

/** Waits until no animation runs: a sheet still sliding in is not yet where it will be. */
const still = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

/** Every one of these that is drawn is the top element at its own centre. */
async function onTop(page: Page, selector: string) {
  const covered = await page.evaluate((s) => {
    return [...document.querySelectorAll<HTMLElement>(s)]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !hit || (hit !== el && !el.contains(hit));
      })
      .map((el) => el.textContent);
  }, selector);
  expect(await page.locator(selector).count(), selector).toBeGreaterThan(0);
  expect(covered, 'under something else').toEqual([]);
}

test.describe('layers (A7)', () => {
  for (const size of [PHONE, LAPTOP]) {
    for (const [state, left] of [['at rest', 0], ['scrolled sideways', 300]] as const) {
      test('the header menu lies over everything, ' + state + ', at ' + at(size), async ({ page }) => {
        await open(page, OPEN, size);
        await scrollTo(page, { left });
        await page.getByRole('button', { name: 'More actions' }).click();
        await onTop(page, '[role="menu"] [role^="menuitem"]');
      });

      test('the role picker of Key roles lies over everything, ' + state + ', at ' + at(size), async ({ page }) => {
        await open(page, OPEN, size);
        await scrollTo(page, { left });
        await page.locator('.v3-kr-grid:not(.v3-kr-plat) button').first().click();
        await page.locator('.v3-rp-pop, .v3-rp-sheet').waitFor();
        await still(page);
        await onTop(page, '.v3-rp-pop, .v3-rp-sheet, .v3-rp-inp');
      });
    }

    test('the Share sheet lies over everything, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      if (size.width < 900) {
        await page.getByRole('button', { name: 'More actions' }).click();
        await page.getByRole('menuitem', { name: 'Share' }).click();
      } else await page.getByRole('button', { name: 'Share', exact: true }).click();
      await page.locator('.v3-sheet[role="dialog"]').waitFor();
      await still(page);
      await onTop(page, '.v3-sheet[role="dialog"] button');
      const behind = await page.evaluate(() => {
        const bar = document.querySelector('.v3-bk-foot')!.getBoundingClientRect();
        const head = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect();
        return [bar, head].map((b) => Boolean(document.elementFromPoint((b.left + b.right) / 2, Math.min((b.top + b.bottom) / 2, window.innerHeight - 5))?.closest('.v3-scrim, .v3-sheet')));
      });
      expect(behind, 'the bar and the headings are under the sheet or its scrim').toEqual([true, true]);
    });
  }
});

/** A visual viewport the test can shrink and pan, standing in for the on-screen keyboard. */
async function fakeKeyboard(page: Page) {
  await page.addInitScript(() => {
    const listeners: Record<string, Set<() => void>> = { resize: new Set(), scroll: new Set() };
    let keyboard = 0;
    let panned = 0;
    const viewport = {
      get height() {
        return window.innerHeight - keyboard;
      },
      get width() {
        return window.innerWidth;
      },
      get offsetTop() {
        return panned;
      },
      offsetLeft: 0,
      scale: 1,
      addEventListener: (type: string, run: () => void) => listeners[type]?.add(run),
      removeEventListener: (type: string, run: () => void) => listeners[type]?.delete(run),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    const test = window as unknown as { keyboard: (height: number) => void; pan: (top: number) => void };
    test.keyboard = (height) => {
      keyboard = height;
      listeners.resize.forEach((run) => run());
    };
    test.pan = (top) => {
      panned = top;
      listeners.scroll.forEach((run) => run());
    };
  });
}

async function keyboard(page: Page, height: number) {
  await page.evaluate((h) => (window as unknown as { keyboard: (height: number) => void }).keyboard(h), height);
  await page.waitForTimeout(150);
  await settle(page);
}

/** Pans the visual viewport, as a finger does on a phone with its keyboard up. */
async function pan(page: Page, top: number) {
  await page.evaluate((to) => (window as unknown as { pan: (top: number) => void }).pan(to), top);
  await page.waitForTimeout(150);
  await settle(page);
}

/** The caret's line, by a marker put at the caret and taken out again, with the headings above it and any cell bar below. */
const caretRoom = (page: Page) =>
  page.evaluate(() => {
    const range = getSelection()!.getRangeAt(0).cloneRange();
    range.collapse(false);
    const marker = document.createElement('span');
    marker.textContent = String.fromCharCode(8203);
    range.insertNode(marker);
    const b = marker.getBoundingClientRect();
    marker.remove();
    return {
      top: b.top,
      bottom: b.bottom,
      head: document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom,
      bar: document.querySelector('.v3-cb')?.getBoundingClientRect().top ?? window.innerHeight,
    };
  });

/** A tap selects a cell on a touch screen, a second one opens it. */
async function twice(page: Page, cell: string) {
  await page.locator(cell).tap();
  await page.waitForTimeout(120);
  await page.locator(cell).tap();
  await expect(page.locator('.v3-bk')).toHaveAttribute('data-kb', 'true');
}

test.describe('keyboard up (A9)', () => {
  test.use({ hasTouch: true });

  for (const [size, height] of [
    [PHONE, 336],
    [{ width: 844, height: 390 }, 170],
    [TABLET, 400],
  ] as const) {
    test('the caret line is between the headings and the cell bar at ' + at(size), async ({ page }) => {
      await fakeKeyboard(page);
      await open(page, OPEN, size);
      await scrollDown(page);
      // A cell 10 px under where the keyboard's top will be, so the keyboard covers it whole.
      await page.evaluate((top) => {
        document.querySelector<HTMLElement>('.v3-bk-wrap')!.scrollTop += document.querySelector('[data-cell="6:3"]')!.getBoundingClientRect().top - top;
      }, size.height - height + 10);
      await settle(page);
      await twice(page, '[data-cell="6:3"]');
      await expect(page.locator('[data-cell="6:3"] .ProseMirror')).toBeFocused({ timeout: 20_000 });
      await keyboard(page, height);
      // The keyboard alone brings the line up: nothing is typed yet.
      const opened = await caretRoom(page);
      expect(opened.top, 'below the headings').toBeGreaterThanOrEqual(opened.head - 0.5);
      expect(opened.bottom, 'above the cell bar').toBeLessThanOrEqual(opened.bar + 0.5);
      for (let i = 0; i < 12; i++) {
        await page.keyboard.type('line ' + i);
        await page.keyboard.press('Enter');
      }
      await page.keyboard.type('last');
      await settle(page);
      const room = await caretRoom(page);
      expect(room.top, 'below the headings').toBeGreaterThanOrEqual(room.head - 0.5);
      expect(room.bottom, 'above the cell bar').toBeLessThanOrEqual(room.bar + 0.5);
      await expect(page.locator('.v3-ws-top')).toHaveCount(1);
      expect(await page.locator('.v3-ws-top').evaluate((el) => getComputedStyle(el).display)).not.toBe('none');
    });

    test('opening and closing the keyboard moves no row that stays clear of it, at ' + at(size), async ({ page }) => {
      await fakeKeyboard(page);
      await open(page, OPEN, size);
      await scrollDown(page);
      // Where the cell bar's top goes: it stands on the keyboard.
      const floor =
        size.height -
        height -
        (await page.evaluate(() => {
          const probe = document.querySelector('.v3')!.appendChild(document.createElement('div'));
          probe.style.height = 'var(--row-quiet)';
          const bar = probe.offsetHeight;
          probe.remove();
          return bar;
        }));
      // A row whose whole cell is clear of that, placed 12 px under the headings.
      const row = await page.evaluate((to) => {
        const head = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom;
        const found = [...document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row] > :nth-child(2)')].find((cell) => {
          const box = cell.getBoundingClientRect();
          return box.top >= head - 0.5 && box.height <= to - head - 24;
        })!;
        document.querySelector<HTMLElement>('.v3-bk-wrap')!.scrollTop += found.getBoundingClientRect().top - head - 12;
        return Number(found.parentElement!.getAttribute('data-row'));
      }, floor);
      const cell = '[data-cell="' + row + ':1"]';
      const clear = async (label: string) => {
        const box = await boxOf(page, cell);
        expect(box.top, label + ': under the headings').toBeGreaterThanOrEqual((await measure(page)).head.bottom - 0.5);
        expect(box.bottom, label + ': over the cell bar').toBeLessThanOrEqual(floor - 8);
      };
      const tableTop = () => page.evaluate(() => document.querySelector('.v3-bk-grid')!.getBoundingClientRect().top);
      await clear('before the cell opens');
      await twice(page, cell);
      // The selection's own scroll has run.
      await page.waitForTimeout(150);
      await clear('open, before the keyboard');
      const before = await tableTop();
      await keyboard(page, height);
      near((await boxOf(page, '.v3-cb')).top, floor, 'the cell bar is where it was counted', 2);
      await clear('with the keyboard open');
      near(await tableTop(), before, 'the keyboard open');
      await keyboard(page, 0);
      near(await tableTop(), before, 'the keyboard closed');
    });
  }
});

/** Issue 520: the format buttons leave with the header, so the menu of a closed cell has to hold every one of them. */
test.describe('formatting with the header away (touch)', () => {
  test.use({ hasTouch: true, isMobile: true });

  const labels = (page: Page, inside: string) =>
    page.locator(inside + ' [role="toolbar"][aria-label="Formatting"] button').evaluateAll((all) => all.map((button) => button.getAttribute('aria-label')));
  /** Whether anything that would raise the on-screen keyboard has the focus, or the grid is set up for one. */
  const keyboardUp = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return Boolean(el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) || Boolean(document.querySelector('.v3-bk[data-kb], .v3-cb'));
    });

  test('a finger held on a closed text cell opens its menu, with every format button an open cell shows, ' + at(PHONE), async ({ page }) => {
    await open(page, FOLDED, PHONE);
    // What an open cell shows in the header.
    await scrollTo(page, { left: 200 });
    await twice(page, '[data-cell="0:3"]');
    await expect.poll(() => labels(page, '.v3-ws-top')).not.toEqual([]);
    const inHeader = await labels(page, '.v3-ws-top');
    await page.locator('.v3-cb >> text=Done').tap();
    await expect(page.locator('.v3-cb')).toHaveCount(0);

    await scrollDown(page);
    await scrollTo(page, { left: 200 });
    const away = await measure(page);
    expect(away.header!.bottom, 'the header is away').toBeLessThanOrEqual(away.wrap.top + 0.5);
    // A text cell on screen with words and none of the formats yet.
    const selector = await page.evaluate(() => {
      const head = document.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect().bottom;
      const found = [...document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row] > td[data-cell$=":3"]')].find((cell) => {
        const box = cell.getBoundingClientRect();
        return box.top >= head - 0.5 && box.top < window.innerHeight - 150 && cell.textContent!.trim() !== '' && !cell.querySelector('strong, em, ul, ol, [style*="color"]');
      })!;
      return '[data-cell="' + found.getAttribute('data-cell') + '"]';
    });
    const cell = page.locator(selector);
    const box = (await cell.boundingBox())!;
    await page.evaluate(
      ([at, x, y]) => {
        document
          .querySelector(at as string)!
          .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x as number, clientY: y as number }));
      },
      [selector, box.x + 20, box.y + 20] as const,
    );
    const menu = page.locator('.v3-bk-menu');
    await menu.waitFor({ timeout: 5_000 });
    await still(page);
    const shown = (await menu.boundingBox())!;
    expect(shown.x, 'on screen, left').toBeGreaterThanOrEqual(0);
    expect(shown.x + shown.width, 'on screen, right').toBeLessThanOrEqual(PHONE.width);
    expect(shown.y, 'on screen, top').toBeGreaterThanOrEqual(0);
    expect(shown.y + shown.height, 'on screen, bottom').toBeLessThanOrEqual(PHONE.height);

    const button = (name: string) => menu.getByRole('button', { name, exact: true });
    await expect(button('Bold')).toHaveAttribute('aria-disabled', 'false');
    const inMenu = await labels(page, '.v3-bk-menu');
    expect(inHeader.length).toBeGreaterThan(0);
    expect(inHeader.filter((label) => !inMenu.includes(label)), 'in the header and not in the menu').toEqual([]);
    expect(await keyboardUp(page), 'no keyboard with the menu').toBe(false);

    const press = async (name: string) => {
      // The row of icons scrolls sideways, and a scroll in the frame of the press would close a swatch picker.
      await button(name).scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await button(name).tap();
    };
    const applied = async (name: string, made: string) => {
      await expect(cell.locator(made).first(), name + ' in the cell').toBeAttached();
      expect(await keyboardUp(page), 'no keyboard after ' + name).toBe(false);
    };
    for (const [name, made] of [
      ['Bold', 'strong'],
      ['Italic', 'em'],
    ] as const) {
      await press(name);
      await applied(name, made);
    }
    await press('Text colour');
    await page.locator('.tc-pop [role="radio"]').nth(2).tap();
    await applied('Text colour', '[style*="color"]');
    for (const [name, made] of [
      ['Bulleted list', 'ul li'],
      ['Numbered list', 'ol li'],
    ] as const) {
      await press(name);
      await applied(name, made);
    }
  });
});

/**
 * Issue 520, the check that decides the release: the format buttons are in the header, which is now at the start of the
 * table's scroll. A person editing far down goes back up to it, with the cell open and words selected.
 */
test.describe('back up to the header with a cell open and words selected', () => {
  /** Ministry Time's Detail, a sentence near the end of the list. */
  const CELL = '[data-cell="11:3"]';
  const WORD = 'Zephyr';
  const LINK = 'https://example.com/cue-sheet';
  const FORMATTING = '.v3-ws-top [role="toolbar"][aria-label="Formatting"]';
  const selectionOf = (page: Page) => page.evaluate(() => getSelection()!.toString());

  /** Up to the very top as a person goes: a finger dragged down the table on a touch screen, the wheel with a mouse. */
  async function goUp(page: Page, touch: boolean) {
    const top = async () => (await measure(page)).scrollTop;
    const cdp = touch ? await page.context().newCDPSession(page) : null;
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
      cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 80, y }] });
    if (!touch) await page.mouse.move(640, 400);
    for (let i = 0; i < 40 && (await top()) >= 1; i++) {
      if (cdp) {
        await finger('touchStart', 130);
        for (let y = 160; y <= 400; y += 30) await finger('touchMove', y);
        await finger('touchEnd', 400);
      } else await page.mouse.wheel(0, -500);
      await page.waitForTimeout(250);
    }
  }

  /**
   * prosemirror-view sets a 20 ms timer as an editor gets focus, and that timer puts the editor's own selection back.
   * A selection made with keys before it has run can be overwritten (issue 552). This counts that timer: the 20 ms
   * ones set while the focus event is at an editor.
   */
  async function watchFocusTimer(page: Page) {
    await page.addInitScript(() => {
      const timer = { set: 0, ran: 0 };
      (window as unknown as { focusTimer: typeof timer }).focusTimer = timer;
      const real = window.setTimeout.bind(window);
      let focusing = false;
      // The editor's own focus listener runs between these two.
      document.addEventListener('focus', (event) => (focusing = Boolean((event.target as Element).classList?.contains('ProseMirror'))), true);
      document.addEventListener('focusin', () => (focusing = false), true);
      window.setTimeout = ((run: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        if (!focusing || ms !== 20) return real(run, ms, ...args);
        timer.set++;
        return real(() => {
          timer.ran++;
          run(...args);
        }, ms);
      }) as unknown as typeof window.setTimeout;
    });
  }

  /** The focus timer of the open editor was set, and has run. */
  const focusTimerRan = (page: Page) =>
    page.waitForFunction(() => {
      const { set, ran } = (window as unknown as { focusTimer: { set: number; ran: number } }).focusTimer;
      return set > 0 && ran === set;
    });

  /** Opens the cell, types a word, selects the last two words and goes back up to the header. */
  async function selectAndGoUp(page: Page, size: Size, touch: boolean) {
    if (touch) await fakeKeyboard(page);
    await watchFocusTimer(page);
    await open(page, OPEN, size);
    await page.locator(CELL).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await settle(page);
    if (touch) await twice(page, CELL);
    else await page.locator(CELL).dblclick();
    const editor = page.locator(CELL + ' .ProseMirror');
    await expect(editor).toBeFocused({ timeout: 20_000 });
    await focusTimerRan(page);
    if (touch) await keyboard(page, 336);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
    await page.keyboard.type(' ' + WORD);
    await expect(editor).toContainText(WORD);
    const full = (await editor.textContent())!;
    const selected = full.split(' ').slice(-2).join(' ');
    for (let i = 0; i < selected.length; i++) await page.keyboard.press('Shift+ArrowLeft');
    await settle(page);
    expect(await selectionOf(page), 'the last two words').toBe(selected);
    expect(selected.length, 'some of the words, not all').toBeLessThan(full.length);
    const far = await measure(page);
    expect(far.header!.bottom, 'the header is out of view').toBeLessThanOrEqual(far.wrap.top + 0.5);

    await goUp(page, touch);
    // Nothing pulls the table back down.
    await page.waitForTimeout(500);
    const up = await measure(page);
    expect(up.scrollTop, 'at the very top').toBeLessThan(1);
    expect(up.header!.top, 'the header is in view').toBeGreaterThanOrEqual(up.wrap.top - 0.5);
    expect(up.header!.bottom).toBeLessThanOrEqual(size.height);
    await expect(page.locator(CELL), 'the cell is still open').toHaveAttribute('data-editing', '');
    await expect(editor, 'the typed word is still there').toHaveText(full);
    expect(await selectionOf(page), 'the same words are selected').toBe(selected);
    if (touch) {
      // A pan changes the room the keyboard takes, and back: the line scrolled away stays away.
      await pan(page, 40);
      await pan(page, 0);
      await page.waitForTimeout(500);
      expect((await measure(page)).scrollTop, 'still at the very top after a pan').toBeLessThan(1);
      expect(await selectionOf(page), 'the same words are selected after a pan').toBe(selected);
    }
    return { editor, full, selected };
  }

  /**
   * Closes the open cell and keeps what was typed: Done on the cell bar with a touch keyboard, Enter with a
   * hardware one. Escape would drop it (runsheet 542).
   */
  async function closeCell(page: Page, touch: boolean) {
    if (touch) await page.locator('.v3-cb >> text=Done').tap();
    else await page.keyboard.press('Enter');
    await expect(page.locator(CELL + ' .ProseMirror')).toHaveCount(0);
  }

  for (const [size, touch] of [
    [PHONE, true],
    [{ width: 1280, height: 800 }, false],
  ] as const) {
    test.describe(at(size) + (touch ? ' with touch' : ' with a mouse'), () => {
      test.use({ hasTouch: touch, isMobile: touch });

      const press = (page: Page, selector: string) => (touch ? page.locator(selector).tap() : page.locator(selector).click());

      test('Bold in the header takes exactly the selected words', async ({ page }) => {
        const { editor, full, selected } = await selectAndGoUp(page, size, touch);
        await press(page, FORMATTING + ' button[aria-label="Bold"]');
        const bold = (inside: string) => page.locator(CELL + ' ' + inside + ' strong').allTextContents().then((all) => all.join(''));
        await expect.poll(() => bold('.ProseMirror'), 'only those words are bold').toBe(selected);
        await expect(editor, 'the words are the same').toHaveText(full);
        await closeCell(page, touch);
        expect(await bold('.v3-bk-view'), 'and stay so in the closed cell').toBe(selected);
        await expect(page.locator(CELL + ' .v3-bk-view')).toHaveText(full);
      });

      test('Attach link in the header gives the cell the link and leaves its words', async ({ page }) => {
        const { editor, full } = await selectAndGoUp(page, size, touch);
        await press(page, '.v3-ws-top .v3-wsbar-tools [aria-label="Attach link"]');
        await page.locator('.v3-bk-url').fill(LINK);
        await page.keyboard.press('Enter');
        await expect(page.locator(CELL + ' a.v3-bk-chip')).toHaveAttribute('href', LINK);
        await expect(editor, 'the words and the typed word are unchanged').toHaveText(full);
        await closeCell(page, touch);
        await expect(page.locator(CELL + ' a.v3-bk-chip')).toHaveAttribute('href', LINK);
        await expect(page.locator(CELL + ' .v3-bk-view')).toHaveText(full);
      });
    });
  }
});

/** The strip's own box: the slot takes its height from it. */
const stripBox = (page: Page) => boxOf(page, '.v3-off-strip');

/** Puts a notice of a height in the strip's place, changes its height, or takes it out: the grid measures the place. */
async function notice(page: Page, height: number | null) {
  await page.evaluate((h) => {
    const slot = document.querySelector('.v3-bk-strip')!;
    let box = slot.querySelector<HTMLElement>('[data-test-notice]');
    if (h === null) return box?.remove();
    if (!box) {
      box = slot.appendChild(document.createElement('div'));
      box.dataset.testNotice = '';
      box.style.background = 'var(--sunk)';
    }
    box.style.height = h + 'px';
  }, height);
  await page.waitForTimeout(100);
  await settle(page);
}

test.describe('notices (S1)', () => {
  for (const size of SIZES) {
    for (const [name, route] of [['connection', CONNECTION], ['offline', OFFLINE]] as const) {
      test('the ' + name + ' strip sits under the header at rest and sticks over the headings after, at ' + at(size), async ({ page }) => {
        await open(page, route, size);
        if (route === CONNECTION) await page.context().setOffline(true);
        await page.locator('.v3-off-strip').waitFor();
        await expect(page.locator('.v3-off-strip')).toHaveCount(1);
        const rest = await measure(page);
        const resting = await stripBox(page);
        expect(resting.top, 'under the header\'s bar').toBeGreaterThanOrEqual(rest.header!.top + 40);
        expect(resting.bottom, 'before the headings').toBeLessThanOrEqual(rest.head.top + 0.5);

        await scrollDown(page);
        await scrollTo(page, { left: 300 });
        const down = await measure(page);
        const stuck = await stripBox(page);
        near(down.strip!.top, down.wrap.top, 'at the top');
        near(down.strip!.left, down.wrap.left, 'it stays put sideways');
        expect(stuck.top, 'the notice is in that place').toBeGreaterThanOrEqual(down.strip!.top - 0.5);
        expect(stuck.bottom).toBeLessThanOrEqual(down.strip!.bottom + 0.5);
        near(down.posBar!.top, down.strip!.bottom, 'the position bar is under the strip');
        near(down.head.top, down.posBar!.bottom, 'the headings are under the bar');
      });
    }
  }

  test('in Cards the strip stays in the header', async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    await page.goto('/dev/v3/M24');
    await page.locator('.v3-off-strip').waitFor({ timeout: 120_000 });
    await expect(page.locator('.v3-ws-top .v3-off-strip')).toHaveCount(1);
  });

  for (const size of [PHONE, WIDE]) {
    test('taking the real strip away moves no row on a scrolled table, at ' + at(size), async ({ page }) => {
      await open(page, CONNECTION, size);
      await page.context().setOffline(true);
      await expect(page.locator('.v3-off-strip')).toHaveCount(1);
      await settle(page);
      await scrollDown(page);
      const { row } = await firstShowing(page, 1);
      const rowTop = async () => (await boxOf(page, '.v3-bk-grid tbody tr[data-row="' + (row + 1) + '"]')).top;
      const before = await rowTop();
      await page.context().setOffline(false);
      await expect(page.locator('.v3-off-strip')).toHaveCount(0);
      await settle(page);
      near(await rowTop(), before, 'the row');
    });

    test('a notice that appears, grows and goes moves no row, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      await scrollDown(page);
      const { row } = await firstShowing(page, 1);
      const rowTop = async () => (await boxOf(page, '.v3-bk-grid tbody tr[data-row="' + (row + 2) + '"]')).top;
      const before = await rowTop();
      for (const height of [44, 88, 44, null]) {
        await notice(page, height);
        near(await rowTop(), before, 'with a notice of ' + height);
        const m = await measure(page);
        near(m.head.top, m.wrap.top + (height ?? 0) + m.posBar!.height, 'the headings are under the notice');
      }
    });

    test('a taller notice keeps the line being typed clear of the headings, at ' + at(size), async ({ page }) => {
      await open(page, OPEN, size);
      await scrollDown(page);
      const { row } = await firstShowing(page, 3);
      await page.locator('[data-cell="' + row + ':3"]').dblclick();
      await expect(page.locator('[data-cell="' + row + ':3"] .ProseMirror')).toBeFocused({ timeout: 20_000 });
      await page.keyboard.type('x');
      await notice(page, 160);
      const line = await caretRoom(page);
      expect(line.top, 'below the headings').toBeGreaterThanOrEqual(line.head - 0.5);
    });
  }
});

test.describe('Ctrl or Cmd+Home (S2)', () => {
  for (const [size, motion] of [
    [PHONE, 'no-preference'],
    [LAPTOP, 'reduce'],
    [WIDE, 'no-preference'],
  ] as const) {
    test('goes to the very top and selects the first cell, ' + at(size) + ', motion ' + motion, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await open(page, OPEN, size);
      await scrollDown(page, 300);
      const { row } = await firstShowing(page, 1);
      await page.locator('[data-cell="' + row + ':1"]').click();
      await page.keyboard.press('Control+Home');
      if (motion === 'reduce') {
        await settle(page);
        expect((await measure(page)).scrollTop, 'there at once').toBe(0);
      }
      await expect.poll(async () => (await measure(page)).scrollTop).toBe(0);
      // Nothing scrolls back: the selection's own scroll would have run by now.
      await page.waitForTimeout(400);
      const m = await measure(page);
      expect(m.scrollTop).toBe(0);
      expect(m.header!.top).toBeGreaterThanOrEqual(m.wrap.top - 0.5);
      await expect(page.locator('[data-cell="0:0"]')).toHaveAttribute('data-selected', '');
    });
  }
});

const buttons = (page: Page) =>
  page.getByRole('group', { name: 'View', exact: true }).getByRole('button').evaluateAll((all) =>
    all.map((button) => {
      const css = getComputedStyle(button);
      const box = button.getBoundingClientRect();
      const text = [...button.childNodes].find((node) => node.textContent?.trim())!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const icon = button.querySelector('svg')!.getBoundingClientRect();
      return {
        name: button.textContent!.trim(),
        label: button.getAttribute('aria-label'),
        title: button.getAttribute('title'),
        pressed: button.getAttribute('aria-pressed'),
        font: css.fontSize,
        line: parseFloat(css.lineHeight),
        weight: css.fontWeight,
        lines: range.getClientRects().length,
        icon: Math.round(icon.width),
        width: box.width,
        height: box.height,
        inView: box.left >= 0 && box.right <= window.innerWidth,
        inToggles: Boolean(button.closest('.v3-wsbar-scroll, .v3-day')),
      };
    }),
  );

test.describe('view buttons (C1)', () => {
  for (const size of [{ width: 320, height: 700 }, PHONE, TABLET, LAPTOP, DESKTOP, WIDE]) {
    for (const textSize of [SMALLEST, LARGEST]) {
      for (const [name, route, chosen] of [['editor', OPEN, 'Table'], ['viewer', VIEWER, 'Table'], ['same-day toggles', TOGGLES, 'Cards']] as const) {
        test('say Cards and Table, ' + name + ', ' + at(size) + ', text ' + textSize, async ({ page }) => {
          if (chosen === 'Table') await open(page, route, size, textSize);
          else await openCards(page, route, size, textSize);
          const found = await buttons(page);
          expect(found.map((b) => b.name)).toEqual(['Cards', 'Table']);
          expect(found.map((b) => b.pressed)).toEqual([String(chosen === 'Cards'), String(chosen === 'Table')]);
          expect(found.map((b) => b.weight)).toEqual(chosen === 'Cards' ? ['700', '400'] : ['400', '700']);
          for (const b of found) {
            expect(b).toMatchObject({ label: null, title: null, font: '11px', lines: 1, inView: true, inToggles: false });
            near(b.line, 12.1, 'line height', 0.1);
            expect(b.icon).toBe(size.width < 900 ? 18 : 16);
            expect(b.width).toBeGreaterThanOrEqual(48);
            near(b.height, size.width < 900 ? 44 : 40, 'height', 0.5);
          }
        });
      }
    }
  }
});

/**
 * Rule C3 of the stamped R7 design (issue 351), kept by amendment A4: under 900 px the view buttons are hidden while a
 * text cell is open, and are back as soon as it closes. Every way the grid has of closing a text cell at these widths:
 *
 *  1. Done on the cell bar (onBarMove).
 *  2. Escape (onRichKey).
 *  3. Tab or Shift+Tab into a cell that is not a text cell (onRichKey, go).
 *  4. Previous or Next on the cell bar onto a title or a duration (onBarMove, open).
 *  5. A tap on another cell that is not a text cell (onCellClick).
 *  6. A press anywhere outside the table and the format tools: the header, Key roles, a compare toggle, Show more
 *     columns (onGridBlur and the focusin listener).
 *  7. The browser's Back (useCellHistory).
 *  8. Undo or Redo in the header once the open editor has nothing of its own to step (closeCell, useBulkUndo).
 *  9. Selecting from inside the table without the keyboard: a finger held on another cell (openMenu), a row's grip
 *     (useRowDrag) or the song under an activity's name (openSongFor).
 *
 * Not closing ways here: Enter adds a line on a touch keyboard (under 900 every device is taken for one), checked
 * below; leaving the window keeps the cell open. Not a person's action, so not driven: a reload that removes the open
 * activity or takes away the right to edit (the rows and readOnly effects). The view buttons themselves cannot close
 * it, being hidden, and this flow draws no Finish editing button.
 */
test.describe('view buttons while a text cell is open (C1, exception C3)', () => {
  test.use({ hasTouch: true });

  /** The first activity's Detail. */
  const CELL = '[data-cell="0:3"]';
  const pair = (page: Page) => page.locator('.v3-ws-top .v3-wsbar-lay .v3-wsbar-li');

  async function hidden(page: Page) {
    await expect(pair(page)).toHaveCount(2);
    for (const button of await pair(page).all()) await expect(button).toBeHidden();
  }

  /** Both on screen, with their names whole inside them. */
  async function shown(page: Page) {
    await expect(page.getByRole('group', { name: 'View', exact: true }).getByRole('button')).toHaveText(['Cards', 'Table']);
    for (const button of await pair(page).all()) {
      await expect(button).toBeInViewport({ ratio: 1 });
      const whole = await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const name = el.querySelector('span')!.getBoundingClientRect();
        return name.width > 0 && name.left >= box.left - 0.5 && name.right <= box.right + 0.5 && el.scrollWidth <= el.clientWidth + 0.5;
      });
      expect(whole, 'the name shows in full').toBe(true);
    }
  }

  async function openText(page: Page, cell: string) {
    await twice(page, cell);
    await expect(page.locator(cell + ' .ProseMirror')).toBeFocused({ timeout: 20_000 });
    await hidden(page);
  }

  /** The last column of the table, a team's notes. */
  const lastCell = async (page: Page) => '[data-cell="0:' + ((await page.locator('.v3-bk-grid thead th').count()) - 1) + '"]';

  const WAYS: { name: string; cell?: (page: Page) => Promise<string>; before?: (page: Page) => Promise<void>; close: (page: Page) => Promise<unknown> }[] = [
    { name: 'Done on the cell bar', close: (page) => page.locator('.v3-cb >> text=Done').tap() },
    { name: 'Escape', close: (page) => page.keyboard.press('Escape') },
    { name: 'Tab out of the last column', cell: lastCell, close: (page) => page.keyboard.press('Tab') },
    { name: 'Previous on the cell bar, onto the duration', close: (page) => page.locator('.v3-cb [aria-label="Previous cell"]').tap() },
    { name: 'a tap on another cell', close: (page) => page.locator('[data-cell="1:1"]').tap() },
    { name: 'a tap on the header', close: (page) => page.locator('.v3-ws-top h1').tap() },
    { name: 'the browser Back', close: (page) => page.goBack() },
    {
      name: 'Undo in the header',
      // A change to take back, made and closed: the editor opened after it has no step of its own.
      before: async (page) => {
        await openText(page, CELL);
        await page.keyboard.type(' x');
        await page.locator('.v3-cb >> text=Done').tap();
        await shown(page);
      },
      close: (page) => page.locator('.v3-ws-top .v3-wsbar-tools [aria-label="Undo"]').tap(),
    },
    {
      name: 'a finger held on another cell',
      close: async (page) => {
        await page.locator('[data-cell="1:3"]').dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true });
        await page.locator('.v3-bk-menu').waitFor({ timeout: 5_000 });
      },
    },
    { name: "a row's grip", close: (page) => page.locator('[data-cell="0:0"] .v3-bk-grip').tap() },
    { name: 'the song under an activity name', close: (page) => page.locator('.v3-bk-grid tbody button.v3-bk-song').first().tap() },
  ];

  for (const size of [PHONE, TABLET]) {
    test('hidden while a text cell is open and back however it closes, ' + at(size), async ({ page }) => {
      await test.step('Enter adds a line and closes nothing', async () => {
        await open(page, FOLDED, size);
        await openText(page, CELL);
        await page.keyboard.press('Enter');
        await expect(page.locator(CELL)).toHaveAttribute('data-editing', '');
        await hidden(page);
      });
      for (const way of WAYS) {
        await test.step(way.name, async () => {
          await open(page, FOLDED, size);
          await way.before?.(page);
          const cell = way.cell ? await way.cell(page) : CELL;
          await openText(page, cell);
          await way.close(page);
          await expect(page.locator(cell + ' .ProseMirror'), 'the text cell is closed').toHaveCount(0);
          await shown(page);
        });
      }
    });
  }
});
