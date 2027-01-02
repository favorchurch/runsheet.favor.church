import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { chromium, expect, test, type Browser, type Page } from 'playwright/test';
import { HEIGHTS, blockMenu, cell, centre, dot, dragDot, edge, footBelow, hold, holds, marked, note, pasted, playedKey, press, ready, room, saveBar, scrolled, sideways, toService, useCleanPages, zoomOf, zoomTo } from './helpers';

/**
 * Issue 671: the pictures of the states the scripted scenes do not show, each made with real presses and checked
 * before it is taken. A sheet per finding, and per browser for those in IN_BOTH, written to PICTURES_DIR (else
 * .scratch), named by its code.
 *
 *   PICTURES_DIR=OFFICE_ARTIFACTS pnpm exec playwright test -c tests/table-select-671/playwright.config.ts pictures
 */

const OUT = path.resolve(__dirname, '../..', process.env.PICTURES_DIR ?? '.scratch/table-select-671/pictures');
const SECTIONS = '/dev/v3/S671-sections';

const { open, table } = useCleanPages();

type Shot = [label: string, png: Buffer];
const IN_BOTH = ['U18-', 'U21-', 'U23-'];
/** The app alone: the dev server's own button is no part of it. */
const shot = (page: Page) => page.screenshot({ style: 'nextjs-portal { display: none !important }' });

/**
 * The shots of one finding side by side, each under its words, at their own size. Chromium lays the sheet out:
 * headless WebKit leaves the frames of a tall page unpainted.
 */
async function sheet(browserName: string, code: string, shots: Shot[], across = 2) {
  // The run keeps 24 files at most: WebKit draws the sheets where it can differ, and runs every check.
  if (browserName !== 'chromium' && !IN_BOTH.some((name) => code.startsWith(name))) return;
  // Only Chromium takes real touch events: say what stood in for the finger elsewhere.
  if (browserName !== 'chromium' && code === 'U18-dots') shots = shots.map(([label, png]) => [label + ' (WebKit: dot drawn by mouse)', png]);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const figures = shots.map(([label, png]) => '<figure><figcaption>' + label + '</figcaption><img src="data:image/png;base64,' + png.toString('base64') + '"></figure>').join('');
  await page.setContent(
    '<style>body{margin:0;background:#6b6b6b;width:max-content}main{display:grid;grid-template-columns:repeat(' +
      across +
      ',max-content);gap:16px;padding:16px;align-items:start;justify-items:start}figure{margin:0;background:#fff}figcaption{font:600 18px sans-serif;padding:8px 10px;box-sizing:border-box;width:0;min-width:100%}img{display:block}</style><main>' +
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

/** Scrolls the table so that this row stands right under the headings. */
const toTop = (page: Page, at: number) =>
  page.locator('.v3-bk-wrap').evaluate((el, row) => {
    const top = el.querySelector('[data-cell="' + row + ':0"]')!.getBoundingClientRect().top;
    el.scrollBy(0, top - el.querySelector('thead th')!.getBoundingClientRect().bottom);
  }, at);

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
    ['390x844, scene S671-cleared. Rule: the note names what stayed.', inScene],
    ['390x844, Delete on a block down to the Save bar. Rule: note 14px above the bar; measured 14px.', await shot(page)],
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
    shots.push([width + 'x' + HEIGHTS[width] + ', coarse pointer. Rule: two 14px corner dots show and grow the block.', await shot(page)]);
    await hold(page, browserName, held);
    await expect(blockMenu(page)).toHaveAccessibleName(cells + ' selected cells');
    await expect(marked(page)).toHaveCount(cells);
    for (const end of ['start', 'end'] as const) await expect(dot(page, end)).toHaveCount(0);
    shots.push([width + 'x' + HEIGHTS[width] + ', press and hold. Rule: the menu opens and the dots are hidden.', await shot(page)]);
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
  const shots: Shot[] = [['1440x900, selected. Rule: a block passes over section headings.', await shot(page)]];

  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(cells);
  expect((await edge(page, fast + ':0')).top).toBe('2px dashed');
  shots.push(['1440x900, copied. Rule: the copied block is 2px dashed.', await shot(page)]);

  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, fast + 1 + ':1')).toMatch(/^0 /);
  expect(await heads()).toEqual(before);
  shots.push(['1440x900, cleared. Rule: a heading keeps its title and set time.', await shot(page)]);
  // The note lies over the Welcome heading until it leaves.
  await expect(note(page)).toHaveCount(0);
  expect(await heads()).toEqual(before);
  // The Welcome heading stands clear of the Save bar for this one.
  await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollBy(0, 200));
  await expect(cell(page, welcome + ':0')).toBeInViewport({ ratio: 1 });
  shots.push(['1440x900, cleared, after the note left. Rule: a heading keeps its title and set time.', await shot(page)]);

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
  shots.push(['1440x900, pasted onto. Rule: "2 cells take no paste. Left as they were."', await shot(page)]);
  await expect(note(page)).toHaveCount(0);
  expect(await heads()).toEqual(before);
  shots.push(['1440x900, pasted onto, after the note left. Rule: the heading is as it was.', await shot(page)]);

  const phone = await table(browser, baseURL, 390, { path: SECTIONS });
  await ready(phone);
  await press(phone, (await rowOf(phone, 'The Joy')) + ':0');
  await times(phone, 'Shift+ArrowDown', 2);
  await times(phone, 'Shift+ArrowRight', 1);
  await expect(marked(phone)).toHaveCount(6);
  await expect(cell(phone, (await rowOf(phone, 'Welcome')) + ':0')).toHaveAttribute('data-rg', /./);
  shots.push(['390x844, selected. Rule: a block passes over section headings.', await shot(phone)]);
  await sheet(browserName, 'U8-headings', shots);
});

