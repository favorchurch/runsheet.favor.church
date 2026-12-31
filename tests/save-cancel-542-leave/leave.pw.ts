import { expect, test, type Page } from 'playwright/test';

/** Issue 542, D5: every way out asks while there are unsaved changes. Over /dev/v3/S542-leave. */

const HERE = '/dev/v3/S542-leave';
const OTHER = '/dev/v3/S542-leave-other';
const PHONE = { width: 390, height: 780 };
const DESKTOP = { width: 1280, height: 800 };
const TYPED = 'Welcome and prayer';

const path = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const title = (page: Page) => page.getByLabel('Title');
const question = (page: Page) => page.getByRole('dialog', { name: 'Save changes?' });
const answer = (page: Page, name: 'Keep editing' | 'Discard' | 'Save') => question(page).getByRole('button', { name }).click();
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const done = (page: Page) => page.evaluate(() => window.sessionStorage.getItem('s542-leave-log'));
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
/** The entry on screen, as the guard numbers them. */
const entry = (page: Page) => page.evaluate(() => (window.history.state as { __v3Step?: number } | null)?.__v3Step);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

let errors: string[] = [];
let writes: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  writes = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (request.method() !== 'GET') writes.push(request.method() + ' ' + request.url());
  });
  // The shell's links lead to the app's own pages, which need a signed-in person: a stand-in is enough.
  await page.context().route(/\/(roster|services|api\/auth\/logout)(\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Arrived</h1>' }),
  );
});

test.afterEach(() => {
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});

/** Arrives at the editing page from the other one, as a person does, so there is a page to go Back to. */
async function arrive(page: Page, size = DESKTOP) {
  await page.setViewportSize(size);
  await page.goto(OTHER);
  await page.getByRole('link', { name: 'To the editing page' }).click();
  await expect(title(page)).toHaveValue('Welcome');
}

async function type(page: Page) {
  await title(page).fill(TYPED);
  await expect(page.getByText('Not saved yet.')).toBeVisible();
}

/** The address, the draft and the history are as they were. */
async function untouched(page: Page, length: number) {
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => path(page)).toBe(HERE);
  await expect(title(page)).toHaveValue(TYPED);
  expect(await historyLength(page)).toBe(length);
  expect(await done(page)).toBeNull();
}

async function arrivedAtOther(page: Page) {
  await expect(heading(page, 'Other page')).toBeVisible();
  expect(path(page)).toBe(OTHER);
}

test('header Back asks, and Discard goes back a page', async ({ page }) => {
  await arrive(page);
  await type(page);
  const length = await historyLength(page);
  const back = page.getByRole('link', { name: 'Back to Services' });
  await back.click();
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep editing');
  await untouched(page, length);
  await back.click();
  await answer(page, 'Discard');
  await arrivedAtOther(page);
  expect(await done(page)).toBe('discard');
  // It went back a step: no copy of the page was pushed on top.
  expect(await historyLength(page)).toBe(length);
});

test('browser Back asks, three times over, and leaves everything where it was', async ({ page }) => {
  await arrive(page, PHONE);
  await type(page);
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => scrollY(page)).toBe(500);
  const length = await historyLength(page);
  const here = await entry(page);
  // The guard undoes the step after the question shows: the next Back waits for that.
  const undone = () => expect.poll(() => entry(page)).toBe(here);

  await page.goBack();
  await expect(question(page)).toBeVisible();
  await undone();
  // Back with the question open answers Keep editing, and the next one asks again.
  await page.goBack();
  await expect(question(page)).toHaveCount(0);
  await undone();
  await page.goBack();
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep editing');
  await untouched(page, length);
  await expect.poll(() => scrollY(page)).toBe(500);

  await page.goBack();
  await answer(page, 'Discard');
  await arrivedAtOther(page);
  expect(await done(page)).toBe('discard');
});

test('browser Forward asks, and Save waits for the save before going there', async ({ page }) => {
  await arrive(page);
  await page.getByRole('link', { name: 'Other page' }).click();
  await arrivedAtOther(page);
  await page.goBack();
  await expect(title(page)).toHaveValue('Welcome');
  await type(page);
  const length = await historyLength(page);

  await page.goForward();
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep editing');
  await untouched(page, length);

  await page.goForward();
  await answer(page, 'Save');
  await expect(question(page).getByRole('button', { name: 'Saving' })).toBeVisible();
  expect(path(page)).toBe(HERE);
  await arrivedAtOther(page);
  expect(await done(page)).toBe('save');
});

test('a save that fails stays on the page with the draft', async ({ page }) => {
  await arrive(page);
  await type(page);
  await page.getByLabel('Saving fails').check();
  const length = await historyLength(page);
  await page.getByRole('link', { name: 'Other page' }).click();
  await answer(page, 'Save');
  await expect.poll(() => done(page)).toBe('save');
  await expect(question(page)).toHaveCount(0);
  expect(path(page)).toBe(HERE);
  await expect(title(page)).toHaveValue(TYPED);
  expect(await historyLength(page)).toBe(length);
});

