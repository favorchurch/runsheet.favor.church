import { expect, test, type Locator, type Page } from 'playwright/test';
import { LOOK_KEY } from '../../src/v3/type-controls/look';

/** Issue 308 acceptance in the browser: the 20 stamped scenes and the four made for the visual review, the 44px line, targets, sticky offset and closing the sheet. */

const WIDTHS = [
  [360, 780],
  [390, 844],
  [820, 1180],
  [1440, 900],
] as const;

type Shows = { line: boolean; sheet?: boolean; editor?: boolean; classic?: boolean };
const SCENES: Record<string, Shows> = {
  timeline: { line: true },
  'bulk-edit': { line: true },
  compare: { line: true },
  live: { line: true },
  'one-change': { line: true },
  'other-day': { line: true },
  'all-ticked': { line: true, sheet: true },
  unticked: { line: true, sheet: true },
  'nothing-ticked': { line: true, sheet: true },
  long: { line: true, sheet: true },
  phases: { line: true, sheet: true },
  'none-fit': { line: true, sheet: true },
  loading: { line: true, sheet: true },
  error: { line: true, sheet: true },
  applying: { line: true, sheet: true },
  applied: { line: false },
  failed: { line: true, sheet: true },
  dismissed: { line: false },
  offline: { line: false },
  viewer: { line: false },
  editor: { line: true, editor: true },
  'classic-line': { line: true, classic: true },
  'classic-ticked': { line: true, sheet: true, classic: true },
  'classic-failed': { line: true, sheet: true, classic: true },
};

const line = (page: Page) => page.locator('.v3-ap-line');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Apply to other services' });
const review = (page: Page) => page.getByRole('button', { name: 'Review' });
const lookOf = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-look'));

async function openScene(page: Page, scene: string) {
  await page.goto(`/dev/v3/A308-${scene}`);
  await page.locator(`html[data-apply-scene="${scene}"]`).waitFor({ timeout: 120_000 });
  if (SCENES[scene].line) await expect(line(page)).toBeVisible();
  if (SCENES[scene].sheet) await expect(sheet(page)).toBeVisible();
  if (SCENES[scene].editor) await expect(page.getByLabel('Title')).toHaveValue('Sermon');
  if (SCENES[scene].sheet || SCENES[scene].editor) {
    // The sheet and the editor slide in: measure them at rest.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  }
}

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (!found) throw new Error(`no box for ${target}`);
  return found;
}

/** A control's hit area, allowing for sub-pixel layout. */
async function atLeast44(target: Locator, what: string) {
  const { width, height } = await box(target);
  expect.soft(Math.round(width * 10) / 10, `${what} width`).toBeGreaterThanOrEqual(44);
  expect.soft(Math.round(height * 10) / 10, `${what} height`).toBeGreaterThanOrEqual(44);
}

const overflow = (page: Page) =>
  page.evaluate(() => {
    const wide = (el: Element) => el.scrollWidth - el.clientWidth;
    return {
      page: wide(document.documentElement),
      sheet: Math.max(0, ...[...document.querySelectorAll('.v3-sheet, .v3-sheet-b, .v3-sheet-f, .v3-ap-line')].map(wide)),
    };
  });

for (const [width, height] of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height } });
    for (const [scene, shows] of Object.entries(SCENES)) {
      test(`${scene}: no sideways scroll, 44px line and targets`, async ({ page }) => {
        await openScene(page, scene);
        expect(await overflow(page)).toEqual({ page: 0, sheet: 0 });
        expect(await lookOf(page)).toBe(shows.classic ? 'classic' : null);
        // A fixture's look is for its own render: nothing is saved for the next one.
        expect(await page.evaluate((key) => localStorage.getItem(key), LOOK_KEY)).toBeNull();
        await expect(line(page)).toHaveCount(shows.line ? 1 : 0);
        await expect(sheet(page)).toHaveCount(shows.sheet ? 1 : 0);
        if (shows.line) {
          expect((await box(line(page))).height).toBe(44);
          // With the sheet open the line is behind it and out of the accessibility tree.
          await atLeast44(page.locator('.v3-ap-rev'), 'Review');
          await atLeast44(line(page).locator('.v3-btn'), 'Dismiss');
          // The short words under 600px.
          await expect(line(page).locator('.v3-ap-long')).toBeVisible({ visible: width >= 600 });
        }
        if (shows.sheet) {
          await atLeast44(sheet(page).getByRole('button', { name: 'Close' }), 'Close');
          for (const row of await sheet(page).locator('.v3-act-check').all()) await atLeast44(row, 'check row');
          for (const button of await sheet(page).locator('.v3-sheet-f .v3-btn, .v3-ap-status .v3-btn').all()) await atLeast44(button, 'sheet button');
        }
        if (scene === 'applied') await expect(page.getByText('Applied to 11AM and 4PM.')).toBeVisible();
      });
    }

    test('long list: the Apply button stays in view', async ({ page }) => {
      await openScene(page, 'long');
      const button = sheet(page).getByRole('button', { name: 'Apply 10 changes to 2 services' });
      await expect(button).toBeInViewport({ ratio: 1 });
      const body = sheet(page).locator('.v3-sheet-b');
      expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await body.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect(button).toBeInViewport({ ratio: 1 });
    });
  });
}

