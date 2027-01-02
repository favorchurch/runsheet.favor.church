/**
 * Issue 786: a Save the server stored, whose answer never reached the page. The words say it may have been saved, a
 * phone draws the whole sentence, and Try again ends in Saved with one version and nothing stored twice.
 */
import type { Page } from 'playwright/test';
import { editor, expect, openEditor, rock, table, tableBar, test, typeMinutes, versions, view } from './screens';

const WORDS = 'No answer, so it may have been saved';

/**
 * The first Save reaches the server, which answers, and the page is never given that answer. Every later
 * read waits for the returned call: the page would see that the change is stored, and take the words away by itself.
 */
async function loseFirstAnswer(page: Page): Promise<() => void> {
  let saves = 0;
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => ['localhost', '127.0.0.1'].includes(url.hostname),
    async (route) => {
      const request = route.request();
      const save = request.method() === 'POST' && request.postData()?.includes('"saveKey"');
      if (!save) {
        const read = request.method() === 'POST' || request.url().includes('_rsc=');
        if (read && saves > 0) await released;
        return route.fallback();
      }
      saves += 1;
      if (saves > 1) return route.fallback();
      await route.fetch();
      await route.abort('connectionreset');
    },
  );
  return release;
}

test('the Table bar: an answer that is lost, then Try again', async ({ page, screens }) => {
  const services = await screens.open('/services');
  const minutes = () => rock.value(services.here * 100 + 1, 'DURATION');
  await view(page, 'Table').click();
  await expect(table(page)).toBeVisible();
  const release = await loseFirstAnswer(page);
  await typeMinutes(page, 'Welcome', '7');
  await tableBar(page).getByRole('button', { name: 'Save', exact: true }).click();

  await expect(tableBar(page).getByRole('status')).toHaveText(WORDS);
  expect(minutes(), 'the server stored it').toBe('7');
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const shown = await tableBar(page).evaluate((bar) => {
      const message = bar.querySelector('.v3-dbar-msg')!;
      const rest = bar.querySelector('.v3-dbar-rest')!.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      return {
        drawn: rest.width > 50,
        cut: message.scrollWidth > message.clientWidth + 1 || message.scrollHeight > message.clientHeight + 1 || rest.bottom > box.bottom + 0.5,
        buttonsInside: Array.from(bar.querySelectorAll('button')).every((button) => {
          const b = button.getBoundingClientRect();
          return b.left >= 0 && b.top >= box.top - 0.5 && b.right <= document.documentElement.clientWidth + 0.5 && b.bottom <= box.bottom + 0.5;
        }),
      };
    });
    expect(shown, `at ${width}`).toEqual({ drawn: true, cut: false, buttonsInside: true });
    // The bar lifts the eye and text buttons by one fixed height: it must not grow over them.
    const bar = (await tableBar(page).boundingBox())!;
    for (const float of await page.locator('.v3-ws-fab, .tc-float').all()) {
      const box = await float.boundingBox();
      if (box && width < 900) expect(box.y + box.height, `a round button at ${width}`).toBeLessThanOrEqual(bar.y + 0.5);
    }
    await page.screenshot({ path: test.info().outputPath(`bar-${width}.png`) });
  }

  await tableBar(page).getByRole('button', { name: 'Try again', exact: true }).click();
  release();
  await expect(tableBar(page).getByRole('status')).toHaveText('Saved');
  expect(screens.saves(), screens.sent().join('\n')).toBe(2);
  expect(minutes()).toBe('7');
  expect(versions).toHaveLength(1);
});

test('the Cards editor: an answer that is lost, then Try again', async ({ page, screens }) => {
  await screens.open('/services');
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page, 'Welcome');
  const release = await loseFirstAnswer(page);
  await editor(page).getByRole('textbox', { name: 'Title' }).fill('Welcome all');
  await editor(page).getByRole('button', { name: 'Save', exact: true }).click();

  await expect(editor(page).getByRole('alert')).toHaveText(`${WORDS}. Press Try again to check.`);
  expect(versions, 'the server stored it').toHaveLength(1);
  await page.screenshot({ path: test.info().outputPath('editor-390.png') });
  await editor(page).getByRole('button', { name: 'Try again', exact: true }).click();
  release();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => versions.length).toBe(1);
  expect(screens.saves(), screens.sent().join('\n')).toBe(2);
});
