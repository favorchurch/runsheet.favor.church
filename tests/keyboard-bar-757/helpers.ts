import { expect, type Page } from 'playwright/test';

/** The keyboard's height in the tests, as a phone's is: well over the height of a browser's address bar. */
export const KEYBOARD_PX = 300;

export const SIZES = { 390: { width: 390, height: 844 }, 820: { width: 820, height: 1180 } } as const;

/**
 * No phone keyboard opens in these browsers. The visual viewport's height (and, for a pinch zoom, its scale) is
 * overridden in the page, and its resize event sent, as a phone's browser does when its keyboard comes or goes.
 */
function emulate() {
  const proto = window.VisualViewport.prototype;
  const read = Object.getOwnPropertyDescriptor(proto, 'height')!.get!;
  const view = { covered: 0, scale: 1 };
  Object.defineProperty(proto, 'height', {
    configurable: true,
    get(this: VisualViewport) {
      return ((read.call(this) as number) - view.covered) / view.scale;
    },
  });
  Object.defineProperty(proto, 'scale', { configurable: true, get: () => view.scale });
  (window as unknown as { __view: (covered: number, scale: number) => void }).__view = (covered, scale) => {
    view.covered = covered;
    view.scale = scale;
    window.visualViewport!.dispatchEvent(new Event('resize'));
  };
}

/** Covers the bottom of the screen, as a keyboard or a browser bar does, or zooms in with no keyboard. */
export async function viewport(page: Page, covered: number, scale = 1) {
  await page.evaluate(([c, s]) => (window as unknown as { __view: (c: number, s: number) => void }).__view(c, s), [covered, scale] as const);
  // Two frames: the bars are drawn from the new reading.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}
export const keyboardUp = (page: Page) => viewport(page, KEYBOARD_PX);
export const keyboardDown = (page: Page) => viewport(page, 0);

export async function openScene(page: Page, scene: 'table' | 'cards' | 'failed' | 'offline') {
  await page.addInitScript(emulate);
  await page.clock.setFixedTime(new Date('2026-12-13T07:15:00+08:00'));
  await page.goto(`/dev/v3/K757-${scene}`);
  if (scene !== 'cards') {
    await expect(page.locator(cell(8, 0))).toBeVisible({ timeout: 120_000 });
    // The table is locked, and its Add activity button off, until the draft on the device is read.
    await expect(page.locator('.v3-bk-foot button[disabled]')).toHaveCount(0);
  } else await expect(page.locator('.v3-dbar-msg')).toContainText('not saved', { timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** Rows 5 to 8 of the 9 AM service are Fast Songs to MC2; column 0 is Activity and 3 Detail. MC2 has no song. */
export const cell = (row: number, col: number) => `.v3-bk-grid [data-cell="${row}:${col}"]`;

export const saveBar = (page: Page) => page.locator('.v3-dbar');
export const save = (page: Page) => saveBar(page).getByRole('button', { name: 'Save', exact: true });
export const cancel = (page: Page) => saveBar(page).getByRole('button', { name: 'Cancel', exact: true });
export const done = (page: Page) => page.locator('.v3-cb-done');

/** Opens a cell as a finger does, by two taps, and waits for its box or editor to hold the focus. */
export async function openCell(page: Page, row: number, col: number) {
  const target = page.locator(cell(row, col));
  await target.tap();
  await target.tap();
  await expect(page.locator(cell(row, col) + ' :focus, ' + cell(row, col) + ':focus')).toHaveCount(1);
  await expect(page.locator('.v3-cb')).toBeVisible();
}

/** Every value any Save has asked to store, joined. */
export const sent = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __sent?: { fields: { value: string }[] }[] }).__sent ?? []).flatMap((input) => input.fields.map((field) => field.value)).join(' | '));