/** Bottom of the sticky header, and top of `selector`, both on screen. */
const edges = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const header = document.querySelector('.v3-ws-top')!.getBoundingClientRect();
    return { header: header.bottom, top: document.querySelector(target)!.getBoundingClientRect().top };
  }, selector);

/** The element sits `44px` higher once the line is dismissed, and nothing else moved it. */
async function movesWithTheLine(page: Page, selector: string) {
  // Compare reads the other service after the page is idle.
  await expect(page.locator(selector).first()).toBeAttached();
  const before = await edges(page, selector);
  await line(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(line(page)).toHaveCount(0);
  await expect.poll(async () => Math.round(before.top - (await edges(page, selector)).top), { message: selector }).toBe(44);
  const after = await edges(page, selector);
  expect(Math.round(before.header - after.header)).toBe(44);
  expect(Math.round(before.top - before.header)).toBe(Math.round(after.top - after.header));
}

test.describe('sticky offset', () => {

  test.describe('desktop', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    for (const selector of ['.v3-ws-cols', '.v3-ws-side']) {
      test(`timeline ${selector} stays under the header, with and without the line`, async ({ page }) => {
        await openScene(page, 'timeline');
        await page.evaluate(() => window.scrollTo(0, 600));
        await expect.poll(async () => Math.abs(Math.round((await edges(page, selector)).top - (await edges(page, selector)).header))).toBe(0);
        await movesWithTheLine(page, selector);
      });
    }

    test('the editor pane starts under the line', async ({ page }) => {
      await openScene(page, 'timeline');
      await page.getByRole('button', { name: /Sermon/ }).first().click();
      await page.getByRole('button', { name: /^Edit/ }).first().click();
      const pane = '.v3-ws-editor';
      await expect(page.locator(pane)).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 600));
      await expect.poll(async () => Math.abs(Math.round((await edges(page, pane)).top - (await edges(page, pane)).header))).toBe(0);
      await movesWithTheLine(page, pane);
    });

    test('bulk edit head', async ({ page }) => {
      await openScene(page, 'bulk-edit');
      await movesWithTheLine(page, '.v3-bk-grid thead th');
    });

    test('compare head', async ({ page }) => {
      await openScene(page, 'compare');
      await movesWithTheLine(page, '.v3-cmp-tb thead th');
    });
  });

  test.describe('phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('bulk edit head', async ({ page }) => {
      await openScene(page, 'bulk-edit');
      await movesWithTheLine(page, '.v3-bk-grid thead th');
    });

    test('compare head and its pinned names', async ({ page }) => {
      await openScene(page, 'compare');
      await page.evaluate(() => window.scrollTo(0, 700));
      // The names are placed by script, from the header's height.
      const pinned = async () => Math.round((await edges(page, '.v3-cmp-pin[data-on]')).top - (await edges(page, '.v3-cmp-pin')).header);
      await expect(page.locator('.v3-cmp-pin[data-on]')).toHaveCount(1);
      await expect.poll(async () => Math.abs(await pinned())).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 0));
      await movesWithTheLine(page, '.v3-cmp-t');
      await page.evaluate(() => window.scrollTo(0, 700));
      await expect(page.locator('.v3-cmp-pin[data-on]')).toHaveCount(1);
      await expect.poll(async () => Math.abs(await pinned())).toBe(0);
    });
  });
});

