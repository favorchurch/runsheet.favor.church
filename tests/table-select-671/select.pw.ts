import { expect, test, type Browser, type BrowserContext, type Page } from 'playwright/test';

/**
 * Issue 671: a block of cells selected by mouse, keys and touch, copied, cleared, cut and formatted. Over /dev/v3/S671-table (three
 * services of one day) with real presses. Cells are `row:column`: rows 5 to 8 are Fast Songs, MC1, Slow Songs and
 * MC2; columns 0 Activity, 1 Duration, 2 People, 3 Detail, 4 Main instrument.
 */

const HERE = '/dev/v3/S671-table';
/**
 * The room for the table at rest (HANDOFF AC2): px under the headings and whole activities. `whole` is today's
 * count and `drawn` the design's. They differ at 820, where issue 251's "Original key" came after the pictures and
 * wraps the song line: the grid without the block measures 10 as well.
 */
const ROOMS = {
  390: { height: 844, room: 573, whole: 7, drawn: 7 },
  820: { height: 1180, room: 909, whole: 10, drawn: 11 },
  1440: { height: 900, room: 625, whole: 8, drawn: 8 },
} as const;
type Width = keyof typeof ROOMS;
const WIDTHS: Width[] = [390, 820, 1440];

const cell = (page: Page, at: string) => page.locator('.v3-bk-grid [data-cell="' + at + '"]');
const marked = (page: Page) => page.locator('.v3-bk-grid [data-rg]');
const status = (page: Page) => page.locator('.v3-bk [aria-live="polite"][aria-atomic="true"]');
const dot = (page: Page, end: 'start' | 'end') => page.locator('.v3-bk-dot[data-end="' + end + '"]');
const blockMenu = (page: Page) => page.getByRole('group', { name: /selected cells$/i });

const contexts: BrowserContext[] = [];
let errors: string[] = [];
test.beforeEach(() => {
  errors = [];
});
test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close();
  expect(errors).toEqual([]);
});

interface Look {
  touch?: boolean;
  path?: string;
}

async function open(browser: Browser, baseURL: string | undefined, width: number, { touch = false, path = HERE }: Look = {}): Promise<Page> {
  const height = (ROOMS as Record<number, { height: number }>)[width]?.height ?? 700;
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, isMobile: touch && width < 600 });
  contexts.push(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(path);
  await expect(page.locator('.v3-bk-wrap, .v3-ws-top').first()).toBeVisible();
  return page;
}

