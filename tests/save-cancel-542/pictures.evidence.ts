/**
 * Issue 542: each built scene beside its stamped picture, one sheet per scene and width, and the looks the design
 * did not picture. The captures are taken as the stamped ones were: a touch screen under 900, a phone under 600.
 */
import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type Page } from 'playwright/test';
import { REVIEW_SCENES, REVIEW_SIZES } from './review-scenes';
import { HEIGHTS, SCENES, openFixture, openScene, settled, sideways } from './scenes';

const OUT = path.resolve(__dirname, '../../docs/v3/542-save-cancel-build');
const STAMPED = process.env.STAMPED;

test.skip(({ browserName }) => browserName !== 'chromium', 'The stamped pictures are Chromium.');

async function sheet(browser: Browser, width: keyof typeof HEIGHTS, stamped: Buffer, built: Buffer, file: string) {
  // A plain desktop page: the capture's phone settings would lay the two pictures out on a 980px page.
  const page = await browser.newPage({ viewport: { width: width * 2 + 16, height: HEIGHTS[width] + 28 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
  const figure = (data: Buffer, label: string) =>
    `<figure style="margin:0"><figcaption style="font:700 14px/28px sans-serif;height:28px;padding:0 4px;background:#fff">${label}</figcaption><img width="${width}" src="data:image/png;base64,${data.toString('base64')}"></figure>`;
  await page.setContent(`<body style="margin:0;display:flex;gap:16px;align-items:flex-start;background:#888">${figure(stamped, 'Stamped')}${figure(built, 'Built')}</body>`);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

const atWidth = (width: keyof typeof HEIGHTS) => ({
  viewport: { width, height: HEIGHTS[width] },
  hasTouch: width < 900,
  isMobile: width < 600,
});

for (const width of [390, 820, 1440] as const) {
  test.describe(`at ${width}`, () => {
    test.use(atWidth(width));
    for (const scene of Object.keys(SCENES)) {
      test(`${scene} beside the stamped picture`, async ({ page, browser }) => {
        test.skip(!STAMPED, 'Set STAMPED to the folder of the stamped pictures.');
        const stamped = fs.readFileSync(path.join(STAMPED!, `${scene}-${width}.png`));
        await openScene(page, scene);
        fs.mkdirSync(OUT, { recursive: true });
        await sheet(browser, width, stamped, await page.screenshot(), path.join(OUT, `${scene}-${width}.png`));
      });
    }
  });
}

/** A picture of a look the design did not picture, after checking that the page still fits. */
async function extra(page: Page, width: number, name: string) {
  await settled(page);
  expect(await sideways(page)).toBeLessThanOrEqual(width);
  fs.mkdirSync(path.join(OUT, 'extras'), { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'extras', `${name}-${width}.png`) });
}

const keep = (page: Page, key: string, value: string) =>
  page.addInitScript(([k, v]) => window.localStorage.setItem(k, v), [key, value] as [string, string]);

/** A trackpad pinch reaches the table as Ctrl+wheel, one event moving it by e to the 0.25 at most. */
const pinchTo = (page: Page, target: number) =>
  page.locator('.v3-bk-grid').evaluate((table: HTMLElement, to) => {
    const scale = () => Number(table.style.zoom || 1);
    const box = table.closest('.v3-bk-wrap')!.getBoundingClientRect();
    const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    for (let i = 0; i < 20; i++) {
      const deltaY = Math.max(-25, Math.min(25, -100 * Math.log(to / scale())));
      if (Math.abs(deltaY) < 0.01) break;
      table.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY, ctrlKey: true, bubbles: true, cancelable: true }));
    }
    return scale();
  }, target);

for (const [width, height] of REVIEW_SIZES) {
  test.describe(`for the review at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 900, isMobile: width < 600 });
    for (const [name, fixture, shown] of REVIEW_SCENES) {
      test(`review ${name}`, async ({ page }) => {
        await openFixture(page, `S542-${fixture}`, (it) => it.locator(shown).first().waitFor({ state: 'attached' }));
        // What the fixture scrolls into place a moment after it is there.
        await page.waitForTimeout(400);
        fs.mkdirSync(path.join(OUT, 'extras'), { recursive: true });
        await page.screenshot({ path: path.join(OUT, 'extras', `review-${name}-${width}.png`) });
      });
    }
  });
}

for (const width of [390, 1440] as const) {
  test.describe(`other looks at ${width}`, () => {
    test.use(atWidth(width));

    test('the Table at 200% and at 50%', async ({ page }) => {
      await openScene(page, 't-changed');
      expect(await pinchTo(page, 2)).toBeCloseTo(2, 2);
      await extra(page, width, 'zoom-200');
      // A table never goes smaller than the whole of it on the screen: on a wide one that may be above 50%.
      const small = await pinchTo(page, 0.5);
      expect(small).toBeLessThan(1.001);
      if (width === 390) expect(small).toBeCloseTo(0.5, 2);
      await extra(page, width, 'zoom-50');
    });

    for (const [name, size] of [['smallest-text', -3], ['largest-text', 3]] as const) {
      for (const scene of ['t-changed', 'c-changed', 'c-new']) {
        test(`${scene} with the ${name}`, async ({ page }) => {
          await keep(page, 'runsheet.typeControls.v1', JSON.stringify({ v: 2, size }));
          await openScene(page, scene);
          await extra(page, width, `${name}-${scene}`);
        });
      }
    }

    for (const scene of ['t-changed', 't-leaving', 'c-changed', 'c-new']) {
      test(`${scene} in the Classic look`, async ({ page }) => {
        await keep(page, 'runsheet.look.v1', 'classic');
        await openScene(page, scene);
        await expect(page.locator('html')).toHaveAttribute('data-look', 'classic');
        await extra(page, width, `classic-${scene}`);
      });
    }

    test('the update message where the draft is not on the device', async ({ page }) => {
      await openFixture(page, 'recovery-update-prompt-unkept', (shown) => expect(shown.getByText('Save your changes before you reload.')).toBeVisible());
      await extra(page, width, 'update-unkept');
    });

    test('a bad duration as the first refusal in the Table', async ({ page }) => {
      await openScene(page, 't-rest');
      const cell = page.locator('.v3-bk-grid [data-cell="1:1"]');
      await cell.dblclick();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('abc');
      await page.keyboard.press('Enter');
      await page.locator('.v3-dbar').getByRole('button', { name: 'Save', exact: true }).click();
      await expect(cell.getByRole('alert')).toBeVisible();
      // The table draws its pinned column again two frames later.
      await page.waitForTimeout(500);
      await extra(page, width, 'table-duration-invalid');
    });

    test('a section heading row changed in the draft', async ({ page }) => {
      await openFixture(page, 'S255-timeline', (shown) => expect(shown.getByRole('list', { name: 'Service flow' })).toBeVisible());
      await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Table', exact: true }).click();
      const table = page.getByRole('table', { name: 'Table grid' });
      const titles = await table.locator('[data-cell$=":0"] textarea').evaluateAll((all) => all.map((one) => (one as HTMLTextAreaElement).value));
      const cell = table.locator(`[data-cell="${titles.indexOf('Welcome')}:0"]`);
      await cell.click();
      await page.keyboard.press('F2');
      await cell.locator('textarea').fill('Welcome and prayer');
      await page.keyboard.press('Enter');
      await expect(page.locator('.v3-dbar-msg')).toContainText('1 change');
      await cell.scrollIntoViewIfNeeded();
      await extra(page, width, 'section-heading-draft');
    });
  });
}