test.describe('closing the sheet', () => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height } });

      async function openSheet(page: Page) {
        await openScene(page, 'timeline');
        await review(page).click();
        await expect(sheet(page)).toBeVisible();
        await expect(sheet(page).getByRole('button', { name: 'Apply 4 changes to 2 services' })).toBeVisible();
      }

      for (const [name, close] of [
        ['Escape', (page: Page) => page.keyboard.press('Escape')],
        ['X', (page: Page) => sheet(page).getByRole('button', { name: 'Close' }).click()],
        ['outside click', (page: Page) => page.mouse.click(5, 5)],
        ['Back', (page: Page) => page.goBack()],
      ] as const) {
        test(`${name} closes it, keeps the line and returns focus to Review`, async ({ page }) => {
          await openSheet(page);
          const url = page.url();
          await close(page);
          await expect(sheet(page)).toHaveCount(0);
          await expect(line(page)).toBeVisible();
          await expect(review(page)).toBeFocused();
          expect(page.url()).toBe(url);
        });
      }

      test('while applying, neither X, Escape, Back nor outside click closes it', async ({ page }) => {
        await openScene(page, 'applying');
        await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeDisabled();
        for (const box of await sheet(page).getByRole('checkbox').all()) await expect(box).toBeDisabled();
        const url = page.url();
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 5);
        await page.evaluate(() => history.back());
        await expect(sheet(page)).toBeVisible();
        expect(page.url()).toBe(url);
      });
    });
  }
});

test.describe('focus once the sheet has read, as the stamped scenes show', () => {
  const service = (page: Page) => sheet(page).locator('.v3-ap-svcs input').first();
  const SHOWN: [string, (page: Page) => Locator][] = [
    ['loading', (page) => sheet(page).getByRole('button', { name: 'Close' })],
    ['all-ticked', service],
    ['error', (page) => sheet(page).getByRole('button', { name: 'Try again' })],
    ['failed', service],
    ['classic-ticked', service],
    ['classic-failed', service],
  ];
  for (const [scene, focused] of SHOWN) {
    test(scene, async ({ page }) => {
      await openScene(page, scene);
      await expect(focused(page)).toBeFocused();
    });
  }

  // These two open on the line alone: the sheet is opened by hand.
  for (const scene of ['editor', 'classic-line']) {
    test(`${scene}: from Review to the first service, and back on Escape`, async ({ page }) => {
      await openScene(page, scene);
      // A reload would take this mark, and whatever was open, with it.
      await page.evaluate(() => Object.assign(window, { kept: true }));
      const entry = () => page.evaluate(() => (history.state as { __runsheetOverlay?: string } | null)?.__runsheetOverlay ?? null);
      const before = await entry();
      await review(page).click();
      await expect(service(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      // The sheet steps back over its history entry a moment after it closes.
      await expect.poll(entry).toBe(before);
      await expect(review(page)).toBeFocused();
      expect(await page.evaluate(() => 'kept' in window)).toBe(true);
      if (SCENES[scene].editor) await expect(page.getByLabel('Title')).toHaveValue('Sermon');
    });
  }
});

/** WCAG contrast of each match's text against what is painted behind it. */
const contrasts = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext('2d', { willReadFrequently: true })!;
    /** Any CSS colour, whatever its syntax, as sRGB over white. */
    const rgb = (color: string) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (color: number[]) => {
      const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const behind = (el: Element) => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (rgb(color)[3] === 255) return rgb(color);
      }
      return [255, 255, 255, 255];
    };
    return [...document.querySelectorAll(target)].map((el) => {
      const a = luminance(rgb(getComputedStyle(el).color));
      const b = luminance(behind(el));
      return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
    });
  }, selector);

test.describe('contrast in both looks', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const CHECKS: [string, string[]][] = [
    ['timeline', ['.v3-ap-line p', '.v3-ap-rev']],
    ['long', ['.v3-ap-warn', '.v3-ap-f', '.v3-ap-added', '.v3-ap-val del', '.v3-act-check-hint > span:not([class])']],
    ['failed', ['.v3-ap-warn', '.v3-ap-bad', '.v3-ap-left']],
    ['phases', ['.v3-ap-ph']],
  ];
  for (const look of ['green', 'classic']) {
    for (const [scene, selectors] of CHECKS) {
      test(`${look}: ${scene} text reads at 4.5:1`, async ({ page, browserName }) => {
        // Saved before the page loads: the app puts the saved look back over one set afterwards.
        if (look === 'classic') await page.addInitScript((key) => localStorage.setItem(key, 'classic'), LOOK_KEY);
        await openScene(page, scene);
        expect(await lookOf(page)).toBe(look === 'classic' ? 'classic' : null);
        for (const selector of selectors) {
          const found = await contrasts(page, selector);
          expect(found.length, selector).toBeGreaterThan(0);
          // The figures docs/design/308-apply-to-day/CONTRAST.md lists.
          console.log(`contrast|${browserName}|${look}|${scene}|${selector}|${[...new Set(found)].sort((a, b) => a - b).join(' ')}`);
          expect(Math.min(...found), `${look} ${selector}`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});