async function table(browser: Browser, baseURL: string | undefined, width: number, look: Look = {}) {
  const page = await open(browser, baseURL, width, look);
  await expect(cell(page, '0:0')).toBeVisible();
  // The block's stylesheet is in, and the fonts that size the rows.
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const centre = async (page: Page, at: string) => {
  const box = (await cell(page, at).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function drag(page: Page, from: string, to: string) {
  await cell(page, from).scrollIntoViewIfNeeded();
  const start = await centre(page, from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const end = await centre(page, to);
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

/** A press of a cell that is in view, on its own ground: the middle of an Activity cell can hold a song button. */
const press = (page: Page, at: string, init: Parameters<ReturnType<typeof cell>['click']>[0] = {}) => cell(page, at).click({ position: { x: 8, y: 8 }, ...init });

/** What is on the clipboard, read as a paste would: both forms. */
async function pasted(page: Page): Promise<{ text: string; html: string }> {
  await page.evaluate(() => {
    const probe = document.createElement('textarea');
    probe.id = 'paste-probe';
    probe.style.cssText = 'position:fixed;top:0;left:0;z-index:999';
    probe.addEventListener('paste', (event) => {
      (window as unknown as { pasted: unknown }).pasted = { text: event.clipboardData!.getData('text/plain'), html: event.clipboardData!.getData('text/html') };
      event.preventDefault();
    });
    document.body.append(probe);
    probe.focus();
  });
  await page.keyboard.press('ControlOrMeta+v');
  const read = await page.waitForFunction(() => (window as unknown as { pasted?: { text: string; html: string } }).pasted);
  const value = (await read.jsonValue()) as { text: string; html: string };
  await page.evaluate(() => {
    document.getElementById('paste-probe')?.remove();
    delete (window as unknown as { pasted?: unknown }).pasted;
  });
  return value;
}

/** The px of table under the headings and the whole activities in it, as the design measured them. */
const room = (page: Page) =>
  page.evaluate(() => {
    const wrap = document.querySelector('.v3-bk-wrap')!;
    const box = wrap.getBoundingClientRect();
    const head = wrap.querySelector('.v3-bk-grid thead th')!.getBoundingClientRect();
    const over = [...document.querySelectorAll('.v3-dbar, .v3-bk-foot, .v3-cb-layer, .v3-tabbar')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height > 0 && r.top > innerHeight / 2 && r.top < box.bottom);
    const floor = Math.min(box.bottom, ...over.map((r) => r.top));
    const rows = [...wrap.querySelectorAll('tbody tr[data-row]')].map((r) => r.getBoundingClientRect());
    return { room: Math.round(floor - Math.max(head.bottom, box.top)), whole: rows.filter((r) => r.top >= head.bottom - 0.5 && r.bottom <= floor + 0.5).length };
  });

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const scrolled = (page: Page) => page.locator('.v3-bk-wrap').evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop, pageY: window.scrollY }));
const edge = (page: Page, at: string) =>
  cell(page, at).evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return { top: style.borderTopWidth + ' ' + style.borderTopStyle, fill: style.backgroundColor, z: style.zIndex };
  });

for (const width of WIDTHS) {
  test(`${width}: the table has today's room, and the page never scrolls sideways, with and without a block`, async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, width, { touch: width < 900 });
    const { room: px, whole, drawn } = ROOMS[width];
    expect(await room(page)).toEqual({ room: px, whole });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await press(page, '0:3');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(2);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    // A block takes nothing from the room.
    await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTo(0, 0));
    expect(await room(page)).toEqual({ room: px, whole });
    // With the words of the pictures on the song line, it is what the design measured.
    await page.evaluate(() => document.querySelectorAll('.v3-bk-song-k').forEach((el) => (el.textContent = el.textContent!.replace('Original key', 'Key'))));
    await expect.poll(() => room(page)).toEqual({ room: px, whole: drawn });
  });

  test(`${width}: a drag and the keys make a block, and Escape ends it`, async ({ browser, baseURL }) => {
    const page = await table(browser, baseURL, width);
    await press(page, '0:3');
    await drag(page, '0:3', '2:3');
    await expect(marked(page)).toHaveCount(3);
    await expect(status(page)).toHaveText('3 rows by 1 column selected, Runsheet Huddle Detail to All Teams Prep, Doors Open Detail');
    await expect(cell(page, '0:3')).toHaveAttribute('data-selected', '');
    expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
    await page.keyboard.press('Escape');
    await expect(marked(page)).toHaveCount(0);
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(marked(page)).toHaveCount(3);
    await page.keyboard.press('ControlOrMeta+a');
    await expect(status(page)).toContainText('13 rows by 9 columns selected');
    await page.keyboard.press('ArrowDown');
    await expect(marked(page)).toHaveCount(0);
  });

  test(`${width}: touch dots grow the block, and are hidden under its menu`, async ({ browser, baseURL, browserName }) => {
    const page = await table(browser, baseURL, width, { touch: true });
    await cell(page, '0:3').tap({ position: { x: 8, y: 8 } });
    await expect(dot(page, 'start')).toBeVisible();
    await expect(dot(page, 'end')).toBeVisible();
    const circle = (await dot(page, 'end').boundingBox())!;
    expect([circle.width, circle.height]).toEqual([14, 14]);
    // The target is 44px: 20px off the middle of the circle is still the dot.
    const middle = { x: circle.x + 7, y: circle.y + 7 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-end'), { x: middle.x, y: middle.y + 20 })).toBe('end');

    const to = (await cell(page, '2:3').boundingBox())!;
    const target = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
    if (browserName === 'chromium') {
      // A finger: touch events, from which the browser makes the pointer events.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [middle] });
      for (let i = 1; i <= 8; i++) {
        const at = { x: middle.x + ((target.x - middle.x) * i) / 8, y: middle.y + ((target.y - middle.y) * i) / 8 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.down();
      await page.mouse.move(target.x, target.y, { steps: 8 });
      await page.mouse.up();
    }
    await expect(marked(page)).toHaveCount(3);

    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      const held = (await cell(page, '1:3').boundingBox())!;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: held.x + 30, y: held.y + 20 }] });
      await page.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await cell(page, '1:3').dispatchEvent('contextmenu');
    await expect(blockMenu(page)).toBeVisible();
    await expect(blockMenu(page)).toHaveAccessibleName('3 selected cells');
    await expect(marked(page)).toHaveCount(3);
    await expect(dot(page, 'end')).toHaveCount(0);
  });
}

