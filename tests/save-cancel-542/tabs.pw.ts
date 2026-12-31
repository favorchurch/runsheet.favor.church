/**
 * Issue 670 on the real routes: the services of a day are tabs. Unsaved work waits in its own service, a Save on its
 * way ends for the service it was made in, and coming back shows what is stored.
 */
import { expect, flow, rock, table, tableBar, test, typeMinutes, view, writes } from './screens';
import type { Page } from 'playwright/test';

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Services of this day' });
const tab = (page: Page, name: string) => tabs(page).getByRole('link', { name, exact: true });
const minutes = (page: Page, title: string) => table(page).getByRole('textbox', { name: `Duration, ${title}` });
const isOpen = (page: Page, name: string) => expect(tab(page, name)).toHaveAttribute('aria-current', 'page', { timeout: 60_000 });

for (const route of ['/services', '/runsheet'] as const) {
  test(`${route}: switching keeps the view and what is not saved, asks nothing and sends nothing`, async ({ page, screens }) => {
    const services = await screens.open(route);
    await expect(page.getByRole('button', { name: /^Compare with / })).toHaveText('11PM');
    await expect(tabs(page)).toHaveCount(0);
    await view(page, 'Table').click();
    await expect(tabs(page).getByRole('link')).toHaveText(['9PM', '11PM']);
    await typeMinutes(page, 'Praise', '20');
    await tab(page, '11PM').click();
    await isOpen(page, '11PM');
    await expect(table(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${route === '/services' ? '/services/' : 'service='}${services.other}.*view=bulk`));
    await expect(minutes(page, 'Praise')).toHaveValue('15');
    await expect(tab(page, '9PM, unsaved changes')).toBeVisible();
    await typeMinutes(page, 'Message', '40');
    await page.goBack();
    await isOpen(page, '9PM, unsaved changes');
    await expect(minutes(page, 'Praise')).toHaveValue('20');
    await expect(minutes(page, 'Message')).toHaveValue('35');
    await expect(tab(page, '11PM, unsaved changes')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes(), screens.sent().join('\n')).toEqual([]);

    // Each Save is its own service's.
    await tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => rock.value(services.here * 100 + 2, 'DURATION')).toBe('20');
    expect(rock.value(services.other * 100 + 3, 'DURATION')).toBe('35');
    await expect(tab(page, '9PM')).toBeVisible();
    await tab(page, '11PM, unsaved changes').click();
    await isOpen(page, '11PM, unsaved changes');
    await expect(minutes(page, 'Message')).toHaveValue('40');
  });
}

test('a Save on its way when the person switches is stored, and shown on the way back', async ({ page, screens }) => {
  const services = await screens.open('/services');
  await view(page, 'Table').click();
  await typeMinutes(page, 'Praise', '20');
  await tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();
  await tab(page, '11PM').click();
  await isOpen(page, '11PM');
  await expect.poll(() => rock.value(services.here * 100 + 2, 'DURATION')).toBe('20');
  await expect(tab(page, '9PM')).toBeVisible();
  await tab(page, '9PM').click();
  await isOpen(page, '9PM');
  await expect(minutes(page, 'Praise')).toHaveValue('20');
  await expect(tableBar(page).getByRole('status')).toHaveText('');
  await view(page, 'Cards').click();
  await expect(flow(page)).toContainText('20 min');
  expect(screens.saves()).toBe(1);
});

test('an activity being edited in Cards is open again on the way back', async ({ page, screens }) => {
  // From Cards another service of the day is chosen on the Runsheet tab.
  await screens.open('/runsheet');
  await page.setViewportSize({ width: 1440, height: 900 });
  const pick = async (time: RegExp) => {
    await page.getByRole('button', { name: /Choose another service today$/ }).click();
    await page.getByRole('menuitemradio', { name: time }).click();
  };
  const own = (time: string) => expect(page.locator('.v3-wsbar-cmp .v3-cmp-quick-l b')).toHaveText(time, { timeout: 60_000 });
  await page.locator('.v3-ws-list > li.v3-ws-item').filter({ hasText: 'Praise' }).locator('.v3-act-h').click();
  await page.locator('.v3-ws-list > li.v3-ws-item').filter({ hasText: 'Praise' }).getByRole('button', { name: 'Edit', exact: true }).click();
  const title = page.locator('.v3-ed').getByRole('textbox', { name: 'Title' });
  await title.fill('Praise and prayer');
  await pick(/11:00 PM|11PM/);
  await own('11PM');
  await pick(/9:00 PM|9PM/);
  await own('9PM');
  await expect(title).toHaveValue('Praise and prayer');
});