for (const [where, size, bar] of [
  ['the phone bar', PHONE, '.v3-tabbar'],
  ['the side rail', DESKTOP, '.v3-rail'],
] as const) {
  test(`a nav link on ${where} asks, and Discard goes to it`, async ({ page }) => {
    await arrive(page, size);
    await type(page);
    const length = await historyLength(page);
    const link = page.locator(bar).getByRole('link', { name: 'Roster' });
    await link.click();
    await expect(question(page)).toBeVisible();
    await answer(page, 'Keep editing');
    await untouched(page, length);
    await link.click();
    await answer(page, 'Discard');
    await expect.poll(() => path(page)).toBe('/roster');
    expect(await done(page)).toBe('discard');
  });
}

test('a link opened by keyboard asks', async ({ page }) => {
  await arrive(page);
  await type(page);
  const length = await historyLength(page);
  await page.getByRole('link', { name: 'Other page' }).press('Enter');
  await expect(question(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await untouched(page, length);
  await page.getByRole('link', { name: 'Other page' }).press('Enter');
  await answer(page, 'Discard');
  await arrivedAtOther(page);
});

test('navigation from code asks', async ({ page }) => {
  await arrive(page);
  await type(page);
  const length = await historyLength(page);
  await page.getByRole('button', { name: 'Go from code' }).click();
  await expect(question(page)).toBeVisible();
  await answer(page, 'Keep editing');
  await untouched(page, length);
  await page.getByRole('button', { name: 'Go from code' }).click();
  await answer(page, 'Discard');
  await arrivedAtOther(page);
});

test('a change of view asks before the address says ?view=', async ({ page }) => {
  await arrive(page);
  await type(page);
  const length = await historyLength(page);
  await page.getByRole('button', { name: 'Table' }).click();
  await expect(question(page)).toBeVisible();
  await expect(page.getByTestId('view')).toHaveText('View: timeline');
  await answer(page, 'Keep editing');
  await untouched(page, length);
  await page.getByRole('button', { name: 'Table' }).click();
  await answer(page, 'Discard');
  await expect(page.getByTestId('view')).toHaveText('View: bulk');
  await expect.poll(() => path(page)).toBe(HERE + '?view=bulk');
});

test('sign out asks, and Discard drops the draft before leaving', async ({ page }) => {
  await arrive(page);
  await type(page);
  await page.locator('.v3-rail').getByRole('button', { name: 'Account: Mara Santos' }).click();
  const signOut = page.getByRole('link', { name: 'Sign out' });
  await signOut.click();
  // The question lies over the Account sheet, so its buttons can be pressed.
  await answer(page, 'Keep editing');
  await expect(question(page)).toHaveCount(0);
  expect(path(page)).toBe(HERE);
  await expect(title(page)).toHaveValue(TYPED);
  await signOut.click();
  // No browser warning follows the answer: an unanswered one would keep the page here.
  await answer(page, 'Discard');
  await expect(heading(page, 'Arrived')).toBeVisible();
  expect(path(page)).toBe('/api/auth/logout');
  expect(await done(page)).toBe('discard');
});

test('Ctrl, Cmd and middle click open a new tab without asking', async ({ page, browserName }) => {
  await arrive(page);
  await type(page);
  const link = page.locator('.v3-rail').getByRole('link', { name: 'Roster' });
  const newTab = async (options: Parameters<typeof link.click>[0]) => {
    const opened = page.context().waitForEvent('page');
    await link.click(options);
    await (await opened).close();
    await expect(question(page)).toHaveCount(0);
    expect(path(page)).toBe(HERE);
    await expect(title(page)).toHaveValue(TYPED);
  };
  await newTab({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  if (browserName !== 'webkit') {
    await newTab({ button: 'middle' });
    return;
  }
  // Playwright's WebKit follows a middle click in the same tab, with or without a guard: it is only not asked about.
  await link.click({ button: 'middle' });
  await expect(heading(page, 'Arrived')).toBeVisible();
  expect(await done(page)).toBeNull();
});

test('Back closes an open sheet or cell first', async ({ page }) => {
  await arrive(page);
  await type(page);
  for (const [open, shown] of [
    ['Open a sheet', page.getByRole('dialog', { name: 'A sheet' })],
    ['Open a cell', page.getByText('The cell is open.')],
  ] as const) {
    await page.getByRole('button', { name: open }).click();
    await expect(shown).toBeVisible();
    await page.goBack();
    await expect(shown).toHaveCount(0);
    await expect(question(page)).toHaveCount(0);
    expect(path(page)).toBe(HERE);
  }
  await page.goBack();
  await expect(question(page)).toBeVisible();
});

test('closing the tab shows the browser warning only while there are unsaved changes', async ({ page }) => {
  await arrive(page);
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await warns()).toBe(false);
  await type(page);
  expect(await warns()).toBe(true);
  const warning = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const dialog = await warning;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
});

test('with nothing unsaved every way out just goes', async ({ page }) => {
  await arrive(page);
  const length = await historyLength(page);
  await page.goBack();
  await arrivedAtOther(page);
  await page.goForward();
  await expect(title(page)).toHaveValue('Welcome');
  await page.getByRole('button', { name: 'Go from code' }).click();
  await arrivedAtOther(page);
  expect(await historyLength(page)).toBe(length + 1);
});
