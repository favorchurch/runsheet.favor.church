import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 542, what the stamped pictures ask of the built screens: the row lines of the pinned Activity column after
 * rows are reordered or a row grows for a refused cell's words, the bar at 390, and the space in the Review, Leaving
 * and Found dialogs.
 */

const HEIGHTS = { 360: 800, 375: 812, 389: 844, 390: 844, 820: 1180, 1440: 900 } as const;
type Width = keyof typeof HEIGHTS;

/** 9:47 AM in Manila on the scenes' Sunday. */
const NOW = '2026-12-20T01:47:00Z';

async function open(page: Page, route: string, width: Width) {
  await page.setViewportSize({ width, height: HEIGHTS[width] });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(`/dev/v3/S542-${route}`);
}

/** The page is ready to be measured: fonts in, nothing still coming in, the dev server's badge gone. */
async function still(page: Page) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

const REORDERED: ReadonlyArray<[string, Width, (page: Page) => Promise<void>]> = [
  ['t-cancelled', 390, (page) => expect(page.locator('.v3-toast')).toContainText('6 changes discarded')],
  ['t-cancelled', 820, (page) => expect(page.locator('.v3-toast')).toContainText('6 changes discarded')],
  ['t-saved', 390, (page) => expect(page.locator('.v3-dbar-msg')).toHaveText('Saved')],
  ['t-partly', 390, (page) => expect(page.locator('.v3-dbar-msg')).toContainText('1 not saved')],
  // The row of the empty title grows for its words.
  ['t-invalid', 1440, (page) => expect(page.locator('.v3-bk-problem')).toBeVisible()],
];

for (const [scene, width, ready] of REORDERED) {
  test(`${scene} at ${width} draws the line under every Activity cell`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Chromium is where the line was lost.');
    await open(page, scene, width);
    await ready(page);
    await still(page);
    // The column is drawn again two frames after the rows change.
    await page.waitForTimeout(500);
    // Read off the picture: the styles say the border is there also when it is not painted.
    const picture = (await page.screenshot({ scale: 'css' })).toString('base64');
    const lines = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ink = canvas.getContext('2d')!;
      ink.drawImage(image, 0, 0);
      const colour = (x: number, y: number) => ink.getImageData(x, y, 1, 1).data.slice(0, 3).join();
      return Array.from(document.querySelectorAll('.v3-bk-grid tbody tr[data-row] > th')).flatMap((cell, row) => {
        const box = cell.getBoundingClientRect();
        // In the cell's padding, clear of its words.
        const x = Math.round(box.right) - 6;
        const end = Math.round(box.bottom);
        // Only a line that is on screen with nothing over it.
        if (![end - 5, end - 1].every((y) => cell.contains(document.elementFromPoint(x, y)))) return [];
        return [{ row, drawn: [end - 2, end - 1].some((y) => colour(x, y) !== colour(x, end - 5)) }];
      });
    }, picture);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.filter((line) => !line.drawn)).toEqual([]);
  });
}

// Side and gap: what the stamp has from 390, and the tighter bar of a narrower phone.
for (const [width, side, gap] of [
  [360, '8px', '4px'],
  [375, '8px', '4px'],
  [389, '8px', '4px'],
  [390, '16px', '8px'],
] as const) {
  test(`the bar at ${width} has ${side} beside a button's words, and no bar wraps or cuts its words`, async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('runsheet.typeControls.v1', JSON.stringify({ v: 2, size: 3 })));
    await open(page, 'ui-bar', width);
    const bars = page.locator('.v3-dbar:not([data-tone="none"])');
    await expect(bars.first()).toBeVisible();
    await still(page);
    const changed = page.getByTestId('bar-changed').locator('.v3-btn');
    await expect(changed.first()).toHaveCSS('padding-left', side);
    await expect(changed.last()).toHaveCSS('padding-left', side);
    const saving = page.getByTestId('bar-saving');
    await expect(saving.locator('.v3-dbar-msg')).toHaveCSS('column-gap', gap);
    await expect(saving.locator('.v3-btn').last()).toHaveCSS('column-gap', gap);
    await expect(saving.locator('.v3-btn').last()).toHaveCSS('padding-left', side);
    const wrong = await bars.evaluateAll((all) =>
      all.flatMap((bar) => {
        const words = bar.querySelector('.v3-dbar-text')!;
        const fits =
          bar.getBoundingClientRect().height <= 62 &&
          bar.scrollWidth <= bar.clientWidth + 1 &&
          words.scrollWidth <= words.clientWidth + 1;
        return fits ? [] : [`${bar.getAttribute('data-tone')}: ${words.textContent}`];
      }),
    );
    expect(wrong).toEqual([]);
  });
}

for (const width of [390, 820, 1440] as const) {
  for (const [scene, name, paragraphs] of [
    ['t-leaving', 'Save 6 changes?', 1],
    ['t-found', 'Pick up your unsaved changes?', 2],
    ['c-leaving', 'Save changes to MC2?', 1],
    ['c-found', 'Pick up your unsaved changes?', 2],
  ] as const) {
    test(`${scene} at ${width} spaces its words as stamped`, async ({ page }) => {
      await open(page, scene, width);
      const dialog = page.getByRole('dialog', { name });
      await expect(dialog).toBeVisible();
      await still(page);
      const space = await dialog.evaluate((panel) => {
        const head = panel.querySelector('.v3-sheet-h')!.getBoundingClientRect();
        const foot = panel.querySelector('.v3-sheet-f')!.getBoundingClientRect();
        const words = Array.from(panel.querySelectorAll('.v3-sheet-b p'), (p) => p.getBoundingClientRect());
        return {
          above: Math.round(words[0].top - head.bottom),
          between: words.slice(1).map((box, i) => Math.round(box.top - words[i].bottom)),
          below: Math.round(foot.top - words[words.length - 1].bottom),
        };
      });
      // The body's 16, and 8 after each paragraph.
      expect(space).toEqual({ above: 16, between: paragraphs === 2 ? [8] : [], below: 24 });
    });
  }

  test(`Review at ${width} stands a cell's two values on the dialog ground`, async ({ page }) => {
    await open(page, 't-review', width);
    const dialog = page.getByRole('dialog', { name: '1 change to review' });
    await expect(dialog).toBeVisible();
    await still(page);
    const card = dialog.locator('.v3-dr-card');
    await expect(card).toHaveCSS('border-top-width', '0px');
    await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    // Its heading lines up with the words above it.
    const lead = (await dialog.locator('.v3-sheet-b > p').boundingBox())!;
    const head = (await card.locator('.v3-dr-head p').boundingBox())!;
    expect(Math.abs(head.x - lead.x)).toBeLessThanOrEqual(1);
  });
}

test('the other cards of Review keep the card', async ({ page }) => {
  await open(page, 'ui-review', 390);
  const cards = page.locator('.v3-dr-card');
  await expect(cards).toHaveCount(4);
  // The first is the cell with two values; then a row they deleted, a row deleted here, and two orders.
  expect(await cards.evaluateAll((all) => all.map((card) => getComputedStyle(card).borderTopWidth))).toEqual(['0px', '1px', '1px', '1px']);
});
