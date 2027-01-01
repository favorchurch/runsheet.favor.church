import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { chromium, expect, test, type Browser, type Page } from 'playwright/test';
import { blockMenu, cell, centre, dot, dragDot, hold, holds, marked, note, press, ready, room, saveBar, scrolled, sideways, toService, useCleanPages, zoomOf, zoomTo } from './helpers';

/**
 * Issue 671: the pictures of the states the scripted scenes do not show, each made with real presses and checked
 * before it is taken. One sheet per finding and browser, written to PICTURES_DIR (else .scratch), named by its code.
 *
 *   PICTURES_DIR=OFFICE_ARTIFACTS pnpm exec playwright test -c tests/table-select-671/playwright.config.ts pictures
 */

const OUT = path.resolve(__dirname, '../..', process.env.PICTURES_DIR ?? '.scratch/table-select-671/pictures');
const SECTIONS = '/dev/v3/S671-sections';

const { open, table } = useCleanPages();

type Shot = [label: string, png: Buffer];
/** The app alone: the dev server's own button is no part of it. */
const shot = (page: Page) => page.screenshot({ style: 'nextjs-portal { display: none !important }' });

/**
 * The shots of one finding side by side, each under its words, at their own size. Chromium lays the sheet out:
 * headless WebKit leaves the frames of a tall page unpainted.
 */
async function sheet(browserName: string, code: string, shots: Shot[], across = 2) {
  // Only Chromium takes real touch events: say what stood in for the finger elsewhere.
  if (browserName !== 'chromium' && (code === 'U7-dots' || code === 'U10-tablet')) shots = shots.map(([label, png]) => [label + ' (WebKit: dot drawn by mouse, hold by scripted touch pointer events)', png]);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const figures = shots.map(([label, png]) => '<figure><figcaption>' + label + '</figcaption><img src="data:image/png;base64,' + png.toString('base64') + '"></figure>').join('');
  await page.setContent(
    '<style>body{margin:0;background:#6b6b6b;width:max-content}main{display:grid;grid-template-columns:repeat(' +
      across +
      ',max-content);gap:16px;padding:16px;align-items:start}figure{margin:0;background:#fff}figcaption{font:600 18px sans-serif;padding:8px 10px;max-width:390px}img{display:block}</style><main>' +
      figures +
      '</main>',
  );
  const size = await page.evaluate(() => ({ width: document.body.scrollWidth, height: document.body.scrollHeight }));
  await page.setViewportSize(size);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, code + '-' + browserName + '.png') });
  await browser.close();
}

const times = async (page: Page, key: string, count: number) => {
  for (let i = 0; i < count; i++) await page.keyboard.press(key);
};

/** The box of the note, of the Save bar, and how far the one stands above the other. */
async function aboveBar(page: Page) {
  const said = (await note(page).boundingBox())!;
  const bar = (await page.locator('.v3-dbar').boundingBox())!;
  return { said, gap: Math.round(bar.y - (said.y + said.height)) };
}

test('U5 390: a cleared block with activity names says so, 14px above the Save bar and to a screen reader', async ({ browser, baseURL, browserName }) => {
  const scene = await table(browser, baseURL, 390, { path: '/dev/v3/S671-cleared' });
  await expect(note(scene)).toHaveText('Activity names stay.');
  await expect(cell(scene, '0:0')).toHaveAttribute('data-rg', /./);
  await expect(saveBar(scene)).toContainText('changes');
  const inScene = await shot(scene);

  const page = await table(browser, baseURL, 390);
  await ready(page);
  await press(page, '0:0');
  // Down to the rows the Save bar comes to lie over, so the bar is what holds the note.
  await times(page, 'Shift+ArrowDown', 6);
  await times(page, 'Shift+ArrowRight', 3);
  await expect(marked(page)).toHaveCount(28);
  const name = await holds(page, '0:0');
  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '0:1')).toMatch(/^0 /);
  await expect(cell(page, '0:3')).not.toContainText('Service Producer');
  expect(await holds(page, '0:0')).toBe(name);
  await expect(page.getByRole('status').filter({ hasText: 'Activity names stay.' })).toHaveCount(1);
  await expect(saveBar(page)).toContainText('changes');
  await expect.poll(async () => (await aboveBar(page)).gap).toBe(14);
  const { said } = await aboveBar(page);
  expect(said.x).toBeGreaterThanOrEqual(0);
  expect(said.x + said.width).toBeLessThanOrEqual(390);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await sheet(browserName, 'U5-note-390', [
    ['The scene S671-cleared at 390', inScene],
    ['Real presses: Delete on a block down to the Save bar', await shot(page)],
  ]);
});

