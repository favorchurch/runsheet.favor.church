import { expect, test, type Locator, type Page } from 'playwright/test';
import { LOOK_KEY, type Look } from '../../src/v3/type-controls/look';
import { sizeStep, TYPE_PREFS_KEY } from '../../src/v3/type-controls/prefs';
import { OVERLAY_KEY } from '../../src/v3/ui/overlayHistory';
import { WELCOME_KEY } from '../../src/v3/welcome/seen';

/** Issue 521 acceptance in the browser: sizes, the closes, blocked storage, the waits, focus, the tree and motion. */

const WIDTHS = [
  // width, height, the dialog's width and height there (HANDOFF.md, Exact sizes)
  [320, 700, 320, 477],
  [390, 844, 390, 459],
  [820, 1180, 512, 452],
  [1280, 900, 512, 452],
] as const;
/** Past the four seconds a decision may take. */
const SETTLED_MS = 4_500;

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Look and text size' });
const stored = (page: Page, key: string) => page.evaluate((name) => window.localStorage.getItem(name), key);

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // In Chromium a page.evaluate or locator call counts as a user gesture, which would set hasBeenActive with
  // nobody touching the page and keep the welcome shut: only a key or press the document really saw counts.
  await page.addInitScript(() => {
    let used = false;
    const seen = (event: Event) => {
      if (event.isTrusted) used = true;
    };
    window.addEventListener('keydown', seen, true);
    window.addEventListener('pointerdown', seen, true);
    Object.defineProperty(window.navigator, 'userActivation', {
      configurable: true,
      value: {
        get hasBeenActive() {
          return used;
        },
      },
    });
  });
});

/** The page is there. Attached, not visible: at 1280 the Home heading has no width. */
const heading = (page: Page) => page.locator('h1').first().waitFor({ state: 'attached', timeout: 10_000 });
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/**
 * Before a reload: everything the page asked for has arrived. `next dev` loads its hot-reload script late, and WebKit
 * reports a script cut off by a reload as a page error.
 */
const quiet = (page: Page) => page.waitForLoadState('networkidle', { timeout: 10_000 });

/** Wait until nothing is moving. */
const still = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

/**
 * The fixture as a first visit with this look and size saved. The route is loaded once first, so the
 * dev server's compile is not counted against the welcome's four seconds, then loaded again.
 */
async function visit(page: Page, id: string, saved: { look?: Look; size?: number } = {}) {
  // The first load of a route compiles it: the one wait allowed more than ten seconds.
  await page.goto(`/dev/v3/${id}`, { timeout: 30_000 });
  await heading(page);
  await page.evaluate(
    ([lookKey, prefsKey, look, size]) => {
      window.localStorage.clear();
      if (look) window.localStorage.setItem(lookKey!, look);
      if (size !== null) window.localStorage.setItem(prefsKey!, JSON.stringify({ v: 2, size: Number(size) }));
    },
    [LOOK_KEY, TYPE_PREFS_KEY, saved.look ?? null, saved.size === undefined ? null : String(saved.size)],
  );
  await quiet(page);
  await page.reload();
  await heading(page);
}

/** The welcome has mounted and had its chance to decide; then give it time past the four seconds. */
async function decided(page: Page) {
  await page.locator('html[data-welcome-ready]').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(SETTLED_MS);
}

async function open(page: Page, id = 'W521-home', saved: { look?: Look; size?: number } = {}) {
  await visit(page, id, saved);
  await expect(dialog(page)).toBeVisible();
  await still(page);
}

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (!found) throw new Error(`no box for ${target}`);
  return found;
}

