import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { STORAGE_KEY_VIEW_MODE } from '../../src/lib/userPreferences';
import { setUpState } from './ready';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/read/. Skipped unless SECTIONS_SHOTS names the
 * code being pictured ('before' or 'after'). SECTIONS_SHOTS_DIR and SECTIONS_SHOTS_IDS let a copy of the
 * old code write here, with only the fixtures it can serve.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = process.env.SECTIONS_SHOTS_DIR ?? path.resolve(__dirname, '../../docs/v3/255-sections-build/read');
const ids = (
  process.env.SECTIONS_SHOTS_IDS ??
  'S255-classic,S255-classic-over,S255-classic-compare,S255-classic-plain,S255-pdf,S255-pdf-plain,' +
    // These five have no "before" picture: the old code cannot serve them.
    'S255-classic-compare-full,S255-classic-diff,S255-classic-live,S255-classic-heading-edit,S255-classic-compare-keys'
).split(',');

/**
 * Compare scrolls its list inside a frame as tall as the viewport, which a full-page picture does not open
 * up. Grow the viewport until nothing is left scrolled out of sight below.
 */
async function showWholeHeight(page: Page, width: number, height: number) {
  const hidden = () =>
    page.evaluate(() =>
      Math.max(
        0,
        ...Array.from(document.body.querySelectorAll('*'))
          .filter((element) => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
          .map((element) => element.scrollHeight - element.clientHeight),
      ),
    );
  let tall = height;
  // A dialog capped at 90% of the window leaves a tenth hidden each pass, so it takes several.
  for (let attempt = 0; attempt < 10; attempt++) {
    const more = await hidden();
    if (more <= 0) return;
    tall += more;
    await page.setViewportSize({ width, height: tall });
  }
  expect(await hidden()).toBeLessThanOrEqual(0);
}

/** Scrolls every sideways scroll area to its far end. Returns whether there was one to scroll. */
const scrollAcross = (page: Page) =>
  page.evaluate(() => {
    let scrolled = false;
    for (const element of Array.from(document.body.querySelectorAll('*'))) {
      if (!['auto', 'scroll'].includes(getComputedStyle(element).overflowX) || element.scrollWidth <= element.clientWidth) continue;
      element.scrollLeft = element.scrollWidth;
      scrolled = true;
    }
    return scrolled;
  });

const SIZES: [string, number, number][] = [
  ['desktop', 1440, 900],
  ['390', 390, 844],
];
/**
 * The plain Classic table also at 360, where the row above it wraps (the one difference from main without
 * sections). Its 390 pair shows that nothing moved there. The live card also at 360, where its row wraps.
 * A size named "-table" is the Table view on a phone, which opens on cards unless asked.
 */
const EXTRA_SIZES: Record<string, [string, number, number][]> = {
  'S255-classic': [['390-table', 390, 844]],
  'S255-classic-plain': [['360', 360, 780]],
  'S255-classic-live': [['360', 360, 780]],
};

/**
 * Mark Music shows on hover only: each picture has the pointer over one title cell of the table, outlined,
 * with the heading and an activity under it both in the frame.
 */
for (const [kind, title] of [
  ['activity', 'The Joy'],
  ['heading', 'Fast Songs'],
] as const) {
  test(`picture mark-music ${kind} desktop`, async ({ page, browserName }) => {
    test.skip(phase !== 'after' || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY_VIEW_MODE, 'grid']);
    await page.goto('/dev/v3/S255-classic');
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await page.evaluate(() => document.fonts.ready);
    const row = (name: string) => page.locator('tbody tr', { hasText: name });
    await row('Fast Songs').evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const cell = row(title).locator('td', { hasText: title });
    await cell.evaluate((element) => ((element as HTMLElement).style.outline = '2px solid deeppink'));
    await cell.hover();
    if (kind === 'activity') await expect(cell.getByTitle('Mark cell as Music / Song')).toHaveCSS('opacity', '1');
    else await expect(cell.getByTitle(/Music/)).toHaveCount(0);
    const frame = (await page.getByTestId('table-overflow-container').boundingBox())!;
    const top = (await row('Pre-roll Starts').boundingBox())!.y;
    const last = (await row('The Joy').boundingBox())!;
    await page.screenshot({
      path: path.join(out, `${phase}-S255-classic-mark-music-${kind}-desktop.png`),
      clip: { x: frame.x, y: top, width: frame.width, height: last.y + last.height - top },
    });
  });
}

/** The card editor of an activity, which offers Mark Music. A heading's is S255-classic-heading-edit. */
test('picture mark-music activity editor 390', async ({ page, browserName }) => {
  test.skip(phase !== 'after' || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/v3/S255-classic');
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.locator('[id^="card_item_"]:not([data-section]) h4', { hasText: 'The Joy' }).click();
  await expect(page.getByRole('button', { name: 'Mark Music' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await showWholeHeight(page, 390, 844);
  await page.screenshot({ path: path.join(out, `${phase}-S255-classic-activity-edit-390.png`) });
});

for (const id of ids) {
  for (const [size, width, height] of [...SIZES, ...(EXTRA_SIZES[id] ?? [])]) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      if (size.endsWith('-table')) {
        await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY_VIEW_MODE, 'grid']);
      }
      await page.goto(`/dev/v3/${id}`);
      // The dev server's own badge floats over the page and would cover a row.
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      const ready = id.includes('pdf') ? page.getByTestId('pdf-page').first() : page.getByTestId('classic-fixture');
      await expect(ready).toBeVisible();
      const state = setUpState(page, id, width);
      if (state) await expect(state).toBeVisible();
      if (size.endsWith('-table')) await expect(page.getByTestId('table-overflow-container')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await showWholeHeight(page, width, height);
      // An open dialog covers the viewport, not the page under it: picture what is on screen.
      const fullPage = (await page.getByText(/^Edit Card #/).count()) === 0;
      const shot = (name: string) => page.screenshot({ path: path.join(out, `${phase}-${id}-${size}${name}.png`), fullPage });
      await shot('');
      // A table wider than its own area holds more than the first picture shows: a second one has it scrolled across.
      if (await scrollAcross(page)) await shot('-scrolled');
      if (size.endsWith('-table')) {
        // Part way across, where the footer's total label is.
        const label = page.locator('tfoot').getByText('Activity time:');
        await page.getByTestId('table-overflow-container').evaluate((area) => {
          const end = area.querySelector('tfoot td:last-child > span:last-child')!.getBoundingClientRect().right;
          area.scrollLeft += end - area.getBoundingClientRect().right + 8;
        });
        // The footer is below the window: bring it up without moving the table sideways.
        await label.scrollIntoViewIfNeeded();
        await expect(label).toBeInViewport({ ratio: 1 });
        // Back to the top, so the sticky toolbar is drawn in its own place. The viewport is first made as
        // tall as the page, which keeps the footer in view from there.
        await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(label).toBeInViewport({ ratio: 1 });
        await shot('-total');
      }
    });
  }
}