test('390: a finger that pans still scrolls the table and selects nothing', async ({ browser, baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be sent a real touch.');
  const page = await table(browser, baseURL, 390, { touch: true });
  // A cell that is on the screen at this width: Duration, beside Activity.
  const from = await centre(page, '4:1');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', { x: from.x, y: from.y, yDistance: -250, gestureSourceType: 'touch' });
  await expect.poll(async () => (await scrolled(page)).top).toBeGreaterThan(100);
  await expect(marked(page)).toHaveCount(0);
  await expect(page.locator('.v3-bk-grid [data-selected]')).toHaveCount(0);
});

test('1440: the block looks as drawn, Shift+click and the edge keys reach it, and Enter acts on the first cell', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await press(page, '5:2');
  await press(page, '8:4', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(12);
  await expect(status(page)).toHaveText('4 rows by 3 columns selected, Fast Songs People to MC2 Main instrument');
  expect(await edge(page, '5:3')).toMatchObject({ top: '2px solid', z: 'auto' });
  expect((await edge(page, '6:3')).fill).not.toBe('rgba(0, 0, 0, 0)');
  // The cell the block started from stays white, with its outline.
  expect((await edge(page, '5:2')).fill).toBe('rgba(0, 0, 0, 0)');
  await page.keyboard.press('Shift+ControlOrMeta+ArrowRight');
  await expect(status(page)).toContainText('4 rows by 7 columns selected');
  await page.keyboard.press('Enter');
  await expect(marked(page)).toHaveCount(0);
  await expect(cell(page, '6:2')).toHaveAttribute('data-selected', '');
});

test('1440: a copy puts tabbed text and a table on the clipboard, from the keys and from the menu', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await press(page, '5:0');
  await press(page, '6:2', { modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(6);
  expect((await edge(page, '5:0')).top).toBe('2px dashed');
  const keys = await pasted(page);
  // A song is a second line of its cell, quoted, and without the library's key.
  expect(keys.text.split('\t')[0]).toBe('"Fast Songs\nMorning Mercies"');
  expect(keys.text).toContain('\t15\tAna Lopez, Carlo Mendoza');
  // The browser hands the table on whole: its cells, and the block Runsheet reads back.
  const table_ = await page.evaluate((html) => {
    const found = new DOMParser().parseFromString(html, 'text/html').querySelector('table[data-runsheet]')!;
    const block = JSON.parse(decodeURIComponent(found.getAttribute('data-runsheet')!)) as { columns: { key: string }[]; rows: unknown[] };
    return {
      cells: [...found.querySelectorAll('tr')].map((row) => row.querySelectorAll('td').length),
      columns: block.columns.map((column) => column.key),
      rows: block.rows.length,
    };
  }, keys.html);
  expect(table_).toEqual({ cells: [3, 3], columns: ['ACTIVITYTITLE', 'DURATION', 'PEOPLE'], rows: 2 });

  await press(page, '5:3');
  await press(page, '5:3');
  await page.keyboard.press('Escape');
  await press(page, '8:3');
  await press(page, '8:4', { modifiers: ['Shift'] });
  // Right-clicked on the far cell: the block and the cell it starts from stay.
  await cell(page, '8:4').click({ button: 'right', position: { x: 8, y: 8 } });
  await expect(blockMenu(page)).toHaveAccessibleName('2 selected cells');
  await expect(cell(page, '8:3')).toHaveAttribute('data-selected', '');
  await blockMenu(page).getByRole('button', { name: 'Copy' }).click();
  const menu = await pasted(page);
  expect(menu.text).toContain('Pray out of worship');
  expect(menu.text).toContain('\tKeys pad continues');
  expect(menu.html).toContain('<strong>');
});

test('1440: one cell copies as it did, with a table beside its text', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await press(page, '5:1');
  await page.keyboard.press('ControlOrMeta+c');
  await expect(cell(page, '5:1')).toHaveAttribute('data-copied', '');
  const clip = await pasted(page);
  expect(clip.text).toBe('15');
  expect(clip.html).toContain('data-runsheet=');
});

/** Sets the table's zoom as a Ctrl+scroll does, until it is at or past `scale`. */
async function zoomTo(page: Page, scale: number) {
  const now = () => page.locator('.v3-bk-grid').evaluate((el) => Number((el as HTMLElement).style.zoom || 1));
  for (let i = 0; i < 80; i++) {
    const at = await now();
    if (Math.abs(at - scale) < 0.03) return;
    await page.locator('.v3-bk-wrap').dispatchEvent('wheel', { deltaY: at > scale ? 8 : -8, ctrlKey: true, clientX: 700, clientY: 500 });
    await page.waitForTimeout(30);
  }
  expect(await now()).toBeCloseTo(scale, 1);
}

// At 60% the whole table fits a wide screen: a narrower one still has columns to scroll to.
for (const [width, scale] of [[1440, 1], [1000, 0.6], [1440, 2]] as const) {
  for (const pinned of [true, false]) {
    test(`${width}: a drag held at an edge scrolls the table on, zoom ${scale * 100}%, Activity ${pinned ? 'pinned' : 'not pinned'}`, async ({ browser, baseURL }) => {
      const page = await table(browser, baseURL, width);
      if (!pinned) await page.getByRole('button', { name: 'Pin the Activity column' }).click();
      if (scale !== 1) await zoomTo(page, scale);
      await page.locator('.v3-bk-wrap').evaluate((el) => el.scrollTo(0, 0));
      const start = await centre(page, '0:1');
      const wrap = (await page.locator('.v3-bk-wrap').boundingBox())!;
      const foot = (await page.locator('.v3-bk-foot').boundingBox())!;
      const low = Math.min(wrap.y + wrap.height, foot.y) - 4;
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(wrap.x + wrap.width - 4, low, { steps: 8 });
      const most = () => page.locator('.v3-bk-wrap').evaluate((el) => ({ left: el.scrollWidth - el.clientWidth, top: el.scrollHeight - el.clientHeight }));
      // There is somewhere to scroll to, both ways.
      expect((await most()).left).toBeGreaterThan(50);
      expect((await most()).top).toBeGreaterThan(100);
      // It goes on while the pointer is still.
      await expect.poll(async () => (await scrolled(page)).left).toBeGreaterThanOrEqual((await most()).left - 1);
      await expect.poll(async () => (await scrolled(page)).top).toBeGreaterThan(100);
      const far = await marked(page).count();
      expect(far).toBeGreaterThan(8);
      // And back: up and to the left of where the pointer has been.
      await page.mouse.move(wrap.x + 4, wrap.y + 30, { steps: 8 });
      await expect.poll(async () => (await scrolled(page)).left).toBe(0);
      await expect.poll(async () => (await scrolled(page)).top).toBeLessThan(5);
      await page.mouse.up();
      expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
      expect((await scrolled(page)).pageY).toBe(0);
      // No row was lifted by it.
      await expect(page.locator('.v3-bk-grid tr[data-lifted]')).toHaveCount(0);
    });
  }
}

test('1440: someone who may only read selects and copies, and nothing else responds', async ({ browser, baseURL }) => {
  const page = await open(browser, baseURL, 1440, { path: '/dev/v3/S670-viewer?view=bulk' });
  if (!(await page.locator('.v3-bk-grid').isVisible())) await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(cell(page, '0:0')).toBeVisible();
  await press(page, '5:2');
  await press(page, '6:3', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+c');
  expect((await pasted(page)).text).toContain('Ana Lopez, Carlo Mendoza');

  await press(page, '5:3');
  const before = await page.locator('.v3-bk-grid').innerText();
  for (const key of ['Delete', 'Backspace', 'ControlOrMeta+x', 'ControlOrMeta+v', 'ControlOrMeta+b', 'q', 'Enter', 'F2']) await page.keyboard.press(key);
  await cell(page, '5:3').dblclick();
  await expect(page.locator('.v3-bk-grid').locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);
  expect(await page.locator('.v3-bk-grid').innerText()).toBe(before);
  await cell(page, '5:3').click({ button: 'right' });
  await expect(blockMenu(page)).toHaveAccessibleName('Selected cells');
  await expect(blockMenu(page).getByRole('button')).toHaveText(['Copy']);
});

/** What the cells read now: a box's text, else the words with their tags. */
const reads = (page: Page, cells: readonly string[]) =>
  page.evaluate(
    (wanted) =>
      wanted.map((at) => {
        const el = document.querySelector('.v3-bk-grid [data-cell="' + at + '"]')!;
        return el.querySelector<HTMLInputElement>('textarea, input')?.value ?? el.querySelector('.v3-bk-view')?.innerHTML ?? el.textContent;
      }),
    cells,
  );
/** The words are drawn as stored: until then a text cell shows them plain. */
const drawn = (page: Page) => expect(cell(page, '8:3').locator('li').first()).toBeVisible();
/** Fast Songs to MC2 across Activity, Duration, People, Detail and Main instrument. */
const BLOCK = [5, 6, 7, 8].flatMap((row) => [0, 1, 2, 3, 4].map((col) => row + ':' + col));
const note = (page: Page) => page.locator('.v3-bk-said');
const saveBar = (page: Page) => page.locator('.v3-dbar-msg');

async function blockOf(page: Page, from: string, to: string) {
  await press(page, from);
  await press(page, to, { modifiers: ['Shift'] });
}

/** One Ctrl or Cmd+Z puts every cell back, and nothing is left to save. */
async function undone(page: Page, before: unknown) {
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => reads(page, BLOCK)).toEqual(before);
  await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
}

test('1440: Delete clears a block, names stay and a note says so above the Save bar, and one Undo takes it back', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await drawn(page);
  const before = await reads(page, BLOCK);
  await blockOf(page, '5:0', '8:4');
  await page.keyboard.press('Delete');
  await expect.poll(() => reads(page, ['5:0', '6:0', '5:1', '8:1'])).toEqual(['Fast Songs', 'MC1', '0', '0']);
  await expect(cell(page, '5:2')).not.toContainText('Ana Lopez');
  await expect(cell(page, '6:3')).not.toContainText('Welcome');
  await expect(cell(page, '5:0')).toContainText('Morning Mercies');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect(page.locator('.v3-bk [data-block-note]')).toHaveText('Activity names stay.');
  await expect(saveBar(page)).toContainText('changes');
  // In Inter, as the table's other panels are.
  expect(await note(page).evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?_*inter.*Arial, sans-serif$/i);
  // Under the block's first column, inside the table's room, and kept up by the Save bar.
  const said = (await note(page).boundingBox())!;
  const bar = (await page.locator('.v3-dbar').boundingBox())!;
  const first = (await cell(page, '8:0').boundingBox())!;
  expect(Math.round(bar.y - (said.y + said.height))).toBe(14);
  // 8px in from the table's edge, as drawn.
  expect(Math.round(said.x - first.x)).toBe(8);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await undone(page, before);
  await expect(note(page)).toHaveCount(0);
});

