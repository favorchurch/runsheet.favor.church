import { expect, type Page } from 'playwright/test';
import { test } from '../songs-669/browser';

/**
 * Issue 740: the service tabs stay in one place, whatever else happens in the Table's bar. The bar reads Undo, Redo, tabs,
 * format tools, zoom, Cards, Table. On a phone the tabs lead it, as they did while nothing was open.
 */
const HERE = '/dev/v3/S670-tabs?view=bulk';
const WIDTHS = [1440, 1180, 1024, 820];

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Services of this day' });
const tab = (page: Page, name: RegExp) => tabs(page).getByRole('link', { name });
const bar = (page: Page) => page.locator('.v3-wsbar');
const button = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const formatting = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
const formatBox = (page: Page) => page.locator('.v3-wsbar-tools[data-part="format"]');

async function open(page: Page, width: number, address = HERE) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(address);
  await expect(page.locator('.v3-bk-grid')).toBeVisible();
}

async function openCell(page: Page, name: string) {
  const cell = field(page, name).locator('xpath=ancestor::*[self::td or self::th][1]');
  await cell.click();
  await cell.press('F2');
  await expect(field(page, name)).toHaveAttribute('contenteditable', 'true');
  await expect(formatting(page)).toBeVisible();
}

/** Escape gives up what was typed. Tab keeps it and opens the next cell, which Escape then closes. */
async function leaveCell(page: Page, { keep = false } = {}) {
  if (keep) {
    await page.keyboard.press('Tab');
    await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(formatting(page)).toHaveCount(0);
}

/** The left edge of the strip and of each tab. */
const edges = (page: Page) =>
  tabs(page).evaluate((nav) => [nav, ...nav.querySelectorAll('.v3-day-tab')].map((el) => Math.round(el.getBoundingClientRect().left * 100) / 100));

/** Every tab is whole inside the strip, and the strip ends before what comes after it. */
async function tabsAreWhole(page: Page) {
  const strip = (await tabs(page).boundingBox())!;
  for (const name of [/^9AM/, /^11AM/, /^4PM/]) {
    const box = (await tab(page, name).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(strip.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(strip.x + strip.width + 1);
  }
  if ((await formatBox(page).count()) === 0) return;
  expect((await formatBox(page).boundingBox())!.x).toBeGreaterThanOrEqual(strip.x + strip.width);
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of [...WIDTHS, 390]) {
  test(`${width}: the tabs stay where they are while cells open, close and change`, async ({ page }) => {
    await open(page, width);
    await expect(tabs(page)).toBeVisible();
    const still = await edges(page);
    const same = async (when: string) => {
      expect(await edges(page), when).toEqual(still);
      await tabsAreWhole(page);
      expect(await sideways(page), when).toBeLessThanOrEqual(0);
    };
    await openCell(page, 'Detail, MC1');
    await same('a text cell open');
    await page.keyboard.type('abc');
    await same('typing in it');
    await leaveCell(page, { keep: true });
    await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();
    await expect(button(page, 'Undo')).toBeEnabled();
    await same('the cell left, with something to undo');
    await openCell(page, 'Main instrument, MC1');
    await same('another column open');
    await leaveCell(page);
    await button(page, 'Undo').click();
    await expect(button(page, 'Redo')).toBeEnabled();
    await same('something to redo');
    await openCell(page, 'Detail, All-In Huddle');
    await same('a cell open with something to redo');
  });
}

for (const width of [1440, 1200, 820, 390]) {
  test(`${width}: every format tool can be reached and pressed, and the cell stays open`, async ({ page }) => {
    await open(page, width);
    await openCell(page, 'Detail, MC1');
    await page.keyboard.type('abc');
    await page.keyboard.press('ControlOrMeta+a');
    for (const name of ['Bold', 'Align right']) {
      await button(page, name).click();
      await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
      await expect(field(page, 'Detail, MC1')).toHaveAttribute('contenteditable', 'true');
    }
    for (const name of ['Align right', 'Clear formatting', 'Attach link']) {
      await button(page, name).scrollIntoViewIfNeeded();
      // The middle of the button is the button: nothing lies over it.
      expect(
        await button(page, name).evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        }),
        name,
      ).toBe(true);
    }
    await button(page, 'Attach link').click();
    await expect(button(page, 'Attach link')).toHaveAttribute('aria-pressed', 'true');
  });
}

for (const width of [1440, 820, 390]) {
  test(`${width}: the bar's order on screen is the order of the Tab key`, async ({ page }) => {
    await open(page, width);
    await openCell(page, 'Detail, MC1');
    await page.keyboard.type('abc');
    const names = await bar(page).evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>('button, a')]
        .filter((item) => item.getBoundingClientRect().width > 0)
        .map((item) => ({ name: item.getAttribute('aria-label') ?? item.textContent ?? '', left: item.getBoundingClientRect().left })),
    );
    expect(names.map((item) => item.left)).toEqual(names.map((item) => item.left).sort((a, b) => a - b));
    const order = names.map((item) => item.name.replace(/, unsaved changes$/, ''));
    expect(order.slice(0, 6)).toEqual(
      width === 390 ? ['9AM', '11AM', '4PM', 'Undo', 'Bold', 'Italic'] : ['Undo', 'Redo', '9AM', '11AM', '4PM', 'Bold'],
    );
  });
}

test('a service alone on its day keeps one box of tools', async ({ page }) => {
  await open(page, 1440, '/dev/v3/S670-alone?view=bulk');
  await openCell(page, 'Detail, MC1');
  await expect(tabs(page)).toHaveCount(0);
  await expect(bar(page).locator('.v3-wsbar-tools')).toHaveCount(1);
  await expect(bar(page).locator('.v3-wsbar-tools').getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(bar(page).locator('.v3-wsbar-tools').getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
});
