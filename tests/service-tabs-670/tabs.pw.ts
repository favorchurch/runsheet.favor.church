import { expect, test, type Page } from 'playwright/test';

/** Issue 670: the services of a day are tabs in the Table. Cards has the compare toggles there. Over /dev/v3/S670-tabs. */

const HERE = '/dev/v3/S670-tabs';
const SIZES = [
  { width: 390, height: 780 },
  { width: 820, height: 1100 },
  { width: 1440, height: 900 },
];
const DESKTOP = SIZES[2];

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Services of this day' });
const tab = (page: Page, name: RegExp) => tabs(page).getByRole('link', { name });
const toggles = (page: Page) => page.getByRole('group', { name: 'Services on the same day' });
const toCards = (page: Page) => page.getByRole('button', { name: 'Cards', exact: true }).click();
const toTable = (page: Page) => page.getByRole('button', { name: 'Table', exact: true }).click();
const compared = (page: Page) => page.getByRole('region', { name: 'Compare' });
const address = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const duration = (page: Page, activity: string) => page.getByRole('textbox', { name: 'Duration, ' + activity });
const saveBar = (page: Page) => page.locator('.v3-dbar-msg');

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, search = '?view=bulk', size = DESKTOP) {
  await page.setViewportSize(size);
  await page.goto(HERE + search);
  await expect(tabs(page)).toBeVisible();
}

/** The time shown lies over its field, so a press goes to the cell. */
const cellOf = (page: Page, activity: string) => duration(page, activity).locator('xpath=ancestor::td[1]');

async function changeDuration(page: Page, activity: string, value: string) {
  await cellOf(page, activity).click();
  await page.keyboard.press('F2');
  await duration(page, activity).fill(value);
  await page.keyboard.press('Enter');
}