test('U7: a finger grows a block by its 14px dots, and press and hold opens the menu with them hidden', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const { width, from, to, held, cells } of [
    { width: 390, from: '0:3', to: '2:3', held: '1:3', cells: 3 },
    { width: 1440, from: '5:2', to: '7:4', held: '6:3', cells: 9 },
  ]) {
    const page = await table(browser, baseURL, width, { touch: true });
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await cell(page, from).tap({ position: { x: 8, y: 8 } });
    await dragDot(page, browserName, 'end', to);
    await expect(marked(page)).toHaveCount(cells);
    for (const end of ['start', 'end'] as const) {
      await expect(dot(page, end)).toBeVisible();
      const circle = (await dot(page, end).boundingBox())!;
      expect([circle.width, circle.height]).toEqual([14, 14]);
    }
    shots.push([width + ', touch: the block and its two dots', await shot(page)]);
    await hold(page, browserName, held);
    await expect(blockMenu(page)).toHaveAccessibleName(cells + ' selected cells');
    await expect(marked(page)).toHaveCount(cells);
    for (const end of ['start', 'end'] as const) await expect(dot(page, end)).toHaveCount(0);
    shots.push([width + ', press and hold: the menu, no dots', await shot(page)]);
  }
  await sheet(browserName, 'U7-dots', shots);
});

/** The row of the table that holds the activity or section of this name. */
async function rowOf(page: Page, name: string) {
  const at = await page.locator('.v3-bk-grid tbody tr[data-row]').evaluateAll((rows, wanted) => rows.findIndex((row) => row.querySelector('textarea')?.value === wanted), name);
  expect(at, name).toBeGreaterThanOrEqual(0);
  return at;
}
const headings = (page: Page) => page.locator('.v3-bk-grid tbody tr.v3-bk-sec');

test('U8: a block passes over section headings, which keep title and set time on Clear and take no paste', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 1440, { path: SECTIONS });
  await ready(page);
  const fast = await rowOf(page, 'Fast Songs');
  const joy = await rowOf(page, 'The Joy');
  const welcome = await rowOf(page, 'Welcome');
  const mc1 = await rowOf(page, 'MC1');
  expect(welcome).toBe(joy + 1);
  await expect(headings(page).locator('textarea').filter({ hasText: /^(Fast Songs|Welcome)$/ })).toHaveCount(2);
  // Titles and set times. The "min free" beside a set time is counted from the songs' minutes, so it moves with them.
  const heads = async () => [await holds(page, fast + ':0'), (await holds(page, fast + ':1')).replace(/\d+ min (free|over)$/, ''), await holds(page, welcome + ':0'), await holds(page, welcome + ':1')];
  const before = await heads();
  // Fast Songs is a section whose set time is 9:15 AM.
  expect(before[1]).toContain('9:15');

  await press(page, fast + ':0');
  await press(page, mc1 + ':3', { modifiers: ['Shift'] });
  const cells = (mc1 - fast + 1) * 4;
  await expect(marked(page)).toHaveCount(cells);
  await expect(cell(page, welcome + ':0')).toHaveAttribute('data-rg', /./);
  const shots: Shot[] = [['Selected over two section headings', await shot(page)]];

  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(cells);
  shots.push(['Copied', await shot(page)]);

  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, fast + 1 + ':1')).toMatch(/^0 /);
  expect(await heads()).toEqual(before);
  shots.push(['Cleared: headings keep their title and set time', await shot(page)]);
  // The note lies over the Welcome heading until it leaves.
  await expect(note(page)).toHaveCount(0);
  expect(await heads()).toEqual(before);
  // The Welcome heading stands clear of the Save bar for this one.
  await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollBy(0, 200));
  await expect(cell(page, welcome + ':0')).toBeInViewport({ ratio: 1 });
  shots.push(['Cleared, after the note left', await shot(page)]);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
  // Two activities' names and lengths, pasted one row lower: the second line falls on the Welcome heading.
  await press(page, joy - 1 + ':0');
  await press(page, joy + ':1', { modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+c');
  await press(page, joy + ':0');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(note(page)).toHaveText('2 cells take no paste. Left as they were.');
  await expect.poll(() => holds(page, joy + ':0')).toContain('Angels Medley');
  expect(await heads()).toEqual(before);
  shots.push(['Pasted onto: the heading takes none of it', await shot(page)]);
  await expect(note(page)).toHaveCount(0);
  expect(await heads()).toEqual(before);
  shots.push(['Pasted onto, after the note left', await shot(page)]);

  const phone = await table(browser, baseURL, 390, { path: SECTIONS });
  await ready(phone);
  await press(phone, (await rowOf(phone, 'The Joy')) + ':0');
  await times(phone, 'Shift+ArrowDown', 2);
  await times(phone, 'Shift+ArrowRight', 1);
  await expect(marked(phone)).toHaveCount(6);
  await expect(cell(phone, (await rowOf(phone, 'Welcome')) + ':0')).toHaveAttribute('data-rg', /./);
  shots.push(['390: selected over a heading', await shot(phone)]);
  await sheet(browserName, 'U8-headings', shots);
});