/** Sideways overflow of the page and the dialog, and the dialog body's own scrolling. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const wide = (el: Element) => el.scrollWidth - el.clientWidth;
    const body = document.querySelector('.v3-sheet-b')!;
    return {
      page: wide(document.documentElement),
      sheet: Math.max(...[...document.querySelectorAll('.v3-sheet, .v3-sheet-b, .v3-sheet-f, .wl-look')].map(wide)),
      scroll: body.scrollHeight - body.clientHeight,
    };
  });

for (const [width, height, sheetWidth, sheetHeight] of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height } });
    for (const look of ['green', 'classic'] as const) {
      for (const size of [-3, 3]) {
        test(`${look} at size ${size}: the stamped size, targets and no sideways scroll`, async ({ page }) => {
          await open(page, 'W521-home', { look, size });
          const panel = await box(dialog(page));
          expect(Math.round(panel.width)).toBe(sheetWidth);
          expect(Math.abs(panel.height - sheetHeight)).toBeLessThanOrEqual(1);
          expect(await overflow(page)).toEqual({ page: 0, sheet: 0, scroll: 0 });
          for (const name of ['Smaller text', 'Larger text', 'Done', 'Close']) {
            const target = await box(dialog(page).getByRole('button', { name }));
            expect(Math.min(target.width, target.height), name).toBeGreaterThanOrEqual(44);
          }
          expect((await box(page.locator('.wl-nm').first())).height).toBeGreaterThanOrEqual(44);
          expect((await box(page.locator('.wl-pv').first())).height).toBe(84);
          expect((await box(page.locator('.wl-sample'))).height).toBe(56);
          // The box keeps its height; the line in it is the chosen size of the runsheet's own text.
          const [type, token] = await page.locator('.wl-sample').evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).getPropertyValue('--tc-b')]);
          expect(Math.abs(parseFloat(type) - parseFloat(token) * sizeStep(size).scale)).toBeLessThanOrEqual(0.1);
          // Each preview keeps its own look's colours, whichever look is on.
          const navs = await page.locator('.wl-pv-nav').evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
          expect(navs).toEqual(['rgb(24, 41, 31)', 'rgb(20, 20, 20)']);
          // From 600 the footer follows the dialog's corners; under it the sheet's foot is square.
          const corner = await page.locator('.v3-sheet-f').evaluate((el) => getComputedStyle(el).borderBottomLeftRadius);
          expect(corner).toBe(width >= 600 ? '12px' : '0px');
        });
      }
    }
  });
}

/** Choose Classic, one size up, then close: kept, recorded, same page, and no welcome next time. */
async function closes(page: Page, close: () => Promise<unknown>) {
  await dialog(page).getByRole('radio', { name: 'Classic' }).click();
  await dialog(page).getByRole('button', { name: 'Larger text' }).click();
  expect(await stored(page, WELCOME_KEY)).toBeNull();
  const address = page.url();
  await close();
  await expect(dialog(page)).toHaveCount(0);
  expect(await stored(page, WELCOME_KEY)).toBe('1');
  expect(page.url()).toBe(address);
  expect(await stored(page, LOOK_KEY)).toBe('classic');
  expect(await stored(page, TYPE_PREFS_KEY)).toBe('{"v":2,"size":1}');
  // The closed dialog steps back over its history entry a moment later: a reload before that is aborted.
  await page.waitForFunction((key) => !(window.history.state && key in window.history.state), OVERLAY_KEY);
  await quiet(page);
  await page.reload();
  await decided(page);
  await expect(dialog(page)).toHaveCount(0);
}

test.describe('closing', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [name, close] of [
    ['Done', (page: Page) => dialog(page).getByRole('button', { name: 'Done' }).click()],
    ['Close', (page: Page) => dialog(page).getByRole('button', { name: 'Close' }).click()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['a tap outside', (page: Page) => page.touchscreen.tap(195, 40)],
    ['Back', (page: Page) => page.goBack()],
  ] as const) {
    test(`by ${name}`, async ({ page }) => {
      await open(page);
      await closes(page, () => close(page));
    });
  }

  test('by dragging the sheet down with a finger', async ({ page, browserName }) => {
    await open(page);
    const header = await box(page.locator('.v3-sheet-h'));
    const x = header.x + header.width / 3;
    const from = header.y + 12;
    await closes(page, async () => {
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] });
        await touch('touchStart', from);
        for (let step = 1; step <= 10; step += 1) await touch('touchMove', from + step * 34);
        await touch('touchEnd');
        return;
      }
      // Playwright drives no touch drag in WebKit: the pointer events a finger would send.
      for (const [type, y] of [['pointerdown', from], ['pointermove', from + 170], ['pointermove', from + 340], ['pointerup', from + 340]] as const) {
        await page.locator('.v3-sheet-h').dispatchEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0 });
      }
    });
  });

  test('a reload while it is open shows it again', async ({ page }) => {
    await open(page);
    await quiet(page);
    await page.reload();
    await expect(dialog(page)).toBeVisible();
    expect(await stored(page, WELCOME_KEY)).toBeNull();
  });
});