test('U27 390: headings in a block are copied, cleared and pasted onto', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 390, { path: SECTIONS });
  await ready(page);
  const joy = await rowOf(page, 'The Joy');
  const welcome = await rowOf(page, 'Welcome');
  const heads = async () => [await holds(page, welcome + ':0'), await holds(page, welcome + ':1')];
  const before = await heads();
  const select = async () => {
    await press(page, joy - 1 + ':0');
    await times(page, 'Shift+ArrowDown', 2);
    await times(page, 'Shift+ArrowRight', 1);
    await expect(marked(page)).toHaveCount(6);
    await expect(cell(page, welcome + ':0')).toHaveAttribute('data-rg', /./);
  };

  // The block's rows and the heading stand high, clear of the note and the Save bar.
  const high = async () => {
    await toTop(page, joy - 1);
    await expect(cell(page, welcome + ':0')).toBeInViewport({ ratio: 1 });
  };
  await select();
  await high();
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(6);
  const shots: Shot[] = [['390x844, copied over the Welcome heading. Rule: a block passes over headings.', await shot(page)]];

  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  expect(await heads()).toEqual(before);
  await expect(note(page)).toHaveCount(0);
  await high();
  shots.push(['390x844, cleared, after the note left. Rule: the heading keeps its title and set time.', await shot(page)]);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
  // Two activities, pasted one row lower: the second line falls on the Welcome heading. By keys: the first cell of
  // the block is still the selected one, and a click on the selected cell would open it.
  await page.keyboard.press('Escape');
  await times(page, 'Shift+ArrowDown', 1);
  await times(page, 'Shift+ArrowRight', 1);
  await expect(marked(page)).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(4);
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, joy + ':0')).toHaveAttribute('data-selected', '');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(note(page)).toHaveText('2 cells take no paste. Left as they were.');
  expect(await heads()).toEqual(before);
  shots.push(['390x844, pasted onto the heading. Rule: "2 cells take no paste. Left as they were."', await shot(page)]);
  await expect(note(page)).toHaveCount(0);
  await high();
  shots.push(['390x844, pasted onto, after the note left. Rule: the heading is as it was.', await shot(page)]);
  await sheet(browserName, 'U27-headings-390', shots, 4);
});