test('U9: a scrolled block, a drag held at an edge, and a block at zoom 60% and 200%, Activity pinned and not', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const width of [1440, 390]) {
    const page = await table(browser, baseURL, width);
    await press(page, '5:0');
    await times(page, 'Shift+ArrowDown', 3);
    await page.keyboard.press('Shift+ControlOrMeta+ArrowRight');
    await expect(marked(page)).toHaveCount(36);
    await expect.poll(async () => (await scrolled(page)).left).toBeGreaterThan(100);
    shots.push([width + ': a block, the table scrolled to its far end', await shot(page)]);
  }

  const drag = await table(browser, baseURL, 1440);
  const start = await centre(drag, '0:1');
  const wrap = (await drag.locator('.v3-bk-wrap').boundingBox())!;
  const foot = (await drag.locator('.v3-bk-foot').boundingBox())!;
  await drag.mouse.move(start.x, start.y);
  await drag.mouse.down();
  await drag.mouse.move(wrap.x + wrap.width - 4, Math.min(wrap.y + wrap.height, foot.y) - 4, { steps: 8 });
  await expect.poll(async () => (await scrolled(drag)).left).toBeGreaterThan(100);
  await expect.poll(async () => (await scrolled(drag)).top).toBeGreaterThan(100);
  // The block has followed the pointer to rows and columns that were out of view as the drag began.
  await expect.poll(() => marked(drag).evaluateAll((cells) => cells.map((el) => el.getAttribute('data-cell')!.split(':').map(Number)).reduce((far, [r, c]) => [Math.max(far[0], r), Math.max(far[1], c)], [0, 0]))).toEqual([expect.any(Number), 8]);
  // Eight rows and four columns were in view at most: more than that is marked now.
  expect(await marked(drag).count()).toBeGreaterThan(40);
  shots.push(['1440: a drag still held at the corner, which has scrolled the table', await shot(drag)]);
  await drag.mouse.up();
  await sheet(browserName, 'U9-scrolled', shots);

  const zoomed: Shot[] = [];
  // At 60% the whole table fits 1440: 1000 wide still has columns to scroll to.
  for (const [width, scale] of [[1000, 0.6], [1440, 2]] as const) {
    for (const pinned of [true, false]) {
      const page = await table(browser, baseURL, width);
      if (!pinned) await page.getByRole('button', { name: 'Pin the Activity column' }).click();
      await zoomTo(page, scale);
      await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTo(0, 0));
      await press(page, '0:1');
      // The grid brings a newly selected cell into view 50ms later: keys sent before that are scrolled back to it.
      await page.waitForTimeout(200);
      await times(page, 'Shift+ArrowDown', 2);
      await page.keyboard.press('Shift+ControlOrMeta+ArrowRight');
      await expect(marked(page)).toHaveCount(24);
      expect(await zoomOf(page)).toBeCloseTo(scale, 1);
      await expect
        .poll(async () => (await scrolled(page)).left, { timeout: 8000, message: width + ' ' + scale + ' ' + pinned + ' ' + (await page.locator('.v3-bk-wrap').evaluate((el) => JSON.stringify([el.scrollLeft, el.scrollWidth, el.clientWidth, [...el.querySelectorAll('[data-rg]')].map((c) => c.getAttribute('data-cell')).pop()]))) })
        .toBeGreaterThan(50);
      const edge = (await page.locator('.v3-bk-wrap').boundingBox())!.x;
      const activity = (await cell(page, '0:0').boundingBox())!.x;
      // Pinned, the Activity column stands at the table's edge; else it has scrolled away.
      if (pinned) expect(Math.abs(activity - edge)).toBeLessThan(2);
      else expect(activity).toBeLessThan(edge - 50);
      zoomed.push([width + ' at ' + scale * 100 + '%, Activity ' + (pinned ? 'pinned' : 'not pinned'), await shot(page)]);
    }
  }
  await sheet(browserName, 'U9-zoom', zoomed);
});