test.describe('storage blocked', () => {
  for (const method of ['getItem', 'setItem'] as const) {
    test(`${method} throws: no welcome, no error and no key`, async ({ page }) => {
      await visit(page, 'W521-home');
      await page.evaluate(() => window.localStorage.clear());
      await page.addInitScript((name) => {
        const real = Storage.prototype[name] as (...args: string[]) => unknown;
        Object.defineProperty(Storage.prototype, name, {
          value(this: Storage, ...args: string[]) {
            if (this === window.localStorage) throw new DOMException('blocked', 'SecurityError');
            return real.apply(this, args);
          },
        });
      }, method);
      await quiet(page);
      await page.reload();
      await decided(page);
      await expect(dialog(page)).toHaveCount(0);
      expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    });
  }
});

test.describe('waits', () => {
  for (const [id, why] of [
    ['W521-home-live', 'a service is running'],
    ['W521-home-unknown', 'the live read never answers'],
    ['W521-runsheet', 'on a runsheet'],
  ]) {
    test(`no welcome when ${why}, and nothing recorded`, async ({ page }) => {
      await visit(page, id);
      await decided(page);
      await expect(dialog(page)).toHaveCount(0);
      expect(await stored(page, WELCOME_KEY)).toBeNull();
    });
  }

  for (const id of ['W521-services', 'W521-roster']) {
    test(`opens on a calm ${id}`, async ({ page }) => {
      await open(page, id);
    });
  }

  /**
   * Holds the scripts back until `ms` after the first one is asked for, so there is a time when the page shows
   * and the welcome is not decided. One hold for all of them: a later wave of chunks is not delayed again.
   */
  const slowScripts = (page: Page, ms: number) => {
    let release: number | undefined;
    return page.route('**/_next/static/**/*.js*', async (route) => {
      release ??= Date.now() + ms;
      await new Promise((done) => setTimeout(done, Math.max(0, release! - Date.now())));
      await route.continue();
    });
  };

  test.describe('use before the decision', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    // The rule both ways, on the same slow load: only what the person really did keeps it shut.
    for (const [name, use, opens] of [
      ['with no key and no press it opens', null, true],
      ['a real key keeps it shut', (page: Page) => page.keyboard.press('a'), false],
      ['a real click keeps it shut', (page: Page) => page.locator('h1').first().click(), false],
      ['a real tap keeps it shut', (page: Page) => page.locator('h1').first().tap(), false],
    ] as const) {
      test(name, async ({ page }) => {
        await visit(page, 'W521-roster');
        await page.evaluate(() => window.localStorage.clear());
        await slowScripts(page, 2_000);
        await quiet(page);
        await page.reload({ waitUntil: 'commit' });
        await heading(page);
        await use?.(page);
        // The welcome has not mounted yet, so what was just done came before the decision.
        await expect(page.locator('html[data-welcome-ready]')).toHaveCount(0);
        await decided(page);
        await expect(dialog(page)).toHaveCount(opens ? 1 : 0);
        expect(await stored(page, WELCOME_KEY)).toBeNull();
      });
    }
  });

  test('a decision more than four seconds after the arrival keeps it closed', async ({ page }) => {
    await visit(page, 'W521-roster');
    await page.evaluate(() => window.localStorage.clear());
    await slowScripts(page, SETTLED_MS);
    await quiet(page);
    await page.reload({ waitUntil: 'commit' });
    await decided(page);
    await expect(dialog(page)).toHaveCount(0);
    expect(await stored(page, WELCOME_KEY)).toBeNull();
  });
});

/**
 * A person who drags the window's scrollbar is using the page. A headless browser hides scrollbars, so these run in
 * their own Chromium project (playwright.config.ts). The press sends `pointerdown`, which is what keeps the welcome
 * shut here; the rule for a scrollbar that sends only `scroll` has unit tests (Welcome.test.tsx).
 */
