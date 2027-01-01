import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 669, part 2: every scene of the edit form, built beside stamped, into docs/v3/669-songs/part-2/. The
 * pictures of part 1 stay as they were approved: nothing here writes them.
 *
 *   SONGS_STAMPED=<checkout of design/669-song-manager>/gold-stamp/evidence \
 *     pnpm exec playwright test -c tests/songs-669/playwright.config.ts pictures --project chromium
 */
const STAMPED = process.env.SONGS_STAMPED;
const OUT = path.resolve(__dirname, '../../docs/v3/669-songs/part-2');

/** As gold-stamp/tools/shot.mjs takes them. */
const SIZES = [
  { name: 'phone', width: 390, height: 844, hasTouch: true, isMobile: true },
  { name: 'tablet', width: 820, height: 1180, hasTouch: true, isMobile: false },
  { name: 'desktop', width: 1440, height: 900, hasTouch: false, isMobile: false },
];

const save = (page: Page) => page.locator('.sg-save').getByRole('button', { name: 'Save' }).click();

/** A scene with no stamped picture is taken alone. */
const SCENES: Array<[name: string, fixture: string, act?: (page: Page) => Promise<void>]> = [
  ['edit-and-add--edit-a-song', 'edit'],
  ['edit-and-add--new-song', 'new'],
  ['edit-and-add--check-before-saving', 'edit-check'],
  ['edit-and-add--not-saved-press-save', 'edit-not-saved'],
  ['edit-and-add--someone-else-changed-it-press-save', 'edit-conflict'],
  [
    'step--leave-with-changes',
    'edit',
    async (page) => {
      await page.getByLabel('Title', { exact: true }).fill('Anchor Deep x');
      await page.locator('.sg-save').getByRole('button', { name: 'Cancel' }).click();
    },
  ],
  [
    'pressed--not-saved',
    'edit-not-saved',
    async (page) => {
      await page.getByLabel('BPM', { exact: true }).fill('90');
      await save(page);
      await expect(page.locator('.v3-note-bad')).toBeVisible();
    },
  ],
  [
    'pressed--someone-else-changed-it',
    'edit-conflict',
    async (page) => {
      await page.getByLabel('Original key', { exact: true }).selectOption('E');
      await page.getByLabel('BPM', { exact: true }).fill('90');
      await save(page);
      await expect(page.locator('.sg-conf-o')).toHaveCount(2);
    },
  ],
  ['edit-offline', 'edit-offline'],
];

/** Both pictures side by side, and the share of pixels that differ. */
async function beside(page: Page, stamped: string, built: string, width: number, height: number) {
  await page.setViewportSize({ width: width * 2 + 24, height: height + 32 });
  await page.setContent(
    `<body style="margin:0;background:#fff;font:700 14px/32px system-ui;display:grid;grid-template-columns:${width}px ${width}px;column-gap:24px">
      <div>Stamped</div><div>Built</div>
      <img id="a" src="data:image/png;base64,${stamped}" width="${width}" height="${height}">
      <img id="b" src="data:image/png;base64,${built}" width="${width}" height="${height}">
    </body>`,
  );
  return page.evaluate(
    async ([w, h]) => {
      const pixels = async (id: string) => {
        const img = document.getElementById(id) as HTMLImageElement;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext('2d')!;
        context.drawImage(img, 0, 0, w, h);
        return context.getImageData(0, 0, w, h).data;
      };
      const [a, b] = [await pixels('a'), await pixels('b')];
      let different = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) > 24 || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24) different += 1;
      }
      return different / (w * h);
    },
    [width, height],
  );
}

for (const { name, width, height, hasTouch, isMobile } of SIZES) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch, isMobile });
    for (const [stamped, fixture, act] of SCENES) {
      test(stamped, async ({ page, context, browserName }) => {
        test.skip(!STAMPED, 'SONGS_STAMPED names no folder of stamped pictures');
        test.skip(browserName !== 'chromium', 'The stamped pictures were taken in Chromium');
        await page.goto(`/dev/v3/S669-${fixture}`);
        await expect(page.locator('.sg-save')).toBeVisible();
        // The Next.js development badge is not part of the app.
        await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.waitForTimeout(800);
        await act?.(page);
        await page.waitForTimeout(400);
        fs.mkdirSync(OUT, { recursive: true });
        const stampedPath = path.join(STAMPED!, `${name}-${stamped}.png`);
        const picture = path.join(OUT, `${name}-${stamped}.jpg`);
        if (!fs.existsSync(stampedPath)) {
          await page.screenshot({ path: picture, type: 'jpeg', quality: 80 });
          return;
        }
        const built = (await page.screenshot()).toString('base64');
        const sheet = await context.newPage();
        const share = await beside(sheet, fs.readFileSync(stampedPath).toString('base64'), built, width, height);
        await sheet.screenshot({ path: picture, type: 'jpeg', quality: 80 });
        console.log(`DIFF ${name}-${stamped} ${(share * 100).toFixed(2)}%`);
      });
    }
  });
}