test('1440: Cut puts the block on the clipboard and empties it, and one Undo takes it back', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await drawn(page);
  const before = await reads(page, BLOCK);
  await blockOf(page, '6:0', '6:4');
  await page.keyboard.press('ControlOrMeta+x');
  await expect(cell(page, '6:3')).not.toContainText('Welcome');
  await expect.poll(() => reads(page, ['6:0', '6:1'])).toEqual(['MC1', '0']);
  await expect(note(page)).toHaveText('The activity name stays.');
  await undone(page, before);
  // What was cut is on the clipboard.
  await blockOf(page, '6:0', '6:4');
  await page.keyboard.press('ControlOrMeta+x');
  const clip = await pasted(page);
  expect(clip.text).toContain('MC1\t3\tLiza Ramos\tWelcome and invite for prayer.\tKeys pad in G');
});

test('1440: Ctrl or Cmd+B and the menu tools format a block, each taken back by one Undo', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  await drawn(page);
  const before = await reads(page, BLOCK);
  await blockOf(page, '5:3', '8:4');
  await page.keyboard.press('ControlOrMeta+b');
  const bold = (at: string) => cell(page, at).locator('.v3-bk-view strong');
  for (const at of ['6:3', '5:4', '7:4']) await expect(bold(at).first()).toBeVisible();
  await expect(cell(page, '5:3')).toHaveAttribute('data-selected', '');
  await undone(page, before);

  await cell(page, '8:4').click({ button: 'right', position: { x: 8, y: 8 } });
  await expect(blockMenu(page)).toHaveAccessibleName('8 selected cells');
  await blockMenu(page).getByRole('button', { name: 'Italic' }).click();
  await expect(cell(page, '6:3').locator('.v3-bk-view em')).toBeVisible();
  await expect(blockMenu(page).getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(blockMenu(page)).toHaveCount(0);
  await undone(page, before);

  await page.keyboard.press('Shift+F10');
  await blockMenu(page).getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(cell(page, '6:3')).not.toContainText('Welcome');
  await expect(marked(page)).toHaveCount(8);
  await undone(page, before);
});