test('U9: a scrolled block, and a drag held at an edge', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const width of [1440, 390]) {
    const page = await table(browser, baseURL, width);
    await press(page, '5:0');
    await times(page, 'Shift+ArrowDown', 3);
    await page.keyboard.press('Shift+ControlOrMeta+ArrowRight');
    await expect(marked(page)).toHaveCount(36);
    await expect.poll(async () => (await scrolled(page)).left).toBeGreaterThan(100);
    shots.push([width + 'x' + HEIGHTS[width] + ': a block to the far edge. Rule: Shift+Ctrl+Right scrolls the table on.', await shot(page)]);
  }

  const drag = await table(browser, baseURL, 1440);
  const start = await centre(drag, '0:1');
  const wrap = (await drag.locator('.v3-bk-wrap').boundingBox())!;
  const foot = await footBelow(drag);
  await drag.mouse.move(start.x, start.y);
  await drag.mouse.down();
  await drag.mouse.move(wrap.x + wrap.width - 4, Math.min(wrap.y + wrap.height, foot.y) - 4, { steps: 8 });
  await expect.poll(async () => (await scrolled(drag)).left).toBeGreaterThan(100);
  await expect.poll(async () => (await scrolled(drag)).top).toBeGreaterThan(100);
  // The block has followed the pointer to rows and columns that were out of view as the drag began.
  await expect.poll(() => marked(drag).evaluateAll((cells) => cells.map((el) => el.getAttribute('data-cell')!.split(':').map(Number)).reduce((far, [r, c]) => [Math.max(far[0], r), Math.max(far[1], c)], [0, 0]))).toEqual([expect.any(Number), 8]);
  // Eight rows and four columns were in view at most: more than that is marked now.
  expect(await marked(drag).count()).toBeGreaterThan(40);
  shots.push(['1440x900: a drag still held at the corner. Rule: dragging near an edge scrolls the table on.', await shot(drag)]);
  await drag.mouse.up();
  await sheet(browserName, 'U9-scrolled', shots);
});

test('U19: a block at table zoom 60% and 200% at 390, 820 and 1440, Activity pinned and not', async ({ browser, baseURL, browserName }) => {
  test.setTimeout(300_000);
  const shots: Shot[] = [];
  for (const width of [390, 820, 1440]) {
    for (const asked of [0.6, 2]) {
      for (const pinned of [true, false]) {
        const page = await table(browser, baseURL, width);
        await ready(page);
        const pin = page.getByRole('button', { name: 'Pin the Activity column' });
        if (!pinned) await pin.click();
        await expect(pin).toHaveAttribute('aria-pressed', String(pinned));
        // The table goes no smaller than the scale at which all of it fits the width (zoomModel.clampScale).
        const fit = await page.locator('.v3-bk-wrap').evaluate((el) => Math.min(1, el.clientWidth / el.querySelector<HTMLTableElement>('.v3-bk-grid')!.offsetWidth));
        const reached = Math.max(asked, fit);
        await press(page, '0:1');
        await times(page, 'Shift+ArrowDown', 2);
        await times(page, 'Shift+ArrowRight', 2);
        await expect(marked(page)).toHaveCount(9);
        // The grid brings a newly selected cell into view 50ms later.
        await page.waitForTimeout(200);
        await zoomTo(page, reached);
        if (reached !== asked) {
          // Further out, as a person would try: the table stays at the scale that fits.
          for (let i = 0; i < 4; i++) await page.locator('.v3-bk-wrap').dispatchEvent('wheel', { deltaY: 25, ctrlKey: true, clientX: 200, clientY: 500 });
          await page.waitForTimeout(200);
          expect(await zoomOf(page)).toBeCloseTo(reached, 3);
        }
        // Across by one Activity column, so that a column that is not pinned is gone from view.
        const left = await page.locator('.v3-bk-wrap').evaluate((el) => {
          el.scrollTo(Math.ceil(el.querySelector('thead th')!.getBoundingClientRect().width) + 1, 0);
          return el.scrollLeft;
        });
        await page.waitForTimeout(200);
        const percent = Math.round(reached * 100) + '%';
        const chip = page.locator('.v3-wsbar-zoom', { hasText: '%' });
        if (percent === '100%') await expect(chip).toHaveCount(0);
        else {
          await expect(chip).toHaveText(percent);
          await expect(chip).toBeInViewport({ ratio: 1 });
        }
        await expect(marked(page)).toHaveCount(9);
        const frame = (await page.locator('.v3-bk-wrap').boundingBox())!.x;
        const activity = (await cell(page, '0:0').boundingBox())!.x;
        if (pinned) expect(Math.abs(activity - frame)).toBeLessThan(2);
        else expect(Math.abs(activity - (frame - left))).toBeLessThan(2);
        const why =
          reached !== asked
            ? ' ' + asked * 100 + '% cannot be reached here: the whole table fits the width at ' + percent + ', the smallest zoom.' + (percent === '100%' ? ' At 100% no zoom chip shows.' : '')
            : '';
        const across = left > 1 ? 'scrolled across ' + Math.round(left) + 'px' : 'nothing to scroll across';
        shots.push([width + 'x' + HEIGHTS[width] + ', zoom ' + percent + ', Activity ' + (pinned ? 'pinned' : 'not pinned') + ', ' + across + '. Rule: the block holds at this zoom.' + why, await shot(page)]);
      }
    }
  }
  // Twelve shots a narrow width and four the wide one: two sheets, so that the chip stays readable.
  await sheet(browserName, 'U19-zoom-390-820', shots.slice(0, 8), 4);
  await sheet(browserName, 'U19-zoom-1440', shots.slice(8), 2);
});

