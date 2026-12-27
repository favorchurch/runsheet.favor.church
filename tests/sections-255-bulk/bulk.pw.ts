import { expect, test, type Locator, type Page } from 'playwright/test';
import { barReady, openScene, SCENES } from './ready';

/* Runsheet 255: section headings in the Table in a real browser. Made-up rows. */

/** A Table with no SECTION field: its bar says "Add activity". */
const PLAIN = '/dev/v3/R301-table-key-roles-open';
const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';
const SIZES = [-3, 0, 3];
const BAR_PX = 69;

const table = (page: Page) => page.getByRole('table', { name: 'Table grid' });
const row = (page: Page, title: string) =>
  table(page).locator('tbody tr[data-row]').filter({ has: page.locator('textarea', { hasText: new RegExp(`^${title}$`) }) });
const duration = (page: Page, title: string) => row(page, title).locator('td').first();
const addRow = (page: Page) => page.locator('.v3-bk-foot').getByRole('button', { name: 'Add row' });
const box = async (locator: Locator) => (await locator.boundingBox())!;

async function sized(page: Page, size: number) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [TYPE_PREFS_KEY, JSON.stringify({ v: 2, size })] as [string, string]);
}

for (const width of [360, 390, 820, 1440]) {
  test.describe(`at ${width} `, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : width === 820 ? 1180 : 900 } });
    for (const id of SCENES) {
      test(`${id} does not scroll the page sideways`, async ({ page }) => {
        await openScene(page, id);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over).toBeLessThanOrEqual(0);
      });
    }
    test('the cell menu shows the section entries, inside the window', async ({ page }) => {
      await openScene(page, 'S255-bulk-menu');
      const menu = page.locator('.v3-bk-menu');
      await expect(menu.getByRole('button', { name: 'Insert section above' })).toBeVisible();
      await expect(menu.getByRole('button', { name: 'Convert to section' })).toBeVisible();
      const at = await box(menu);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x + at.width).toBeLessThanOrEqual(width);
    });
    test('"min over" is for editors', async ({ page }) => {
      await openScene(page, 'S255-bulk-over');
      await expect(page.locator('.v3-bk-sec-t .v3-sec-off')).toHaveText(['3 min over']);
      await openScene(page, 'S255-bulk-viewer');
      await expect(page.locator('.v3-bk-sec-t').first()).toBeAttached();
      await expect(page.locator('.v3-sec-off')).toHaveCount(0);
      await expect(page.locator('.v3-bk-foot button')).toHaveCount(0);
    });
    test('the Add row menu opens upwards, inside the window', async ({ page }) => {
      await openScene(page, 'S255-bulk');
      await addRow(page).click();
      const menu = page.getByRole('menu', { name: 'Add row' });
      await expect(menu.getByRole('menuitem')).toHaveText(['Activity', 'Section']);
      // The popover grows into place.
      await expect.poll(async () => (await box(menu)).y + (await box(menu)).height - (await box(addRow(page))).y).toBeLessThanOrEqual(0);
      const at = await box(menu);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x + at.width).toBeLessThanOrEqual(width);
      expect(at.y).toBeGreaterThanOrEqual(0);
      // It lies over the table: both choices can be pressed.
      await menu.getByRole('menuitem', { name: 'Section' }).click();
      await expect(row(page, 'New section')).toHaveCount(1);
    });
  });
}

for (const width of [900, 1440]) {
  for (const size of SIZES) {
    test(`the bar at ${width} wide, text size ${size}: one 69 px line, Add row no wider than Add activity, View and Aa in place`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      await sized(page, size);
      const controls = async () => ({ view: await box(page.locator('.v3-ws-fab')), aa: await box(page.locator('.tc-aa')) });
      // From 900, with a draft, React moves the bar below the Save bar once it knows the width: a box read
      // before that is of a button about to be removed.
      const moved = () => page.locator('.v3-bk[data-foot-below] > .v3-bk-foot').waitFor();
      await page.goto(PLAIN);
      await barReady(page);
      await moved();
      await page.evaluate(() => document.fonts.ready);
      const plain = { button: await box(page.locator('.v3-bk-foot').getByRole('button', { name: 'Add activity' })), ...(await controls()) };
      await openScene(page, 'S255-bulk');
      await moved();
      const bar = await box(page.locator('.v3-bk-foot'));
      const button = await box(addRow(page));
      expect(bar.height).toBe(BAR_PX);
      expect(button.height).toBe(44);
      expect(button.width).toBeLessThanOrEqual(plain.button.width);
      const count = page.locator('.v3-bk-end');
      // One line of text: every run of it starts at the same height.
      const lines = await count.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
      });
      expect(lines).toBe(1);
      expect(await count.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const now = await controls();
      for (const name of ['view', 'aa'] as const) {
        expect(now[name], name).toEqual(plain[name]);
        expect(now[name].x, name).toBeGreaterThanOrEqual((await box(count)).x + (await box(count)).width);
        expect(now[name].y, name).toBeGreaterThanOrEqual(bar.y);
        expect(now[name].y + now[name].height, name).toBeLessThanOrEqual(bar.y + bar.height);
      }
    });
  }
}

