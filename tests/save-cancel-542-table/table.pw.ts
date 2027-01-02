import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 542: the Table in a browser. A fixture sends no request, so each test also reads the writes the fixture
 * was asked for (window.__writes). Both are recorded: without a Save there may be neither.
 */

const SIZES = { 390: 844, 820: 1180, 1440: 900 } as const;
type Width = keyof typeof SIZES;
const WIDTHS = [390, 820, 1440] as const;

/** 9:47 AM in Manila on the scenes' Sunday. */
const NOW = '2026-12-20T01:47:00Z';

const barText = (page: Page) => page.locator('.v3-dbar-msg');
const table = (page: Page) => page.getByRole('table', { name: 'Table grid' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

/** What tells each scene is on screen. */
const SCENES: Record<string, (page: Page) => Promise<void>> = {
  't-rest': async (page) => {
    await expect(table(page)).toBeVisible();
    await expect(barText(page)).toHaveText('');
    await expect(page.locator('.v3-bk-note')).toHaveText('Same plan as Cards. Nothing is stored until you save.', { useInnerText: false });
  },
  't-changed': (page) => expect(barText(page)).toContainText('6 changes'),
  't-saving': (page) => expect(barText(page)).toContainText('Saving 6 changes'),
  't-saved': (page) => expect(barText(page)).toHaveText('Saved'),
  't-failed': (page) => expect(barText(page)).toContainText('Could not save'),
  't-partly': (page) => expect(barText(page)).toContainText('1 not saved'),
  't-conflict': async (page) => {
    await expect(barText(page)).toContainText('1 to review');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },
  't-review': (page) => expect(dialog(page, '1 change to review')).toBeVisible(),
  't-leaving': (page) => expect(dialog(page, 'Save 6 changes?')).toBeVisible(),
  't-found': (page) => expect(dialog(page, 'Pick up your unsaved changes?')).toBeVisible(),
  't-offline': (page) => expect(page.locator('.v3-dbar').getByRole('button', { name: 'Save' })).toBeDisabled(),
  't-live': (page) => expect(barText(page)).toContainText('6 changes'),
  't-roles': (page) => expect(page.getByText('Key roles are stored when picked.')).toBeAttached(),
  't-cancelled': (page) => expect(page.locator('.v3-toast')).toContainText('6 changes discarded'),
  't-readonly': async (page) => {
    await expect(page.getByRole('table', { name: 'Runsheet table' })).toBeVisible();
    await expect(page.locator('.v3-dbar')).toHaveCount(0);
  },
};

/** The scenes that press Save once: the only write they may ask for. */
const PRESSES_SAVE = ['t-saving', 't-saved', 't-failed', 't-partly', 't-conflict', 't-review'];

const asked = (page: Page) => page.evaluate(() => (window as unknown as { __writes?: string[] }).__writes ?? []);

/** Every request that is not a read, from the moment the page opens. */
function recordWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${request.url()}`);
  });
  return writes;
}

/** Waits for anything still coming in: a dialog or toast on its way is pictured smaller than it is. */
function settled(page: Page) {
  return page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

async function open(page: Page, scene: string, width: Width) {
  await page.setViewportSize({ width, height: SIZES[width] });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(`/dev/v3/S542-${scene}`);
  await SCENES[scene](page);
  // The dev server's own badge floats over the page and would cover a control.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
}

/** The page goes to the background and is put away, then time passes: nothing may have been sent. */
async function hideAndWait(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(3_000);
}

/** A cell of the grid by its row and column: 0 Activity, 1 Duration, 2 People, 3 Detail, 4 Main instrument. */
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-cell="${row}:${col}"]`);
const rows = (page: Page) => table(page).locator('tbody tr[data-row]');
const menu = async (page: Page, row: number, action: string) => {
  await cell(page, row, 0).click({ button: 'right' });
  await page.getByRole('button', { name: action, exact: true }).click();
};

for (const width of WIDTHS) {
  test.describe(`at ${width}`, () => {
    for (const scene of Object.keys(SCENES)) {
      test(`${scene} is drawn, no wider than the screen, with no page error and no write`, async ({ page }) => {
        const writes = recordWrites(page);
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await open(page, scene, width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(errors).toEqual([]);
        expect(writes).toEqual([]);
        expect(await asked(page)).toEqual(PRESSES_SAVE.includes(scene) ? ['draft'] : []);
      });
    }

    test('the bar stands under the rows and over the foot or the tab bar, clear of every button', async ({ page }) => {
      await open(page, 't-changed', width);
      const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
      const bar = await box('.v3-dbar');
      const wrap = await box('.v3-bk-wrap');
      // The scroll area ends where the bar starts.
      expect(Math.abs(wrap.y + wrap.height - bar.y)).toBeLessThanOrEqual(1);
      const under = width < 900 ? await box('.v3-tabbar') : await box('.v3-bk-foot');
      expect(Math.abs(bar.y + bar.height - under.y)).toBeLessThanOrEqual(1);
      // Scrolled to the end, the last row and Add activity are above the bar, or Add activity is below it.
      await page.locator('.v3-bk-wrap').evaluate((node) => (node.scrollTop = node.scrollHeight));
      const last = (await rows(page).last().boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(bar.y + 1);
      const add = (await page.getByRole('button', { name: 'Add activity' }).boundingBox())!;
      const clear = (other: { x: number; y: number; width: number; height: number }) =>
        other.y + other.height <= bar.y + 1 || other.y >= bar.y + bar.height - 1 || other.x + other.width <= bar.x || other.x >= bar.x + bar.width;
      expect(clear(add)).toBe(true);
      // The View and Aa buttons float over the page: neither lies on the bar or on Add activity.
      for (const selector of ['.v3-ws-fab', '.tc-aa']) {
        const floating = await box(selector);
        expect(clear(floating)).toBe(true);
        const apart = floating.x >= add.x + add.width || floating.x + floating.width <= add.x || floating.y >= add.y + add.height || floating.y + floating.height <= add.y;
        expect(apart).toBe(true);
      }
    });
  });
}

test('every way of changing the Table joins one draft, and nothing is sent', async ({ page }) => {
  const writes = recordWrites(page);
  await open(page, 't-rest', 1440);

  // Typing: a duration and a title.
  await cell(page, 1, 1).dblclick();
  await cell(page, 1, 1).locator('input').fill('20');
  await page.keyboard.press('Enter');
  await cell(page, 0, 0).dblclick();
  await cell(page, 0, 0).locator('textarea').fill('Huddle and prayer');
  await page.keyboard.press('Enter');
  await expect(barText(page)).toContainText('2 changes');

  // Format: the open text cell's tools.
  await cell(page, 1, 3).dblclick();
  await expect(cell(page, 1, 3).locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(cell(page, 1, 3).locator('strong').first()).toBeVisible();
  // Tab opens the next cell: it is closed again, so that the clipboard keys are the grid's.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(table(page).locator('[data-editing]')).toHaveCount(0);

  // Copy and paste, then cut.
  await cell(page, 0, 3).click();
  await page.keyboard.press('ControlOrMeta+c');
  await cell(page, 2, 3).click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(cell(page, 2, 3)).toContainText('Service Producer walks');
  await cell(page, 5, 4).click();
  await page.keyboard.press('ControlOrMeta+x');
  await expect(cell(page, 5, 4)).not.toContainText('Electric guitar lead');

  // A person and a song picked.
  await cell(page, 2, 2).dblclick();
  await page.getByRole('searchbox', { name: 'Search people in Rock' }).fill('Ni');
  await page.getByRole('button', { name: 'Nico Santos' }).click();
  await page.keyboard.press('Escape');
  await expect(cell(page, 2, 2)).toContainText('Nico Santos');
  await menu(page, 3, 'Add song');
  await page.getByRole('searchbox', { name: 'Search the song library' }).fill('Open');
  await page.getByRole('button', { name: 'Open Heavens' }).click();
  await expect(cell(page, 3, 0)).toContainText('Open Heavens');

  // Add, insert, move, drag and delete.
  const before = await rows(page).count();
  await page.getByRole('button', { name: 'Add activity' }).click();
  await menu(page, 0, 'Insert below');
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(before + 2);
  await menu(page, 7, 'Move down');
  await expect(rows(page).nth(8)).toHaveClass(/v3-dm-moved/);
  await cell(page, 9, 0).click();
  const grip = (await rows(page).nth(9).locator('.v3-bk-grip').boundingBox())!;
  const target = (await rows(page).nth(11).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, target.y + target.height - 4, { steps: 8 });
  await page.mouse.up();
  await expect(table(page).locator('tr.v3-dm-moved')).toHaveCount(2);
  // Delete asks first (runsheet 756).
  await menu(page, 4, 'Delete row');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete row' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(rows(page).nth(4)).toHaveClass(/v3-dm-deleted/);

  await hideAndWait(page);
  expect(writes).toEqual([]);
  expect(await asked(page)).toEqual([]);
});

test('the keys of the Table, and Save by the keyboard sends once', async ({ page }) => {
  const writes = recordWrites(page);
  await open(page, 't-rest', 1440);

  // Enter keeps and moves down, Tab moves right, Escape drops only the open cell's typing.
  await cell(page, 1, 1).dblclick();
  await cell(page, 1, 1).locator('input').fill('20');
  await page.keyboard.press('Enter');
  await expect(cell(page, 2, 1)).toHaveAttribute('data-selected', '');
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Escape');
  await expect(cell(page, 2, 1).locator('input')).toHaveValue('5');
  await expect(cell(page, 1, 1).locator('input')).toHaveValue('20');
  await page.keyboard.press('Tab');
  await expect(cell(page, 2, 2)).toHaveAttribute('data-selected', '');

  // Shift+Enter is a new line in a text cell.
  await cell(page, 1, 3).dblclick();
  await expect(cell(page, 1, 3).locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Second line');
  await page.keyboard.press('Enter');
  await expect(barText(page)).toContainText('2 changes');

  // Undo and Redo step through the draft.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(barText(page)).toContainText('1 change');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(barText(page)).toContainText('2 changes');
  expect(await asked(page)).toEqual([]);

  // Escape in a text cell gives back its text, and keeps what was typed in the cell before it.
  const editorOf = (row: number, col: number) => cell(page, row, col).locator('[contenteditable="true"]');
  await cell(page, 0, 3).dblclick();
  await expect(editorOf(0, 3)).toBeFocused();
  await page.keyboard.type(' Kept.');
  await page.keyboard.press('Tab');
  await expect(editorOf(0, 4)).toBeFocused();
  await page.keyboard.type('Dropped');
  await page.keyboard.press('Escape');
  await expect(cell(page, 0, 3)).toContainText('Kept.');
  await expect(cell(page, 0, 4)).not.toContainText('Dropped');
  await expect(barText(page)).toContainText('3 changes');

  await page.keyboard.press('ControlOrMeta+s');
  await expect(barText(page)).toHaveText('Saved');
  expect(await asked(page)).toEqual(['draft']);
  expect(writes).toEqual([]);
});

/**
 * SHOTS=1: each built screen beside its stamped picture, in docs/v3/542-save-cancel-build/table/. STAMPED names
 * the folder of the stamped pictures, `<scene>-<width>.png`.
 */
const OUT = path.resolve(__dirname, '../../docs/v3/542-save-cancel-build/table');
test.describe('pictures', () => {
  test.skip(!process.env.SHOTS || !process.env.STAMPED, 'Set SHOTS=1 and STAMPED to take the pictures.');
  for (const width of WIDTHS) {
    for (const scene of Object.keys(SCENES)) {
      test(`${scene} at ${width}`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'The stamped pictures are Chromium.');
        await open(page, scene, width);
        const built = await page.screenshot();
        const stamped = fs.readFileSync(path.join(process.env.STAMPED!, `${scene}-${width}.png`));
        const image = (data: Buffer, label: string) =>
          `<figure style="margin:0"><figcaption style="font:700 14px sans-serif;padding:4px">${label}</figcaption><img width="${width}" src="data:image/png;base64,${data.toString('base64')}"></figure>`;
        await page.setViewportSize({ width: width * 2 + 16, height: SIZES[width] + 28 });
        await page.setContent(`<body style="margin:0;display:flex;gap:16px;background:#888">${image(stamped, 'Stamped')}${image(built, 'Built')}</body>`);
        fs.mkdirSync(OUT, { recursive: true });
        await page.screenshot({ path: path.join(OUT, `${scene}-${width}.png`), fullPage: true });
      });
    }
  }
});