test.describe('@scrollbar a drag of the window scrollbar before the decision', () => {
  test.use({ viewport: { width: 800, height: 360 } });

  const frame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  for (const drags of [true, false]) {
    test(drags ? 'keeps it shut' : 'left alone, the same screen opens it', async ({ page }) => {
      // Holds the decision, as a page still loading does, until the test lets go; and notes what else the page saw.
      await page.addInitScript(() => {
        // A Mac hides its own scrollbars and gives them no width. A styled one has a width and can be dragged.
        const bar = new CSSStyleSheet();
        bar.replaceSync('html { scrollbar-width: auto !important; scrollbar-color: auto !important } ::-webkit-scrollbar { width: 16px } ::-webkit-scrollbar-thumb { background: gray }');
        document.adoptedStyleSheets = [bar];
        const w = window as unknown as { held: boolean; spoilers: string[] };
        w.held = true;
        w.spoilers = [];
        for (const type of ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart']) {
          window.addEventListener(type, () => w.spoilers.push(type), true);
        }
        const real = Document.prototype.querySelector as (this: Document, selector: string) => Element | null;
        Object.defineProperty(Document.prototype, 'querySelector', {
          value(this: Document, selector: string) {
            return w.held && selector === 'main .v3-pg-sk' ? this.documentElement : real.call(this, selector);
          },
        });
      });
      await visit(page, 'W521-roster');
      await page.locator('html[data-welcome-ready]').waitFor({ timeout: 10_000 });
      // Width taken by the scrollbar: none means it is hidden or overlaid, and there is nothing to drag.
      expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0);
      if (drags) {
        const x = 800 - 6;
        await page.mouse.move(x, 30);
        await page.mouse.down();
        for (let step = 1; step <= 8; step += 1) {
          await page.mouse.move(x, 30 + step * 20);
          await frame(page);
        }
        await page.mouse.up();
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        expect(await page.evaluate(() => (window as unknown as { spoilers: string[] }).spoilers)).toEqual(['pointerdown']);
      }
      await expect(dialog(page)).toHaveCount(0);
      const waited = await page.evaluate(() => {
        (window as unknown as { held: boolean }).held = false;
        return performance.now() - (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).responseStart;
      });
      // Let go in time, so a welcome that stays shut was not merely late.
      expect(waited).toBeLessThan(3_800);
      // Past the next look at the placeholder.
      await page.waitForTimeout(500);
      await expect(dialog(page)).toHaveCount(drags ? 0 : 1);
      expect(await stored(page, WELCOME_KEY)).toBeNull();
    });
  }
});

test.describe('keyboard, the accessibility tree and motion', () => {
  test('focus starts on the chosen look and goes round in order', async ({ page, browserName }) => {
    await open(page, 'W521-home', { look: 'classic' });
    // WebKit on a Mac moves between buttons with Option and Tab.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim().split(/Welcome/).pop());
    expect(await focused()).toBe('Classic');
    const order: (string | undefined)[] = [];
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press(tab);
      order.push(await focused());
    }
    expect(order).toEqual(['Smaller text', 'Larger text', 'Done', 'Close', 'Classic']);
    await page.keyboard.press('ArrowRight');
    await expect(dialog(page).getByRole('radio', { name: 'Rosemary' })).toBeFocused();
    await expect(dialog(page).getByRole('radio', { name: 'Rosemary' })).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(dialog(page).getByRole('radio', { name: 'Classic' })).toBeChecked();
  });

  test('the accessibility tree has the names and no preview or sample', async ({ page }) => {
    await open(page);
    await expect(dialog(page)).toMatchAriaSnapshot(`
      - dialog "Look and text size":
        - heading "Look and text size" [level=2]
        - button "Close"
        - radiogroup "Look":
          - radio "Rosemary" [checked]
          - radio "Classic"
        - group "Runsheet text size":
          - button "Smaller text"
          - text: 100%
          - button "Larger text"
        - paragraph: Change these any time with the Aa button on a runsheet.
        - status
        - button "Done"
    `);
    const tree = await dialog(page).ariaSnapshot();
    expect(tree).not.toMatch(/MNL 9AM|Countdown|9:05AM/);
  });

  test.describe('reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' }, viewport: { width: 390, height: 844 } });

    test('opens in its end state', async ({ page }) => {
      await visit(page, 'W521-home');
      await expect(dialog(page)).toBeVisible();
      const first = await box(dialog(page));
      expect(Math.round(first.y + first.height)).toBe(844);
      await still(page);
      expect(await box(dialog(page))).toEqual(first);
    });
  });
});
