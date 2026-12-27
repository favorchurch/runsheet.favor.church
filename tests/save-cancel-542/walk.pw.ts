/**
 * Issue 542: each screen from its first edit to Save, on both real routes. Nothing is written before the press,
 * and one Save, giving one version, follows it.
 */
import type { Page } from 'playwright/test';
import {
  editor,
  expect,
  openEditor,
  pause,
  reorderBar,
  rock,
  rowMenu,
  table,
  tableBar,
  test,
  typeMinutes,
  versions,
  view,
  writes,
  type Route,
  type Screens,
  type Services,
} from './screens';

async function nothingLeft(page: Page, screens: Screens) {
  await pause(page);
  expect(writes(), screens.sent().join('\n')).toEqual([]);
  expect(screens.saves()).toBe(0);
}

async function oneSave(page: Page, screens: Screens) {
  await expect.poll(() => versions.length).toBe(1);
  await pause(page);
  expect(versions).toHaveLength(1);
  expect(screens.saves(), screens.sent().join('\n')).toBe(1);
}

const durations = (services: Services) => rock.rows(services.here).map((row) => rock.value(row.Id, 'DURATION'));

for (const route of ['/services', '/runsheet'] as const satisfies readonly Route[]) {
  test.describe(route, () => {
    test('Cards: an edit in the editor', async ({ page, screens }) => {
      const services = await screens.open(route);
      await openEditor(page, 'Welcome');
      await editor(page).getByRole('textbox', { name: 'Title' }).fill('Welcome and prayer');
      await nothingLeft(page, screens);

      await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
      await expect(editor(page)).toHaveCount(0);
      await oneSave(page, screens);
      expect(rock.value(services.here * 100 + 1, 'ACTIVITYTITLE')).toBe('Welcome and prayer');
    });

    test('the Table: two cells', async ({ page, screens }) => {
      const services = await screens.open(route);
      await view(page, 'Table').click();
      await expect(table(page)).toBeVisible();
      await typeMinutes(page, 'Welcome', '7');
      await typeMinutes(page, 'Closing', '4');
      await expect(tableBar(page).getByRole('status')).toHaveText('2 changes not saved');
      await nothingLeft(page, screens);

      await tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();
      await expect(tableBar(page).getByRole('status')).toHaveText('Saved');
      await oneSave(page, screens);
      expect(durations(services)).toEqual(['7', '15', '35', '5', '4']);
    });

    test('reordering: a row moved down', async ({ page, screens }) => {
      const services = await screens.open(route);
      await rowMenu(page, 'Praise', 'Move down');
      await expect(reorderBar(page)).toBeVisible();
      await nothingLeft(page, screens);

      await reorderBar(page).getByRole('button', { name: 'Save', exact: true }).click();
      await expect(reorderBar(page)).toHaveCount(0);
      await oneSave(page, screens);
      expect(rock.rows(services.here).map((row) => row.Title)).toEqual(['Welcome', 'Message', 'Praise', 'Offering', 'Closing']);
    });

    test('the editor over Compare', async ({ page, screens }) => {
      const services = await screens.open(route);
      await page.getByRole('button', { name: /^Compare with / }).first().click();
      await page.getByRole('link', { name: /, open Welcome in 9\s?PM$/ }).first().click();
      await expect(editor(page).locator('.v3-ed-b:not([inert])')).toBeVisible();
      await editor(page).getByRole('textbox', { name: 'Title' }).fill('Welcome and prayer');
      await nothingLeft(page, screens);

      await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
      await expect(editor(page)).toHaveCount(0);
      await oneSave(page, screens);
      expect(rock.value(services.here * 100 + 1, 'ACTIVITYTITLE')).toBe('Welcome and prayer');
    });
  });
}