test('U10 820: a block, its menu and the cleared state on a tablet', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 820, { touch: true });
  await ready(page);
  await cell(page, '5:0').tap({ position: { x: 8, y: 8 } });
  await dragDot(page, browserName, 'end', '8:3');
  await expect(marked(page)).toHaveCount(16);
  const shots: Shot[] = [['820x1180: a block. Rule: a finger grows it by the corner dot.', await shot(page)]];
  await hold(page, browserName, '6:3');
  await expect(blockMenu(page)).toHaveAccessibleName('16 selected cells');
  for (const end of ['start', 'end'] as const) await expect(dot(page, end)).toHaveCount(0);
  shots.push(['820x1180: press and hold. Rule: the menu of the block, dots hidden.', await shot(page)]);
  const name = await holds(page, '5:0');
  await blockMenu(page).getByRole('button', { name: 'Clear contents', exact: true }).tap();
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '5:1')).toMatch(/^0 /);
  await expect(cell(page, '6:3')).not.toContainText('Welcome');
  expect(await holds(page, '5:0')).toBe(name);
  await expect(saveBar(page)).toContainText('changes');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  shots.push(['820x1180: cleared. Rule: names stay, and the note says so.', await shot(page)]);
  await sheet(browserName, 'U10-tablet', shots, 3);
});

/**
 * The editor's Table both before and after this change has: the three services of the same day (issue 670). `before`
 * is what it measured at the merge base with main, ccad4980, and `now` on this branch: 61px more since issue 758 took
 * away the strip that counted changes above the table. ROOM_BEFORE_URL, a server of
 * that commit, measures `before` again and draws the two side by side.
 */
const NUMBERS = path.resolve(__dirname, '../..', '.scratch/table-select-671');
const ROOM_SCENE = '/dev/v3/S670-tabs?view=bulk';
const ROOM: Record<number, Record<'before' | 'now', { room: number; whole: number }>> = {
  390: { before: { room: 512, whole: 6 }, now: { room: 573, whole: 7 } },
  820: { before: { room: 848, whole: 10 }, now: { room: 909, whole: 10 } },
  1440: { before: { room: 564, whole: 8 }, now: { room: 625, whole: 8 } },
};

/** AC2's numbers of the handoff for /dev/v3/S671-table, which the merge base does not have, as select.pw.ts holds them. */
const AC2: Record<number, { room: number; whole: number }> = {
  390: { room: 573, whole: 7 },
  820: { room: 909, whole: 10 },
  1440: { room: 625, whole: 8 },
};

