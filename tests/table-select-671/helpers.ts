import { expect, test, type Browser, type BrowserContext, type Page } from 'playwright/test';

/**
 * What both specs of issue 671 press and read. Cells are `row:column`: on /dev/v3/S671-table rows 5 to 8 are Fast
 * Songs, MC1, Slow Songs and MC2; columns 0 Activity, 1 Duration, 2 People, 3 Detail, 4 Main instrument.
 */

export const HERE = '/dev/v3/S671-table';
export const HEIGHTS: Record<number, number> = { 390: 844, 820: 1180, 1440: 900 };

export const cell = (page: Page, at: string) => page.locator('.v3-bk-grid [data-cell="' + at + '"]');
export const marked = (page: Page) => page.locator('.v3-bk-grid [data-rg]');
export const status = (page: Page) => page.locator('.v3-bk [aria-live="polite"][aria-atomic="true"]');
export const dot = (page: Page, end: 'start' | 'end') => page.locator('.v3-bk-dot[data-end="' + end + '"]');
export const blockMenu = (page: Page) => page.getByRole('group', { name: /selected cells$/i });
export const note = (page: Page) => page.locator('.v3-bk-said');
export const saveBar = (page: Page) => page.locator('.v3-dbar-msg');

/** Closes every context a test opened, and fails it on an error the page threw. */
export function useCleanPages() {
  const contexts: BrowserContext[] = [];
  const errors: string[] = [];
  test.beforeEach(() => {
    errors.length = 0;
  });
  test.afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close();
    expect(errors).toEqual([]);
  });

  async function open(browser: Browser, baseURL: string | undefined, width: number, { touch = false, path = HERE }: Look = {}): Promise<Page> {
    const context = await browser.newContext({ baseURL, viewport: { width, height: HEIGHTS[width] ?? 700 }, hasTouch: touch, isMobile: touch && width < 600 });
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

  return { open, table };
}

export interface Look {
  touch?: boolean;
  path?: string;
}

export const centre = async (page: Page, at: string) => {
  const box = (await cell(page, at).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** A press of a cell that is in view, on its own ground: the middle of an Activity cell can hold a song button. */
export const press = (page: Page, at: string, init: Parameters<ReturnType<typeof cell>['click']>[0] = {}) => cell(page, at).click({ position: { x: 8, y: 8 }, ...init });

/** A finger on a corner dot, drawn to a cell. Only Chromium takes real touch events; elsewhere the pointer is the mouse's. */
export async function dragDot(page: Page, browserName: string, end: 'start' | 'end', to: string) {
  // The dot is placed a draw after the selection.
  await expect(dot(page, end)).toBeVisible();
  const circle = (await dot(page, end).boundingBox())!;
  const from = { x: circle.x + 7, y: circle.y + 7 };
  const target = await centre(page, to);
  if (browserName !== 'chromium') {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= 8; i++) {
    const at = { x: from.x + ((target.x - from.x) * i) / 8, y: from.y + ((target.y - from.y) * i) / 8 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Press and hold on a cell, past the half second the grid waits. WebKit gets the pointer events a finger would make. */
export async function hold(page: Page, browserName: string, at: string) {
  const box = (await cell(page, at).boundingBox())!;
  const point = { x: box.x + 30, y: box.y + 20 };
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return;
  }
  const finger = { pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: point.x, clientY: point.y };
  await cell(page, at).dispatchEvent('pointerdown', finger);
  await page.waitForTimeout(700);
  await cell(page, at).dispatchEvent('pointerup', finger);
}

/** The px of table under the headings and the whole activities in it, as the design measured them. */
export const room = (page: Page) =>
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

export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
export const scrolled = (page: Page) => page.locator('.v3-bk-wrap').evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop, pageY: window.scrollY }));

export const zoomOf = (page: Page) => page.locator('.v3-bk-grid').evaluate((el) => Number((el as HTMLElement).style.zoom || 1));
/**
 * Sets the table's zoom to exactly `scale` with Ctrl+scroll steps sized to land on it: a step scales by
 * e^(-deltaY / 100), 25 at most (zoomModel.wheelScale).
 */
export async function zoomTo(page: Page, scale: number) {
  for (let i = 0; i < 20; i++) {
    const at = await zoomOf(page);
    if (Math.abs(at - scale) < 0.0005) return;
    const deltaY = Math.max(-25, Math.min(25, -100 * Math.log(scale / at)));
    await page.locator('.v3-bk-wrap').dispatchEvent('wheel', { deltaY, ctrlKey: true, clientX: 200, clientY: 500 });
    await page.waitForTimeout(60);
  }
  expect(await zoomOf(page)).toBeCloseTo(scale, 3);
}

/** What a cell reads: the box of an Activity or Duration cell, then its song line or other words. */
export const holds = (page: Page, at: string) =>
  cell(page, at).evaluate((el) => (el.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')?.value ?? '') + ' ' + el.textContent);
/** The key a song line shows as the one it is played in (issue 251). */
export const playedKey = (page: Page, at: string) => cell(page, at).locator('.v3-sk-pill');
/** The table takes changes once the draft kept on the device has been read. */
export const ready = (page: Page) => expect(page.getByRole('button', { name: /^Add (activity|row)$/ })).toBeEnabled();
/** Where the foot stands on a wide screen: it comes in the scroller and moves under it once the page is live. */
export async function footBelow(page: Page) {
  const foot = page.locator('.v3-bk[data-foot-below] .v3-bk-foot');
  await expect(foot).toBeVisible();
  return (await foot.boundingBox())!;
}
/** Another service of the day, by its tab, once its table is up. */
export async function toService(page: Page, name: '9AM' | '11AM' | '4PM') {
  const tab = page.locator('.v3-day-tab', { hasText: name });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-current', 'page');
  await expect(cell(page, '8:4')).toBeVisible();
  await ready(page);
}

/** What is on the clipboard, read as a paste would: both forms. */
export async function pasted(page: Page): Promise<{ text: string; html: string }> {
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

/** The ::before of a cell, which draws the block's edge and fill. */
export const edge = (page: Page, at: string) =>
  cell(page, at).evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return { top: style.borderTopWidth + ' ' + style.borderTopStyle, fill: style.backgroundColor, z: style.zIndex };
  });