test('the scenes open in the state of their picture', async ({ browser, baseURL }) => {
  const scene = async (name: string) => table(browser, baseURL, 1440, { path: '/dev/v3/S671-' + name });
  let page = await scene('block');
  await expect(marked(page)).toHaveCount(12);
  page = await scene('copied');
  await expect(page.locator('.v3-bk-grid [data-cp]')).toHaveCount(20);
  page = await scene('scrolled');
  await expect.poll(async () => (await scrolled(page)).left).toBeGreaterThan(100);
  await expect(marked(page)).toHaveCount(28);
  page = await scene('viewer');
  await expect(blockMenu(page)).toHaveAccessibleName('Selected cells');
  await expect(marked(page)).toHaveCount(16);
  page = await scene('menu');
  await expect(blockMenu(page)).toHaveAccessibleName('12 selected cells');
  page = await scene('cleared');
  await expect(note(page)).toHaveText('Activity names stay.');
  await expect(saveBar(page)).toContainText('10 changes');
  page = await scene('bold');
  await expect(saveBar(page)).toContainText('10 changes');
  await expect(marked(page)).toHaveCount(12);
});

/** What a cell reads: the title box of an Activity cell, then its song line or other words. */
const holds = (page: Page, at: string) => cell(page, at).evaluate((el) => (el.querySelector<HTMLTextAreaElement>('textarea')?.value ?? '') + ' ' + el.textContent);
/** The table takes changes once the draft kept on the device has been read. */
const ready = (page: Page) => expect(page.getByRole('button', { name: /^Add (activity|row)$/ })).toBeEnabled();
/** Another service of the day, by its tab, once its table is up. */
async function toService(page: Page, name: '9AM' | '11AM' | '4PM') {
  const tab = page.locator('.v3-day-tab', { hasText: name });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-current', 'page');
  await expect(cell(page, '8:4')).toBeVisible();
  await ready(page);
}