test('U10 820: a block, its menu and the cleared state on a tablet', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 820, { touch: true });
  await ready(page);
  await cell(page, '5:0').tap({ position: { x: 8, y: 8 } });
  await dragDot(page, browserName, 'end', '8:3');
  await expect(marked(page)).toHaveCount(16);
  const shots: Shot[] = [['820x1180: a block', await shot(page)]];
  await hold(page, browserName, '6:3');
  await expect(blockMenu(page)).toHaveAccessibleName('16 selected cells');
  shots.push(['820x1180: its menu', await shot(page)]);
  const name = await holds(page, '5:0');
  await blockMenu(page).getByRole('button', { name: 'Clear', exact: true }).tap();
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '5:1')).toMatch(/^0 /);
  await expect(cell(page, '6:3')).not.toContainText('Welcome');
  expect(await holds(page, '5:0')).toBe(name);
  await expect(saveBar(page)).toContainText('changes');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  shots.push(['820x1180: cleared', await shot(page)]);
  await sheet(browserName, 'U10-tablet', shots, 3);
});

/**
 * The editor's Table both before and after this change has: the three services of the same day (issue 670). BEFORE
 * is what it measured at the merge base with main, e21c5f65. ROOM_BEFORE_URL, a server of that commit, measures it
 * again.
 */
const ROOM_SCENE = '/dev/v3/S670-tabs?view=bulk';
const BEFORE: Record<number, { room: number; whole: number }> = {
  390: { room: 512, whole: 6 },
  820: { room: 848, whole: 10 },
  1440: { room: 564, whole: 8 },
};

/** AC2's numbers of the handoff for /dev/v3/S671-table, as select.pw.ts holds them. */
const AC2: Record<number, { room: number; whole: number }> = {
  390: { room: 573, whole: 7 },
  820: { room: 909, whole: 10 },
  1440: { room: 625, whole: 8 },
};

async function roomAt(browser: Browser, url: string | undefined, width: number, path: string) {
  const page = await open(browser, url, width, { touch: width < 900, path });
  if (!(await page.locator('.v3-bk-grid').isVisible())) await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(cell(page, '0:0')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await ready(page);
  return room(page);
}

test('U10 room: the table has no less room than before this change at 390, 820 and 1440', async ({ browser, baseURL, browserName }) => {
  const measured: Record<number, unknown> = {};
  for (const width of [390, 820, 1440]) {
    const before = process.env.ROOM_BEFORE_URL ? await roomAt(browser, process.env.ROOM_BEFORE_URL, width, ROOM_SCENE) : BEFORE[width];
    const now = await roomAt(browser, baseURL, width, ROOM_SCENE);
    const drawn = await roomAt(browser, baseURL, width, '/dev/v3/S671-table');
    measured[width] = { before, now, s671Table: drawn };
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, 'U10-room-' + browserName + '.json'), JSON.stringify(measured, null, 1));
    expect.soft(before, 'recorded before, ' + width).toEqual(BEFORE[width]);
    expect(Math.min(before.room, before.whole), 'measured before, ' + width).toBeGreaterThan(0);
    expect(drawn).toEqual(AC2[width]);
    expect(now.room).toBeGreaterThanOrEqual(before.room);
    expect(now.whole).toBeGreaterThanOrEqual(before.whole);
  }
});

const actions = (page: Page) => page.getByRole('group', { name: / cell and row actions for / });
/** What a row holds, without its start time: that is counted from the rows above it, so it moves with their minutes. */
const row = (page: Page, at: number) => Promise.all([0, 1, 2, 3, 4].map(async (col) => (await holds(page, at + ':' + col)).replace(/\d{1,2}:\d{2} [AP]M/g, '')));

