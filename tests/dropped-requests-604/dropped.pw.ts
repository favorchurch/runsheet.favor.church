/**
 * Issue 604. The page asks the server for others' changes every few seconds. Next sends such requests one after
 * another, and one made while the page changes was dropped when another was running: patches/next@15.5.14.patch.
 * Each test holds the page's own request, so that it is running for sure.
 */
import type { Page, Route } from 'playwright/test';
import { expect, pause, rock, table, tableBar, test, typeMinutes, versions, view } from '../save-cancel-542/screens';

/** Holds the next server action, or the next page load, until it is let go. Everything else passes. */
async function holder(page: Page) {
  const wanted = { action: false, load: false };
  const held: { action?: Route; load?: Route } = {};
  await page.route('**/*', async (route) => {
    const request = route.request();
    const headers = request.headers();
    const kind = request.method() === 'POST' && headers['next-action'] ? 'action' : request.method() === 'GET' && headers.rsc && !headers['next-router-prefetch'] ? 'load' : null;
    if (kind && wanted[kind]) {
      wanted[kind] = false;
      held[kind] = route;
      return;
    }
    await route.fallback();
  });
  return {
    next: (kind: 'action' | 'load') => {
      wanted[kind] = true;
    },
    running: (kind: 'action' | 'load') => expect.poll(() => Boolean(held[kind]), { timeout: 30_000 }).toBe(true),
    letGo: async (kind: 'action' | 'load') => {
      await held[kind]!.fallback();
    },
  };
}

for (const entry of ['Copy rows from another service', 'Copy rows to another service']) {
  test(`${entry}: the services are listed when it opens during a request`, async ({ page, screens }) => {
    const hold = await holder(page);
    await screens.open('/services');
    await expect(page.getByRole('navigation', { name: 'Services of this day' })).toBeVisible();
    hold.next('action');
    await hold.running('action');

    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: entry }).click();
    const sheet = page.getByRole('dialog', { name: entry });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/11:00\s?PM|11\s?PM/).first()).toBeVisible();
    await expect(sheet.getByText('Loading services')).toHaveCount(0);
    await hold.letGo('action');
  });
}

/**
 * Two ways to have something to save after the link was pressed. Undo touches no history entry, so the page change goes
 * on and Save waits behind it: without the patch it was dropped. A cell takes a history entry as it opens and gives it
 * back as it closes, which ends the page change: the person stays, and Save is sent at once.
 */
const CHANGES = [
  { name: 'Undo', change: (page: Page) => page.getByRole('group', { name: 'Table tools' }).getByRole('button', { name: 'Undo', exact: true }).click(), stored: '5', leaves: true },
  { name: 'a typed value', change: (page: Page) => typeMinutes(page, 'Welcome', '9'), stored: '9', leaves: false },
];

for (const { name, change, stored, leaves } of CHANGES) {
  test(`Save after ${name}, pressed while another page loads, is sent once`, async ({ page, screens }) => {
    const hold = await holder(page);
    const services = await screens.open('/services');
    const welcome = services.here * 100 + 1;
    const save = () => tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();
    await view(page, 'Table').click();
    await expect(table(page)).toBeVisible();
    // A first Save, so that the code a Save needs is loaded and there is something to undo.
    await typeMinutes(page, 'Welcome', '7');
    await save();
    await expect(tableBar(page).getByRole('status')).toHaveText(/^Saved/);
    expect(screens.saves()).toBe(1);

    hold.next('action');
    await hold.running('action');
    hold.next('load');
    await page.locator('.v3-rail').getByRole('link', { name: 'Services' }).click();
    await hold.running('load');
    await change(page);
    await save();
    await pause(page);
    await hold.letGo('load');

    await expect.poll(() => versions.length).toBe(2);
    expect(rock.value(welcome, 'DURATION')).toBe(stored);
    await hold.letGo('action');
    // Never a second time, also not once the held request is answered.
    await pause(page);
    expect(screens.saves()).toBe(2);
    expect(versions).toHaveLength(2);
    expect(new URL(page.url()).pathname).toBe(leaves ? '/services' : `/services/${services.here}`);
  });
}
