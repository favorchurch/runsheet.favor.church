import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 542: the Cards scenes in a browser. A fixture sends no request, so each scene also lists the writes it
 * asked for (window.__writes). Both are recorded: a scene that does not press Save may have neither.
 */

const SIZES = { 390: 844, 820: 1180, 1440: 900 } as const;
type Width = keyof typeof SIZES;
const WIDTHS = [390, 820, 1440] as const;

/** 9:47 AM in Manila on the scenes' Sunday. */
const NOW = '2026-12-20T01:47:00Z';

/** What tells each scene is on screen. */
const SCENES: Record<string, (page: Page) => Promise<void>> = {
  'c-new': (page) => expect(page.getByRole('heading', { name: 'New activity' })).toBeVisible(),
  'c-changed': (page) => expect(page.locator('.v3-ed').getByText('Not saved yet.')).toBeVisible(),
  'c-saving': (page) => expect(page.locator('.v3-ed button[aria-busy="true"], .v3-ed button:has-text("Saving")').first()).toBeVisible(),
  'c-saved': (page) => expect(page.locator('.v3-ws-list').getByText('MC2 and offering')).toBeVisible(),
  'c-failed': (page) => expect(page.locator('.v3-ed').getByRole('alert')).toContainText('Could not save.'),
  'c-partly': (page) => expect(page.locator('.v3-ed').getByRole('alert')).toContainText('Duration is not saved.'),
  'c-conflict': (page) => expect(page.locator('.v3-ed').getByRole('alert')).toContainText('Paolo Reyes saved Duration'),
  'c-leaving': (page) => expect(page.getByRole('dialog', { name: 'Save changes to MC2?' })).toBeVisible(),
  'c-found': (page) => expect(page.getByRole('dialog', { name: 'Pick up your unsaved changes?' })).toBeVisible(),
  'c-live': (page) => expect(page.locator('.v3-ed').getByText('Not saved yet.')).toBeVisible(),
  'c-cancelled': (page) => expect(page.locator('.v3-toast')).toContainText('Changes to MC2 discarded'),
  'c-reorder': async (page) => {
    // The end of the scene: both rows moved, and MC2 selected.
    await expect(page.locator('.v3-ws-list [aria-pressed="true"]')).toContainText('MC2');
    await expect(page.locator('.v3-sync')).toContainText('not saved');
  },
  'c-readonly': (page) => expect(page.locator('.v3-ws-list > li.v3-ws-item').first()).toBeVisible(),
};

/** The scenes that press Save once: the only write they may ask for. */
const PRESSES_SAVE = ['c-saving', 'c-saved', 'c-failed', 'c-partly', 'c-conflict'];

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
  });
}

for (const [scene, width] of [
  ['c-leaving', 390],
  ['c-leaving', 820],
  ['c-leaving', 1440],
  ['x-compare-leaving', 1440],
] as const) {
  test(`issue 558: at ${width} the Save changes question of ${scene} covers the editor, which takes no press`, async ({ page }) => {
    await page.setViewportSize({ width, height: SIZES[width] });
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(`/dev/v3/S542-${scene}`);
    const question = page.getByRole('dialog', { name: 'Save changes to MC2?' });
    await expect(question).toBeVisible();
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await settled(page);
    // What a press would land on, over the whole editor: the question or its shade, never the editor.
    const hit = await page.locator('.v3-ed').evaluate((editor) => {
      const { left, top, right, bottom } = editor.getBoundingClientRect();
      let editorHits = 0;
      let shade = 0;
      for (let x = left + 5; x < Math.min(right, window.innerWidth); x += 20) {
        for (let y = top + 5; y < Math.min(bottom, window.innerHeight); y += 20) {
          const at = document.elementFromPoint(x, y);
          if (editor.contains(at)) editorHits += 1;
          if (at?.classList.contains('v3-scrim')) shade += 1;
        }
      }
      return { editorHits, shade };
    });
    expect(hit.editorHits).toBe(0);
    expect(hit.shade).toBeGreaterThan(0);
    // The question itself still works.
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toHaveCount(0);
    await expect(page.locator('.v3-ed')).toBeVisible();
  });
}

test('B1: "Reordering" is not cut off at 390, and the chip says the moves are not saved', async ({ page }) => {
  await open(page, 'c-reorder', 390);
  const word = page.locator('.v3-wsbar[data-state="reorder"] .v3-wsbar-title b');
  expect(await word.evaluate((node) => node.scrollWidth <= node.clientWidth || node.clientWidth === 0)).toBe(true);
  const box = (await word.boundingBox())!;
  const next = (await page.locator('.v3-wsbar[data-state="reorder"] .v3-wsbar-ic').first().boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(next.x);
  const save = (await page.locator('.v3-wsbar[data-state="reorder"]').getByRole('button', { name: 'Save' }).boundingBox())!;
  expect(save.x + save.width).toBeLessThanOrEqual(390);
  await expect(page.locator('.v3-sync')).toContainText('not saved');
});

test('typing, hiding, waiting and leaving send nothing', async ({ page }) => {
  const writes = recordWrites(page);
  await open(page, 'c-changed', 1440);
  const title = page.locator('.v3-ed').getByRole('textbox', { name: 'Title' });
  await title.fill('MC2 and the offering');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(3_000);
  await page.locator('.v3-ed').getByRole('button', { name: 'Close editor' }).click();
  await page.getByRole('dialog', { name: 'Save changes to MC2?' }).getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('.v3-ed')).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(await asked(page)).toEqual([]);
});

test('Back asks first, and Keep editing leaves every letter', async ({ page }) => {
  await open(page, 'c-changed', 390);
  // Set on this load only. A reload loses it, and the fixture would replay the scene as if nothing had happened.
  await page.evaluate(() => ((window as unknown as { __mark?: number }).__mark = 1));
  const sameLoad = () => page.evaluate(() => (window as unknown as { __mark?: number }).__mark);
  const question = page.getByRole('dialog', { name: 'Save changes to MC2?' });
  const title = page.locator('.v3-ed').getByRole('textbox', { name: 'Title' });
  await page.goBack();
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(title).toHaveValue('MC2 and offering');
  // Back with the question open answers Keep editing.
  await page.goBack();
  await expect(question).toBeVisible();
  await page.goBack();
  await expect(question).toHaveCount(0);
  await expect(title).toHaveValue('MC2 and offering');
  expect(await sameLoad()).toBe(1);
});

/**
 * SHOTS=1: each built screen beside its stamped picture, in docs/v3/542-save-cancel-build/cards/. STAMPED names
 * the folder of the stamped pictures, `<scene>-<width>.png`.
 */
const OUT = path.resolve(__dirname, '../../docs/v3/542-save-cancel-build/cards');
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