/**
 * Issue 542: where the browser refuses storage, an offline draft is only in the page. The bar says so instead of
 * "kept on this device", the browser asks before leaving, and one Save follows once the connection is back.
 */
import { expect, pause, rock, table, tableBar, test, typeMinutes, versions, view } from './screens';

test('storage refused: offline the bar asks to keep the page open, and one Save follows once back', async ({ page, context, screens }) => {
  // As a browser that gives the page no storage: no database opens.
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('refused', 'SecurityError');
    };
  });
  const services = await screens.open('/services');
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  await context.setOffline(true);
  await typeMinutes(page, 'Welcome', '7');

  const save = tableBar(page).getByRole('button', { name: 'Save', exact: true });
  await expect(tableBar(page).getByRole('status')).toHaveText('1 change · offline, keep this page open');
  await expect(save).toBeDisabled();
  const asks = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(asks, 'closing the tab asks first').toBe(true);
  // A phone draws the words too: a narrow bar hides the second half of its other states.
  await page.setViewportSize({ width: 360, height: 780 });
  const words = await tableBar(page).locator('.v3-dbar-rest').boundingBox();
  expect(words!.width, 'the words are drawn').toBeGreaterThan(100);
  await page.setViewportSize({ width: 1280, height: 800 });

  await context.setOffline(false);
  await save.click();
  await expect(tableBar(page).getByRole('status')).toHaveText('Saved');
  await pause(page);
  expect(screens.saves(), screens.sent().join('\n')).toBe(1);
  expect(versions).toHaveLength(1);
  expect(rock.value(services.here * 100 + 1, 'DURATION')).toBe('7');
});