test('1440: a block copied in 9AM pastes into 11AM with people and songs with key, one Undo takes it all back, and 4PM names the missing column', async ({ browser, baseURL }) => {
  const page = await table(browser, baseURL, 1440);
  // A key typed for 9 AM, as the runsheet holds a played key today.
  await ready(page);
  await press(page, '5:0');
  await page.keyboard.press('F2');
  await page.keyboard.press('End');
  await page.keyboard.type(' (G)');
  await page.keyboard.press('Enter');
  await expect.poll(() => holds(page, '5:0')).toContain('Fast Songs (G)');
  // Back up by key: a second click on the cell this soon would be a double tap, which opens it.
  await page.keyboard.press('ArrowUp');
  await press(page, '8:4', { modifiers: ['Shift'] });
  await expect(marked(page)).toHaveCount(20);
  await page.keyboard.press('ControlOrMeta+c');
  const copied = (await pasted(page)).html;
  expect(decodeURIComponent(copied.match(/data-runsheet="([^"]+)"/)![1])).toContain('"title":"Morning Mercies","key":"G"');

  await toService(page, '11AM');
  const before = [await holds(page, '5:0'), await holds(page, '5:2'), await holds(page, '6:3'), await holds(page, '7:0'), await holds(page, '8:4')];
  expect(before.join()).not.toContain('Ana Lopez');
  await press(page, '5:0');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => holds(page, '5:0')).toContain('Morning Mercies');
  expect(await holds(page, '5:0')).toContain('Fast Songs (G)');
  expect(await holds(page, '7:0')).toContain('Steadfast');
  await expect(cell(page, '5:2')).toContainText('Ana Lopez, Carlo Mendoza');
  await expect(cell(page, '6:3')).toContainText('Welcome and invite for prayer.');
  await expect(marked(page)).toHaveCount(20);
  await expect(saveBar(page)).toContainText('not saved');
  await expect(note(page)).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(saveBar(page).filter({ hasText: /\S/ })).toHaveCount(0);
  // Polled: the Save bar can be gone a frame before the open title box reads the draft again.
  await expect.poll(async () => [await holds(page, '5:0'), await holds(page, '5:2'), await holds(page, '6:3'), await holds(page, '7:0'), await holds(page, '8:4')]).toEqual(before);

  // 9 AM kept its own change, and its own Undo.
  await toService(page, '9AM');
  await expect.poll(() => holds(page, '5:0')).toContain('Fast Songs (G)');
  await expect(saveBar(page)).toContainText('1 change not saved');

  // 4 PM has no Main instrument: the rest lands by name, and the column is named. The menu's Paste, this time.
  await toService(page, '4PM');
  await press(page, '5:0');
  await cell(page, '5:0').click({ button: 'right', position: { x: 8, y: 8 } });
  await page.getByRole('group', { name: / cell and row actions for / }).getByRole('button', { name: 'Paste' }).click();
  await expect(note(page)).toHaveText('Main instrument is not in this service. It was left out.');
  await expect(cell(page, '6:3')).toContainText('Welcome and invite for prayer.');
  expect(await holds(page, '5:0')).toContain('Morning Mercies');
});