async function tableAt(browser: Browser, url: string | undefined, width: number, path: string) {
  const page = await open(browser, url, width, { touch: width < 900, path });
  if (!(await page.locator('.v3-bk-grid').isVisible())) await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(cell(page, '0:0')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await ready(page);
  return page;
}

test('U29 U10 room: the table has no less room than before this change at 390, 820 and 1440', async ({ browser, baseURL, browserName }) => {
  const measured: Record<number, unknown> = {};
  const shots: Shot[] = [];
  for (const width of [390, 820, 1440]) {
    const recorded = ROOM[width];
    let before = recorded.before;
    const beforeUrl = process.env.ROOM_BEFORE_URL;
    const size = width + 'x' + HEIGHTS[width];
    const words = (at: { room: number; whole: number }) => 'height under the headings ' + at.room + 'px, ' + at.whole + ' whole activities';
    if (beforeUrl) {
      const old = await tableAt(browser, beforeUrl, width, ROOM_SCENE);
      before = await room(old);
      shots.push([size + ', BEFORE (merge base ccad4980): ' + words(before) + '.', await shot(old)]);
    }
    const page = await tableAt(browser, baseURL, width, ROOM_SCENE);
    const now = await room(page);
    shots.push([size + ', NOW: ' + words(now) + '. Rule: no less room than before.', await shot(page)]);
    const drawn = await room(await tableAt(browser, baseURL, width, '/dev/v3/S671-table'));
    measured[width] = { before, now, s671Table: drawn };
    mkdirSync(NUMBERS, { recursive: true });
    writeFileSync(path.join(NUMBERS, 'U29-U10-room-' + browserName + '.json'), JSON.stringify(measured, null, 1));
    expect.soft(before, 'recorded before, ' + width).toEqual(recorded.before);
    expect(now, 'recorded now, ' + width).toEqual(recorded.now);
    expect(drawn).toEqual(AC2[width]);
    expect(now.room).toBeGreaterThanOrEqual(before.room);
    expect(now.whole).toBeGreaterThanOrEqual(before.whole);
  }
  if (process.env.ROOM_BEFORE_URL) await sheet(browserName, 'U29-U10-room', shots);
});

test('U6 U17 U25: a song shows the key it is played in, in its own service and pasted into another', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const width of [390, 820, 1440]) {
    const size = width + 'x' + HEIGHTS[width];
    const page = await table(browser, baseURL, width);
    await ready(page);
    const keys = async () => {
      await expect(playedKey(page, '5:0')).toHaveText('G');
      await expect(playedKey(page, '7:0')).toHaveText('D');
      await expect(cell(page, '5:0').getByRole('button', { name: 'Change key G for Morning Mercies' })).toBeVisible();
    };
    /** Fast Songs to Slow Songs under the headings, from the Activity column. */
    const framed = async () => {
      await toTop(page, 5);
      await page.locator('.v3-bk-wrap').evaluate((el) => (el.scrollLeft = 0));
      await expect(cell(page, '7:0')).toBeInViewport({ ratio: 1 });
      return shot(page);
    };
    await keys();
    const source = await framed();
    await press(page, '5:0');
    await times(page, 'Shift+ArrowDown', 2);
    await page.keyboard.press('ControlOrMeta+c');
    await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(3);
    await toService(page, '11AM');
    await expect(playedKey(page, '5:0')).toHaveCount(0);
    await press(page, '5:0');
    await page.keyboard.press('ControlOrMeta+v');
    await keys();
    await expect(saveBar(page)).toContainText('changes');
    shots.push([size + ', 9AM: the source. The song line shows the key it is played in, read out as "Key G".', source]);
    shots.push([size + ', 11AM: pasted. Rule: each song comes with the key it was played in.', await framed()]);
  }
  // A song with no key played in 9AM comes with the library's own, as its label and nothing more.
  for (const width of [390, 1440]) {
    const size = width + 'x' + HEIGHTS[width];
    const page = await table(browser, baseURL, width);
    await ready(page);
    await cell(page, '5:0').getByRole('button', { name: 'Change key G for Morning Mercies' }).click();
    await page.locator('[data-song-key-dialog]').getByRole('button', { name: 'Clear', exact: true }).click();
    const keys = async () => {
      await expect(cell(page, '5:0')).toContainText('Original key G');
      await expect(playedKey(page, '5:0')).toHaveText('Set key');
      await expect(playedKey(page, '7:0')).toHaveText('D');
    };
    const framed = async () => {
      await toTop(page, 5);
      await page.locator('.v3-bk-wrap').evaluate((el) => (el.scrollLeft = 0));
      await expect(cell(page, '7:0')).toBeInViewport({ ratio: 1 });
      return shot(page);
    };
    await keys();
    const source = await framed();
    await press(page, '5:0');
    await times(page, 'Shift+ArrowDown', 2);
    await page.keyboard.press('ControlOrMeta+c');
    await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(3);
    await toService(page, '11AM');
    await expect(cell(page, '5:0')).not.toContainText('Morning Mercies');
    await press(page, '5:0');
    await page.keyboard.press('ControlOrMeta+v');
    await keys();
    shots.push([size + ', 9AM: Morning Mercies has no played key, Steadfast is played in D.', source]);
    shots.push([size + ', 11AM: pasted. Rule: "Original key G" comes along as a label, the played key D as the key.', await framed()]);
  }
  await sheet(browserName, 'U6-U17-U25-song-line', shots);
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
  await actions(page).getByRole('button', { name: 'Delete row' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete row' }).click();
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
  const shots: Shot[] = [['1440x900, 9AM: cleared. Rule: a deleted row is left alone.', await shot(page)]];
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
  await restore('1440x900, 9AM: MC1 restored. Rule: the clear wrote nothing to it.');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(page, '5:4').locator('.v3-bk-view')).toContainText('Electric');
  await press(page, '5:3');
  await press(page, '8:4', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(8);
  await page.keyboard.press('ControlOrMeta+b');
  await expect(cell(page, '5:4').locator('.v3-bk-view strong').first()).toBeVisible();
  expect(await boldIn(6)).toBe(boldBefore);
  expect(await row(page, 6)).toEqual(deleted);
  shots.push(['1440x900, 9AM: bold. Rule: a deleted row is left alone.', await shot(page)]);
  await restore('1440x900, 9AM: MC1 restored. Rule: bold wrote nothing to it.');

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
  shots.push(['1440x900, 11AM: a new row Offering, before the clear.', await shot(page)]);
  await press(page, '5:0');
  await press(page, '7:3', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(12);
  await page.keyboard.press('Delete');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect.poll(() => holds(page, '6:1')).toMatch(/^0 /);
  await expect(cell(page, '6:3')).not.toContainText('Buckets ready');
  expect(await holds(page, '6:0')).toMatch(/^Offering /);
  shots.push(['1440x900, 11AM: cleared. Rule: the new row keeps its name.', await shot(page)]);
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
  expect((await edge(page, '5:0')).top).toBe('2px dashed');
  const shots: Shot[] = [['390x844, 9AM: copied. Rule: the copied block is 2px dashed.', await shot(page)]];
  await toService(page, '11AM');
  await expect(cell(page, '5:2')).not.toContainText('Ana Lopez');
  await press(page, '5:0');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(cell(page, '5:2')).toContainText('Ana Lopez');
  await expect.poll(() => holds(page, '5:0')).toContain('Morning Mercies');
  await expect(playedKey(page, '5:0')).toHaveText('G');
  await expect(marked(page)).toHaveCount(9);
  await expect(saveBar(page)).toContainText('changes');
  await page.locator('.v3-bk-wrap').evaluate((el) => (el.scrollLeft = 0));
  shots.push(['390x844, 11AM: pasted. Rule: people, songs and the keys they are played in come back.', await shot(page)]);
  await sheet(browserName, 'U12-paste-390', shots);
});

test('U16: the note is 6px under a block that ends high, and 14px above the Save bar under one that reaches it', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const width of [390, 820, 1440]) {
    const size = width + 'x' + HEIGHTS[width];
    // The bottom left cell of the block, and how far under it the note's top stands.
    const under = async (page: Page, at: string) => {
      const above = (await cell(page, at).boundingBox())!;
      return Math.round((await note(page).boundingBox())!.y - (above.y + above.height));
    };

    const high = await table(browser, baseURL, width);
    await ready(high);
    await press(high, '0:0');
    await times(high, 'Shift+ArrowDown', 1);
    await times(high, 'Shift+ArrowRight', 1);
    await expect(marked(high)).toHaveCount(4);
    await high.keyboard.press('Delete');
    await expect(note(high)).toHaveText('Activity names stay.');
    await expect(saveBar(high)).toContainText('changes');
    await expect.poll(() => under(high, '1:0')).toBe(6);
    const clear = (await aboveBar(high)).gap;
    expect(clear).toBeGreaterThan(14);
    shots.push([size + ', block ends high. Rule: note 6px under the bottom left cell; measured 6px (' + clear + 'px above the Save bar).', await shot(high)]);

    const low = await table(browser, baseURL, width);
    await ready(low);
    await press(low, '0:0');
    await low.keyboard.press('Shift+ControlOrMeta+ArrowDown');
    await times(low, 'Shift+ArrowRight', 1);
    await expect(marked(low)).toHaveCount(26);
    await low.keyboard.press('Delete');
    await expect(note(low)).toHaveText('Activity names stay.');
    await expect(saveBar(low)).toContainText('changes');
    await expect.poll(async () => (await aboveBar(low)).gap).toBe(14);
    const over = await under(low, '12:0');
    expect(over).toBeLessThan(6);
    shots.push([size + ', block runs down to the Save bar. Rule: note 14px above the bar; measured 14px.', await shot(low)]);
  }
  await sheet(browserName, 'U16-note', shots);
});

