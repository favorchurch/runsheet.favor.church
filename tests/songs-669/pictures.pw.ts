import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';

/**
 * Issue 669, part 1: every library scene, built beside stamped, into docs/v3/669-songs/part-1/.
 *
 *   SONGS_STAMPED=<checkout of design/669-song-manager>/gold-stamp/evidence \
 *     pnpm exec playwright test -c tests/songs-669/playwright.config.ts pictures --project chromium
 */
const STAMPED = process.env.SONGS_STAMPED;
const OUT = path.resolve(__dirname, '../../docs/v3/669-songs/part-1');

/** As gold-stamp/tools/shot.mjs takes them. */
const SIZES = [
  { name: 'phone', width: 390, height: 844, hasTouch: true, isMobile: true },
  { name: 'tablet', width: 820, height: 1180, hasTouch: true, isMobile: false },
  { name: 'desktop', width: 1440, height: 900, hasTouch: false, isMobile: false },
];

const SCENES: Array<[stamped: string, fixture: string, act?: (page: Page) => Promise<void>]> = [
  ['try-it--songs-as-an-admin', 'library'],
  ['try-it--as-an-editor', 'library-editor'],
  ['try-it--as-a-reader', 'library-reader'],
  ['the-library--missing-an-original-key', 'library-missing-key'],
  ['the-library--original-key-g-last-sung-first', 'library-key-g-last-sung'],
  ['the-library--archived', 'library-archived'],
  ['the-library--nothing-found', 'library-nothing-found'],
  ['the-library--loading', 'library-loading'],
  ['the-library--could-not-load', 'library-error'],
  ['the-library--no-songs-yet', 'library-empty'],
  ['the-library--offline', 'library-offline'],
  ['the-library--while-a-service-is-live', 'library-live'],
  ['step--key-menu', 'library', (page) => page.getByRole('button', { name: 'Key', exact: true }).click()],
  ['one-song--a-song', 'song'],
  ['one-song--as-an-editor', 'song-editor'],
  ['one-song--as-a-reader', 'song-reader'],
  ['one-song--archived-song', 'song-archived'],
  ['one-song--long-title-many-themes', 'song-long'],
  ['one-song--nothing-filled-in-not-sung', 'song-empty'],
  ['one-song--offline', 'song-offline'],
  ['one-song--sung-number-loading', 'song-count-loading'],
  ['one-song--history-open', 'song-history-open'],
  ['one-song--history-loading', 'song-history-loading'],
  ['one-song--history-did-not-load', 'song-history-error'],
  ['step--song-video', 'song', (page) => page.locator('button.sg-yt').scrollIntoViewIfNeeded()],
  ['in-a-service-existing-screens--song-sheet-with-the-way-into-songs', 'song-sheet'],
  ['in-a-service-existing-screens--song-sheet-of-an-archived-song', 'song-sheet-archived'],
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
        const readySelector = fixture.startsWith('song-sheet')
          ? '[role="dialog"]'
          : fixture.startsWith('song')
            ? '.sg-pane'
            : '.v3-top-sub';
        await expect(page.locator(readySelector).first()).toBeVisible();
        // The Next.js development badge is not part of the app.
        await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.waitForTimeout(800);
        await act?.(page);
        await page.waitForTimeout(400);
        const stampedPath = path.join(STAMPED!, `${name}-${stamped}.png`);
        if (!fs.existsSync(stampedPath)) test.skip(true, `No stamped image ${name}-${stamped}.png`);
        const built = (await page.screenshot()).toString('base64');
        const sheet = await context.newPage();
        const share = await beside(sheet, fs.readFileSync(stampedPath).toString('base64'), built, width, height);
        fs.mkdirSync(OUT, { recursive: true });
        await sheet.screenshot({ path: path.join(OUT, `${name}-${stamped}.jpg`), type: 'jpeg', quality: 80 });
        console.log(`DIFF ${name}-${stamped} ${(share * 100).toFixed(2)}%`);
      });
    }
  });
}