test('U11 1440: a deleted row is left alone by Clear and bold, and a new row in a cleared block keeps its name', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 1440);
  await ready(page);
  await expect(cell(page, '8:3').locator('li').first()).toBeVisible();
  const original = await row(page, 6);
  await cell(page, '6:0').click({ button: 'right', position: { x: 8, y: 8 } });
  await actions(page).getByRole('button', { name: 'Delete activity' }).click();
  await expect(page.locator('.v3-bk-grid tbody tr[data-row]').nth(6)).toHaveClass(/v3-dm-deleted/);
  const deleted = await row(page, 6);
  const boldIn = (at: number) => page.locator('.v3-bk-grid tbody tr[data-row]').nth(at).locator('strong').count();
  const boldBefore = await boldIn(6);
  expect(deleted[1]).toMatch(/^3 /);

  await press(page, '5:0');
  await press(page, '8:4', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(20);
  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '5:1')).toMatch(/^0 /);
  await expect.poll(() => holds(page, '7:1')).toMatch(/^0 /);
  expect(await row(page, 6)).toEqual(deleted);
  const shots: Shot[] = [['9AM: cleared around the deleted MC1', await shot(page)]];
  // A deleted row draws what is stored, so only Restore shows that nothing was written to it.
  const restore = async (label: string) => {
    await page.locator('.v3-bk-grid tbody tr[data-row]').nth(6).getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('.v3-bk-grid tbody tr[data-row]').nth(6)).not.toHaveClass(/v3-dm-deleted/);
    expect(await row(page, 6)).toEqual(original);
    expect(await boldIn(6)).toBe(boldBefore);
    shots.push([label, await shot(page)]);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.locator('.v3-bk-grid tbody tr[data-row]').nth(6)).toHaveClass(/v3-dm-deleted/);
  };
  await restore('9AM: MC1 restored after the clear, as it was');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(page, '5:4').locator('.v3-bk-view')).toContainText('Electric');
  await press(page, '5:3');
  await press(page, '8:4', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(8);
  await page.keyboard.press('ControlOrMeta+b');
  await expect(cell(page, '5:4').locator('.v3-bk-view strong').first()).toBeVisible();
  expect(await boldIn(6)).toBe(boldBefore);
  expect(await row(page, 6)).toEqual(deleted);
  shots.push(['9AM: bold around the deleted MC1', await shot(page)]);
  await restore('9AM: MC1 restored after bold, as it was');

  // 11 AM is new from a template. A row added now, inside the block.
  await toService(page, '11AM');
  await cell(page, '5:0').click({ button: 'right', position: { x: 8, y: 8 } });
  await actions(page).getByRole('button', { name: 'Insert below' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Offering');
  await page.keyboard.press('Enter');
  await expect.poll(() => holds(page, '6:0')).toContain('Offering');
  await press(page, '6:1');
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await press(page, '6:3');
  await page.keyboard.press('F2');
  await page.keyboard.type('Buckets ready');
  // Closed before the block: a click while a cell is open opens the clicked one, and Escape in a text cell drops
  // what was typed. The People cell keeps it, and its list closes on Escape.
  await press(page, '5:2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.v3-bk-grid [data-editing]')).toHaveCount(0);
  await expect(cell(page, '6:3')).toContainText('Buckets ready');
  await expect.poll(() => holds(page, '6:1')).toMatch(/^5 /);
  shots.push(['11AM: a new row Offering, before the clear', await shot(page)]);
  await press(page, '5:0');
  await press(page, '7:3', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(12);
  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '6:1')).toMatch(/^0 /);
  await expect(cell(page, '6:3')).not.toContainText('Buckets ready');
  expect(await holds(page, '6:0')).toMatch(/^Offering /);
  shots.push(['11AM: cleared, the new row keeps its name', await shot(page)]);
  await sheet(browserName, 'U11-rows', shots);
});

test('U12 390: a block with people and a song pastes into another service', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 390);
  await ready(page);
  await press(page, '5:0');
  await times(page, 'Shift+ArrowDown', 2);
  await times(page, 'Shift+ArrowRight', 2);
  await expect(marked(page)).toHaveCount(9);
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(9);
  const shots: Shot[] = [['390, 9AM: copied', await shot(page)]];
  await toService(page, '11AM');
  await expect(cell(page, '5:2')).not.toContainText('Ana Lopez');
  await press(page, '5:0');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(cell(page, '5:2')).toContainText('Ana Lopez');
  await expect.poll(() => holds(page, '5:0')).toContain('Morning Mercies');
  await expect(marked(page)).toHaveCount(9);
  await expect(saveBar(page)).toContainText('changes');
  await page.locator('.v3-bk-wrap').evaluate((el) => (el.scrollLeft = 0));
  shots.push(['390, 11AM: pasted, people and song', await shot(page)]);
  await sheet(browserName, 'U12-paste-390', shots);
});
