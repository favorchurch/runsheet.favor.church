import fs from 'fs';
import path from 'path';
import { expect, test } from 'playwright/test';

/**
 * Issue 766: the navigation with and without the Runsheet tab, the Account window with and without Connect AI, and the
 * Songs page, at a phone and a desktop width. Made-up data only (the fixtures). Pictures go to SONGS_MENU_OUT.
 */
const OUT = process.env.SONGS_MENU_OUT ?? path.resolve(__dirname, '../..', '.scratch', '376d986d', 'after');
const SIZES = [
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
];
const SCENES = [
  { name: 'nav-without-runsheet', route: '/dev/v3/N267-services', wait: '.v3-tabbar, .v3-rail' },
  { name: 'nav-with-runsheet', route: '/dev/v3/N267-upcoming', wait: '.v3-tabbar, .v3-rail' },
  { name: 'account-without-connect-ai', route: '/dev/v3/SM766-account', wait: '[role="dialog"]' },
  { name: 'account-with-earlier-connect-ai', route: '/dev/v3/SM766-account-legacy', wait: '[role="dialog"]' },
  { name: 'account-with-connect-ai', route: '/dev/v3/SM766-account-own', wait: '[role="dialog"]' },
  { name: 'songs-page', route: '/dev/v3/S669-library-reader', wait: '.v3-tabbar, .v3-rail' },
];

for (const size of SIZES) {
  for (const scene of SCENES) {
    test(`${scene.name} at ${size.name}`, async ({ page }) => {
      fs.mkdirSync(OUT, { recursive: true });
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(scene.route);
      // Next's dev badge sits over the Home tab in a dev capture.
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      // The phone bar and the rail are both in the page; only one of them is shown at this width.
      await expect(page.locator(scene.wait).filter({ visible: true }).first()).toBeVisible();
      // Let the sheet or the rail finish moving before the picture.
      await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
      await page.screenshot({ path: path.join(OUT, `${scene.name}-${size.name}.png`) });
    });
  }
}