test('U18: on a coarse pointer the dots hide while a cell is edited and where a corner is out of the room', async ({ browser, baseURL, browserName }) => {
  const shots: Shot[] = [];
  for (const width of [390, 1440]) {
    const size = width + 'x' + HEIGHTS[width];
    const page = await table(browser, baseURL, width, { touch: true });
    await ready(page);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await cell(page, '0:3').tap({ position: { x: 8, y: 8 } });
    await dragDot(page, browserName, 'end', '2:3');
    await expect(marked(page)).toHaveCount(3);
    for (const end of ['start', 'end'] as const) await expect(dot(page, end)).toBeVisible();
    shots.push([size + ', coarse pointer, a block. Rule: both 14px dots show.', await shot(page)]);

    await page.keyboard.press('F2');
    await expect(page.locator('.v3-bk-grid [data-editing]')).toHaveCount(1);
    for (const end of ['start', 'end'] as const) await expect(dot(page, end)).toBeHidden();
    shots.push([size + ', F2 edits the first cell of the block. Rule: dots hidden while editing.', await shot(page)]);

    await page.keyboard.press('Escape');
    await expect(page.locator('.v3-bk-grid [data-editing]')).toHaveCount(0);
    await dragDot(page, browserName, 'end', '2:3');
    await expect(marked(page)).toHaveCount(3);
    for (let i = 0; i < 40 && (await dot(page, 'start').isVisible()); i++) {
      await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollBy(0, 20));
      await page.waitForTimeout(50);
    }
    await expect(dot(page, 'start')).toBeHidden();
    await expect(dot(page, 'end')).toBeVisible();
    await expect(marked(page)).toHaveCount(3);
    shots.push([size + ', scrolled: the top corner is above the room. Rule: that dot is gone, the other stays.', await shot(page)]);
  }
  await sheet(browserName, 'U18-dots', shots, 3);
});

