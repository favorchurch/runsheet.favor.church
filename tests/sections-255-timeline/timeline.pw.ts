import { expect, test, type Page } from 'playwright/test';
import { openScene } from './ready';

/**
 * Runsheet 255, DESIGN.md A1: the heading row as a browser draws it, and no sideways page scroll. What the
 * rows say and when is tested in Jest (src/v3/workspace/__tests__/sections/).
 */
const SCENES = [
  'S255-timeline',
  'S255-before',
  'S255-open',
  'S255-over',
  'S255-free',
  'S255-viewer',
  'S255-lighting',
  'S255-reorder',
  'S255-swiped',
  'S255-live',
  'S255-live-hidden',
  'S255-template',
  'S255-templates',
];
const WIDTHS = [360, 390, 820, 1440];

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The value a token has on the workspace, as the browser computes a colour. */
const token = (page: Page, name: string) =>
  page.evaluate((property) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${property})`;
    document.querySelector('.v3-ws')!.appendChild(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);

const heading = (page: Page, title: string) => page.locator('.v3-ws-list > li.v3-sec', { has: page.getByText(title, { exact: true }) });

for (const width of WIDTHS) {
  test.describe(`at ${width}`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const id of SCENES) {
      test(`${id} does not scroll sideways`, async ({ page }) => {
        await openScene(page, id);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      });
    }

    test('draws the heading row on the page ground under an ink rule', async ({ page }) => {
      await openScene(page, 'S255-timeline');
      const row = heading(page, 'Fast Songs');
      await expect(row.locator('.v3-act-time')).toHaveCount(0);
      const drawn = await row.evaluate((li) => {
        const of = (selector: string) => {
          const element = li.querySelector<HTMLElement>(selector)!;
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return { size: style.fontSize, weight: style.fontWeight, colour: style.color, left: box.left, right: box.right };
        };
        const item = getComputedStyle(li);
        return {
          rule: [item.borderTopWidth, item.borderTopStyle, item.borderTopColor],
          ground: getComputedStyle(li.querySelector('.v3-ws-slide')!).backgroundColor,
          height: li.querySelector('.v3-act-h')!.getBoundingClientRect().height,
          title: of('.v3-act-title'),
          time: of('.v3-sec-t'),
          chevron: of('.v3-chev'),
          activityTime: document.querySelector('.v3-ws-item:not(.v3-sec) .v3-act-time')!.getBoundingClientRect().left,
        };
      });
      expect(drawn.rule).toEqual(['1px', 'solid', await token(page, '--ink')]);
      expect(drawn.ground).toBe(await token(page, '--bg'));
      expect(drawn.height).toBeGreaterThanOrEqual(44);
      expect([drawn.title.size, drawn.title.weight]).toEqual(['18px', '700']);
      expect(Math.abs(drawn.title.left - drawn.activityTime)).toBeLessThanOrEqual(1);
      expect([drawn.time.size, drawn.time.colour]).toEqual(['13px', await token(page, '--muted')]);
      expect(drawn.time.left).toBeGreaterThan(drawn.title.left);
      expect(drawn.time.right).toBeLessThanOrEqual(drawn.chevron.left);
    });

    test('shows the overrun in the warning colour, and keeps a swiped or condensed heading clear', async ({ page }) => {
      await openScene(page, 'S255-over');
      const off = heading(page, 'Fast Songs').locator('.v3-sec-off');
      await expect(off).toHaveText('3 min over');
      expect(await off.evaluate((element) => getComputedStyle(element).color)).toBe(await token(page, '--warn'));
      await openScene(page, 'S255-reorder');
      const condensed = heading(page, 'Fast Songs');
      await expect(condensed.locator('.v3-act-grip')).toBeVisible();
      const time = (await condensed.locator('.v3-sec-t').boundingBox())!;
      const grip = (await condensed.locator('.v3-act-grip').boundingBox())!;
      expect(time.x + time.width).toBeLessThanOrEqual(grip.x + 1);
      await openScene(page, 'S255-swiped');
      await expect(heading(page, 'Fast Songs')).toHaveAttribute('data-swipe', 'end');
      await expect(heading(page, 'Fast Songs').locator('.v3-sec-t')).toBeHidden();
      await expect(heading(page, 'Fast Songs').locator('.v3-act-title')).toBeVisible();
    });
  });
}

test('gives a viewer the set time alone, and an empty heading as plain text', async ({ page }) => {
  await openScene(page, 'S255-viewer');
  await expect(heading(page, 'Fast Songs').locator('.v3-sec-t')).toHaveText('Ends 9:15 AM');
  await expect(page.locator('.v3-sec-off')).toHaveCount(0);
  await expect(heading(page, 'Welcome').getByRole('button')).toHaveCount(0);
  await expect(heading(page, 'Welcome').getByRole('heading', { level: 3 })).toHaveText('Welcome');
});

test('keeps the running heading above the first activity shown while Earlier is hidden', async ({ page }) => {
  await openScene(page, 'S255-live-hidden');
  const rows = page.locator('.v3-ws-list > li');
  await expect(rows.nth(0)).toContainText('Earlier');
  await expect(rows.nth(1)).toContainText('Message');
  await expect(rows.nth(1)).toHaveClass(/v3-sec/);
});

test('leaves a runsheet of today without headings', async ({ page }) => {
  await openScene(page, 'S255-before');
  await expect(page.locator('.v3-sec')).toHaveCount(0);
});