test('phone: unsaved work pushes no tab out of view', async ({ page }) => {
  await open(page, '?view=bulk', { width: 390, height: 780 });
  const others = page.getByRole('group', { name: 'Also on this service' });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(others).toBeVisible();
  await changeDuration(page, 'All-In Huddle', '22');
  await expect(undo).toBeVisible();
  await expect(redo).toBeHidden();
  await expect(others).toBeHidden();
  const strip = (await tabs(page).boundingBox())!;
  for (const name of [/^9AM/, /^11AM/, /^4PM/]) {
    const box = (await tab(page, name).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(strip.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(strip.x + strip.width + 1);
  }
  await undo.click();
  await expect(redo).toBeVisible();
  await expect(undo).toBeHidden();
});

for (const size of SIZES) {
  test(`${size.width}: every service in time order, the open one marked, and the page never scrolls sideways`, async ({ page }) => {
    await open(page, '?view=bulk', size);
    await expect(tabs(page).getByRole('link')).toHaveText(['9AM', '11AM', '4PM']);
    await expect(tab(page, /^9AM/)).toHaveAttribute('aria-current', 'page');
    await expect(tab(page, /^4PM/)).not.toHaveAttribute('aria-current');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const box = (await tab(page, /^9AM/).boundingBox())!;
    const strip = (await tabs(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(strip.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(strip.x + strip.width + 1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test(`${size.width}: Cards has "9AM with", which opens Compare, and the Table has the tabs, after every way there`, async ({ page }) => {
    const inCards = async () => {
      await expect(toggles(page)).toBeVisible();
      await expect(toggles(page)).toHaveText(/^9AM with\s*11AM\s*4PM$/);
      await expect(tabs(page)).toHaveCount(0);
    };
    const inTable = async () => {
      await expect(tabs(page)).toBeVisible();
      await expect(toggles(page)).toHaveCount(0);
    };
    await page.setViewportSize(size);
    await page.goto(HERE);
    await inCards();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Export PDF' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Compare' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const four = toggles(page).getByRole('button', { name: /4:00 PM/ });
    await four.click();
    await expect(compared(page)).toBeVisible();
    await expect(four).toHaveAttribute('aria-pressed', 'true');
    await inCards();
    await expect(page).toHaveURL(/view=compare&with=2293/);
    await page.reload();
    await expect(compared(page)).toBeVisible();
    await inCards();
    await page.goBack();
    await expect(compared(page)).toHaveCount(0);
    await inCards();
    // The router is still settling the step back: a view chosen in the same instant would lose its address.
    await page.waitForTimeout(500);

    await toTable(page);
    await inTable();
    await page.reload();
    await inTable();
    await page.goBack();
    await inCards();
    await page.waitForTimeout(500);
    await page.goForward();
    await inTable();
    await toCards(page);
    await inCards();

    // Compare, then the Table, then Back: Compare again, with the control it was opened from.
    await four.click();
    await expect(compared(page)).toBeVisible();
    await toTable(page);
    await inTable();
    await page.waitForTimeout(500);
    await page.goBack();
    await expect(compared(page)).toBeVisible();
    await inCards();
    await expect(four).toHaveAttribute('aria-pressed', 'true');
  });

  test(`${size.width}: a tab opens its service in the same view, and Back returns`, async ({ page }) => {
    await open(page, '?view=bulk', size);
    await expect(page.locator('.v3-bk-grid')).toBeVisible();
    await page.evaluate(() => ((window as unknown as { samePage: boolean }).samePage = true));
    await tab(page, /^4PM/).click();
    await expect(tab(page, /^4PM/)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.v3-bk-grid')).toBeVisible();
    expect(address(page)).toBe(HERE + '?service=2293&view=bulk');
    expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
    await page.goBack();
    await expect(tab(page, /^9AM/)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.v3-bk-grid')).toBeVisible();
    expect(address(page)).toBe(HERE + '?view=bulk');
  });
}

test('unsaved work waits in its own service, marked on its tab, with its own Undo', async ({ page }) => {
  await open(page, '?view=bulk');
  await changeDuration(page, 'All-In Huddle', '22');
  await expect(saveBar(page)).toHaveText(/1 change/);
  await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();

  await tab(page, /^4PM/).click();
  await expect(tab(page, /^4PM$/)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();
  await expect(duration(page, 'All-In Huddle')).not.toHaveValue('22');
  await expect(saveBar(page)).toHaveText('');
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();

  await tab(page, /^9AM/).click();
  await expect(duration(page, 'All-In Huddle')).toHaveValue('22');
  await expect(saveBar(page)).toHaveText(/1 change/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(duration(page, 'All-In Huddle')).not.toHaveValue('22');
  await expect(tab(page, /^9AM$/)).toBeVisible();
});

test('Back and Forward between services ask nothing and keep unsaved work', async ({ page }) => {
  // Each entry names its service, as on the real routes.
  await open(page, '?service=2291&view=bulk');
  await tab(page, /^4PM/).click();
  await expect(tab(page, /^4PM/)).toHaveAttribute('aria-current', 'page');
  await changeDuration(page, 'All-In Huddle', '23');
  await expect(saveBar(page)).toHaveText(/1 change/);
  await page.goBack();
  await expect(tab(page, /^9AM/)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tab(page, /^4PM, unsaved changes$/)).toBeVisible();
  await page.goForward();
  await expect(duration(page, 'All-In Huddle')).toHaveValue('23');
});

test('a Save on its way ends for its own service', async ({ page }) => {
  await open(page, '?view=bulk');
  await changeDuration(page, 'All-In Huddle', '22');
  await page.locator('.v3-dbar').getByRole('button', { name: 'Save' }).click();
  await tab(page, /^4PM/).click();
  await expect(tab(page, /^4PM/)).toHaveAttribute('aria-current', 'page');
  await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();
  await expect(tab(page, /^9AM$/)).toBeVisible();
  await expect(saveBar(page)).toHaveText('');
});

test('the same cell stays selected, and the table keeps its place', async ({ page }) => {
  await open(page, '?view=bulk', { width: 820, height: 700 });
  const row = page.locator('.v3-bk-grid tbody tr[data-row]').filter({ has: page.getByRole('textbox', { name: 'Duration, MC2' }) });
  await row.scrollIntoViewIfNeeded();
  await cellOf(page, 'MC2').click();
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => {
    const wrap = document.querySelector('.v3-bk-wrap')!;
    return { top: document.querySelector('[data-selected]')!.getBoundingClientRect().top, left: wrap.scrollLeft };
  });
  await tab(page, /^4PM/).evaluate((el: HTMLElement) => el.click());
  await expect(page).toHaveURL(/service=2293/);
  await expect(page.locator('[data-selected]')).toHaveCount(1);
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const wrap = document.querySelector('.v3-bk-wrap')!;
    const cell = document.querySelector('[data-selected]')!;
    return { top: cell.getBoundingClientRect().top, left: wrap.scrollLeft, minutes: cell.querySelector('input')?.getAttribute('aria-label') };
  });
  expect(after.minutes).toBe('Duration, MC2');
  expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(2);
  expect(after.left).toBe(before.left);
});

test('leaving the day asks about the service that is not on screen, by its name', async ({ page }) => {
  await open(page, '?view=bulk');
  await changeDuration(page, 'All-In Huddle', '22');
  await tab(page, /^4PM/).click();
  await expect(tab(page, /^4PM/)).toHaveAttribute('aria-current', 'page');
  // A change of view stays in the service: it asks nothing.
  await toCards(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Cards has no tab to mark: the question still names the service.
  await expect(tabs(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to Services' }).click();
  const question = page.getByRole('dialog', { name: /9AM/ });
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(question).toHaveCount(0);
  await expect(toggles(page)).toHaveText(/^4PM with/);
  await toTable(page);
  await expect(tab(page, /^9AM, unsaved changes$/)).toBeVisible();
  await tab(page, /^9AM/).click();
  await expect(duration(page, 'All-In Huddle')).toHaveValue('22');
});

test('in the Table Compare is in the More menu, with the services of the day to choose from', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Compare' }).click();
  const sheet = page.getByRole('dialog', { name: 'Compare with' });
  await expect(sheet.getByRole('checkbox')).toHaveCount(2);
  await sheet.getByRole('checkbox', { name: /^4PM/ }).check();
  await sheet.getByRole('button', { name: 'Compare' }).click();
  await expect(compared(page)).toBeVisible();
  await expect(page).toHaveURL(/view=compare&with=2293/);
  // The open service's own tab leaves it.
  await tab(page, /^9AM/).click();
  await expect(compared(page)).toHaveCount(0);
  await expect(page.locator('.v3-bk-grid')).toBeVisible();
});

test('by keyboard: a tab is reached, says where one is, and Enter opens it', async ({ page }) => {
  await open(page);
  await tab(page, /^9AM/).focus();
  await tab(page, /^11AM/).focus();
  await page.keyboard.press('Enter');
  await expect(tab(page, /^11AM/)).toHaveAttribute('aria-current', 'page');
});

test('a viewer has the same tabs, the compare toggles in Cards, and no editing', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/dev/v3/S670-viewer');
  await expect(tabs(page)).toHaveCount(0);
  await toggles(page).getByRole('button', { name: /4:00 PM/ }).click();
  await expect(compared(page)).toBeVisible();
  await page.goto('/dev/v3/S670-viewer?view=bulk');
  await expect(tabs(page).getByRole('link')).toHaveText(['9AM', '11AM', '4PM']);
  await tab(page, /^4PM/).click();
  await expect(tab(page, /^4PM/)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.v3-bk-grid')).toBeVisible();
  await expect(page.locator('.v3-dbar')).toHaveCount(0);
});

test('a service alone on its day has no tabs and no toggles', async ({ page }) => {
  await page.goto('/dev/v3/S670-alone');
  for (const view of ['Table', 'Cards']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.getByRole('button', { name: view, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(tabs(page)).toHaveCount(0);
    await expect(toggles(page)).toHaveCount(0);
  }
});