for (const width of [390, 820, 900, 1440]) {
  test(`at ${width} wide, the Add row menu lies over the Save bar: whole and pressable with unsaved changes`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : width === 820 ? 1180 : 780 });
    await openScene(page, 'S255-bulk');
    await addRow(page).click();
    await page.getByRole('menuitem', { name: 'Activity' }).click();
    await expect(page.locator('.v3-dbar-msg')).toContainText('1 change');
    await addRow(page).click();
    const menu = page.getByRole('menu', { name: 'Add row' });
    // The popover grows into place.
    await expect.poll(async () => (await box(menu)).y + (await box(menu)).height - (await box(addRow(page))).y).toBeLessThanOrEqual(0);
    /** What a press near each corner and in the middle of `target` would hit is `target` itself. */
    const onTop = (target: Locator) =>
      target.evaluate((el) => {
        const at = el.getBoundingClientRect();
        const inside = 4;
        const points = [
          [at.left + inside, at.top + inside],
          [at.right - inside, at.top + inside],
          [at.left + at.width / 2, at.top + at.height / 2],
          [at.left + inside, at.bottom - inside],
          [at.right - inside, at.bottom - inside],
        ];
        return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      });
    for (const name of ['Activity', 'Section']) expect(await onTop(menu.getByRole('menuitem', { name })), name).toBe(true);
    await menu.getByRole('menuitem', { name: 'Section' }).click();
    await expect(row(page, 'New section')).toHaveCount(1);
    await expect(page.locator('.v3-dbar-msg')).toContainText('2 changes');
  });
}

test('a heading row is on the sunk ground under an ink rule, its title bold', async ({ page }) => {
  await openScene(page, 'S255-bulk');
  const styles = await row(page, 'Fast Songs').evaluate((tr) => {
    const root = tr.closest('.v3')!;
    const probe = document.createElement('div');
    probe.style.cssText = 'background: var(--sunk); border-top: 1px solid var(--ink)';
    root.append(probe);
    const want = { sunk: getComputedStyle(probe).backgroundColor, ink: getComputedStyle(probe).borderTopColor };
    probe.remove();
    return {
      want,
      cells: [...tr.children].map((cell) => ({ ground: getComputedStyle(cell).backgroundColor, rule: getComputedStyle(cell).borderTopColor })),
      weight: getComputedStyle(tr.querySelector('textarea')!).fontWeight,
    };
  });
  for (const cell of styles.cells) expect(cell).toEqual({ ground: styles.want.sunk, rule: styles.want.ink });
  expect(styles.weight).toBe('700');
});

test('nothing is sent before Save', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) requests.push(`${request.method()} ${request.url()}`);
  });
  const writes = () => page.evaluate(() => (window as unknown as { __writes?: string[] }).__writes ?? []);
  await openScene(page, 'S255-bulk');
  await duration(page, 'Fast Songs').dblclick();
  const sheet = page.getByRole('dialog', { name: 'Section timing' });
  await sheet.getByLabel('Ends at', { exact: true }).and(page.locator('input')).fill('09:20');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(duration(page, 'Fast Songs')).toContainText('9:20 AM');
  await addRow(page).click();
  await page.getByRole('menuitem', { name: 'Section' }).click();
  await expect(page.locator('.v3-dbar-msg')).toContainText('2 changes');
  expect(await writes()).toEqual([]);
  expect(requests).toEqual([]);
  await page.locator('.v3-dbar').getByRole('button', { name: 'Save' }).click();
  await expect.poll(writes).toEqual(['draft']);
});

test('Enter on a heading set time opens Section timing and Escape returns to the cell', async ({ page }) => {
  await openScene(page, 'S255-bulk');
  await duration(page, 'Slow Songs').click();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Section timing' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(duration(page, 'Slow Songs')).toBeFocused();
});

test('a row dragged across a heading leaves both rows their type', async ({ page }) => {
  await openScene(page, 'S255-bulk');
  const titles = () => table(page).locator('tbody tr[data-row] textarea').evaluateAll((boxes) => boxes.map((el) => (el as HTMLTextAreaElement).value));
  const before = await titles();
  await row(page, 'MC1').locator('th').hover();
  const grip = await box(row(page, 'MC1').locator('.v3-bk-grip'));
  const target = await box(row(page, 'Welcome').locator('th'));
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, target.y + 4, { steps: 10 });
  await page.mouse.up();
  await expect.poll(titles).not.toEqual(before);
  expect((await titles()).indexOf('MC1')).toBeLessThan((await titles()).indexOf('Welcome'));
  await expect(row(page, 'Welcome')).toHaveClass(/v3-bk-sec/);
  await expect(row(page, 'MC1')).not.toHaveClass(/v3-bk-sec/);
});