/** The words of rows 5 to 8 under these columns, without the word a changed cell says to a screen reader. */
const wordsOf = (page: Page, cols: number[]) => Promise.all([5, 6, 7, 8].map((r) => Promise.all(cols.map((c) => cell(page, r + ':' + c).evaluate((el) => el.textContent!.replace(/Changed$/, '').trim())))));

test('U21 1440: a block beside, over and past a dimmed column is selected, copied and cleared', async ({ browser, baseURL, browserName }) => {
  const page = await table(browser, baseURL, 1440);
  await ready(page);
  await page.locator('.v3-ws-fab .v3-fab-btn').click();
  await page.getByRole('menuitemradio', { name: 'Screens' }).click();
  // Detail is no team's, Main instrument is dimmed, LED / Live screens is the chosen team's.
  await expect(cell(page, '5:4')).toHaveClass(/v3-bk-dim/);
  for (const at of ['5:3', '5:5']) await expect(cell(page, at)).not.toHaveClass(/v3-bk-dim/);
  await press(page, '5:3');
  await press(page, '8:5', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(12);
  const rule = ' Rule: a block includes dimmed columns (Main instrument, team view Screens).';
  const shots: Shot[] = [['1440x900, selected.' + rule, await shot(page)]];
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(12);
  shots.push(['1440x900, copied.' + rule, await shot(page)]);
  const held = await wordsOf(page, [3, 4, 5]);
  const beside = await wordsOf(page, [6]);
  const dimmed = held.map((row) => row[1]);
  for (const word of dimmed) expect(word).not.toBe('');
  await page.keyboard.press('Delete');
  await expect(saveBar(page)).toContainText('changes');
  await expect.poll(() => wordsOf(page, [3, 4, 5])).toEqual(held.map((row) => row.map(() => '')));
  expect(await wordsOf(page, [6])).toEqual(beside);
  shots.push(['1440x900, cleared.' + rule, await shot(page)]);
  const clip = await pasted(page);
  for (const word of dimmed) expect(clip.text).toContain(word);
  await sheet(browserName, 'U21-dimmed', shots);
});

const columnKeys = (page: Page) => page.locator('.v3-bk-grid thead th').evaluateAll((heads) => heads.map((head) => head.getAttribute('data-key')!));
test('U23: a paste into a service whose columns stand in another order lands each column by its key', async ({ browser, baseURL, browserName }) => {
  for (const width of [1440, 390]) {
    const size = width + 'x' + HEIGHTS[width];
    const page = await table(browser, baseURL, width, { path: '/dev/v3/S671-reordered' });
    await ready(page);
    const here = await columnKeys(page);
    const copied = here.slice(3, 6);
    await press(page, '5:3');
    await times(page, 'Shift+ArrowDown', 3);
    await times(page, 'Shift+ArrowRight', 2);
    await expect(marked(page)).toHaveCount(12);
    const source = await wordsOf(page, [3, 4, 5]);
    await page.keyboard.press('ControlOrMeta+c');
    await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(12);

    await toService(page, '4PM');
    const there = await columnKeys(page);
    const lands = copied.map((key) => there.indexOf(key));
    // Another order: at least one column stands elsewhere.
    expect(lands).not.toEqual([3, 4, 5]);
    expect(lands.every((col) => col >= 3)).toBe(true);
    const others = [3, 4, 5, 6, 7, 8].filter((col) => !lands.includes(col));
    const before = await wordsOf(page, lands);
    const untouched = await wordsOf(page, others);
    const names = async (cols: number[]) => (await Promise.all(cols.map((c) => page.locator('.v3-bk-grid thead th').nth(c).innerText()))).join(', ');
    const order = 'Copied from ' + (await names(lands)) + ' (9AM columns 4 to 6); here they stand in columns ' + lands.map((col) => col + 1).join(', ') + '.';
    // A view with each landed column beside Activity, or as near as the table scrolls. Two that scroll alike are one.
    const views = async (label: string) => {
      const shots: Shot[] = [];
      const taken = new Set<number>();
      for (const col of lands) {
        const left = await page.locator('.v3-bk-wrap').evaluate((el, n) => {
          const head = (i: number) => el.querySelectorAll<HTMLElement>('thead th')[i];
          el.scrollTo(head(n).offsetLeft - head(0).offsetWidth, el.scrollTop);
          return Math.round(el.scrollLeft);
        }, col);
        await toTop(page, 5);
        await page.waitForTimeout(200);
        await expect(cell(page, '6:' + col)).toBeInViewport({ ratio: 0.9 });
        if (taken.has(left)) continue;
        taken.add(left);
        shots.push([size + ', 4PM ' + label + ', at ' + (await names([col])) + '. ' + order, await shot(page)]);
      }
      return shots;
    };
    const shots = await views('before the paste');
    await press(page, '5:3');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(saveBar(page)).toContainText('changes');
    await expect.poll(() => wordsOf(page, lands)).toEqual(source);
    expect(await wordsOf(page, others)).toEqual(untouched);
    source.forEach((row, r) => row.forEach((words, c) => expect(words, 'row ' + r + ' column ' + c).not.toBe(before[r][c])));
    shots.push(...(await views('after the paste: each column in its own, by key')));
    // Before in one line, after in the next.
    await sheet(browserName, 'U23-order-' + width, shots, shots.length / 2);
  }
});
