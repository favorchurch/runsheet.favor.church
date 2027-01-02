import { expect, type Page } from 'playwright/test';
import { test } from './browser';

/**
 * Issue 669, part 1: the checks of gold-stamp/tools/checks.mjs that belong to the navigation, the roles,
 * the library, the address and Back. Over /dev/v3/S669-*.
 */

const PHONE = { width: 390, height: 844 };
const SMALL = { width: 360, height: 800 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => {
    // The dev server's own requests (its reload client, its error overlay), cut off when a page is left.
    if (!/Failed to load chunk .*hmr-client|__nextjs_original-stack-frames due to access control/.test(error.message)) errors.push(error.message);
  });
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, scene: string, size = DESKTOP, search = '') {
  await page.setViewportSize(size);
  await page.goto(`/dev/v3/S669-${scene}${search ? '?' + search : ''}`);
  await expect(page.locator('.v3-shell')).toBeVisible();
}

const ready = (page: Page) => expect(page.locator('.sg-t, .sg-row').first()).toBeVisible();
const rows = (page: Page) => page.locator('.sg-tbl tbody tr:not(.sg-band-tr), .sg-row');
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const tabNames = (page: Page) => page.locator('.v3-tabbar .v3-tab .v3-lbl').allInnerTexts();
const find = (page: Page) => page.getByRole('searchbox', { name: 'Find songs' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const filters = (page: Page) => page.getByRole('button', { name: /^Filters/ });
const box = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
});

/** What each tab of the bar measures. */
const measureBar = (page: Page) =>
  page.evaluate(() => {
    const tabs = [...document.querySelectorAll<HTMLElement>('.v3-tabbar .v3-tab')];
    const inside = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, inside: r.left >= 0 && r.right <= innerWidth };
    };
    return {
      names: tabs.map((t) => t.querySelector('.v3-lbl')!.textContent!.trim()),
      current: document.querySelector('.v3-tabbar [aria-current=page] .v3-lbl')?.textContent?.trim(),
      small: tabs.filter((t) => {
        const r = t.getBoundingClientRect();
        return r.width < 44 || r.height < 44;
      }).length,
      cut: tabs.filter((t) => {
        const label = t.querySelector<HTMLElement>('.v3-lbl')!;
        const [a, b] = [label.getBoundingClientRect(), t.getBoundingClientRect()];
        return label.scrollWidth > label.clientWidth + 1 || a.right > b.right + 0.5 || a.left < b.left - 0.5;
      }).length,
      count: inside(document.querySelector('.v3-tabbar .v3-count')),
      countText: document.querySelector('.v3-tabbar .v3-count')?.textContent?.trim(),
      dot: inside(document.querySelector('.v3-tabbar .v3-live-dot')),
      liveTabs: document.querySelectorAll('.v3-tabbar .v3-tab-live').length,
    };
  });

test.describe('navigation', () => {
  test('Songs has no tab and no rail link, and no other one is marked (issue 766)', async ({ page }) => {
    await open(page, 'library', PHONE);
    await ready(page);
    expect(await tabNames(page)).toEqual(['Home', 'Roster', 'Services']);
    await expect(page.locator('.v3-tabbar [aria-current=page]')).toHaveCount(0);
    await open(page, 'library', DESKTOP);
    await expect(page.locator('.v3-rail .v3-nav')).toContainText('Services');
    await expect(page.locator('.v3-rail .v3-nav')).not.toContainText('Songs');
    await expect(page.locator('.v3-rail [aria-current=page]')).toHaveCount(0);
  });

  test('while a service is running, four tabs with Runsheet last', async ({ page }) => {
    for (const size of [SMALL, PHONE]) {
      await open(page, 'library-live', size);
      await expect(page.locator('.v3-tabbar .v3-live-dot')).toBeVisible();
      const bar = await measureBar(page);
      expect(bar.names).toEqual(['Home', 'Roster', 'Services', 'Runsheet']);
      expect(bar.current).toBeUndefined();
      expect(bar).toMatchObject({ small: 0, cut: 0, countText: '1' });
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    }
  });

  for (const live of [false, true]) {
    test(`inside ${live ? 'a running' : 'an open'} service, Runsheet is the marked tab and nothing is cut`, async ({ page }) => {
      for (const size of [SMALL, PHONE, TABLET]) {
        await open(page, live ? 'service-live' : 'service', size);
        await expect(page.locator('.v3-tabbar .v3-tab')).toHaveCount(4);
        await expect(page.locator('.v3-tabbar .v3-tab-live')).toHaveCount(live ? 1 : 0);
        const bar = await measureBar(page);
        expect(bar.names).toEqual(['Home', 'Roster', 'Services', 'Runsheet']);
        expect(bar).toMatchObject({ current: 'Runsheet', small: 0, cut: 0, countText: '1' });
        expect(bar.count!.inside).toBe(true);
        expect(bar.count!.w).toBeGreaterThanOrEqual(14);
        if (live) {
          expect(bar.dot!.inside).toBe(true);
          expect(bar.dot!.w).toBeGreaterThanOrEqual(6);
        }
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      }
      await open(page, live ? 'service-live' : 'service', DESKTOP);
      await expect(page.locator('.v3-rail [aria-current=page]')).toContainText('Runsheet');
    });
  }
});

const SCENES = [
  'library',
  'library-editor',
  'library-reader',
  'library-missing-key',
  'library-key-g-last-sung',
  'library-archived',
  'library-nothing-found',
  'library-loading',
  'library-error',
  'library-empty',
  'library-offline',
  'library-live',
  'library-usage-loading',
  'library-usage-error',
];

test('nothing scrolls sideways at 360, 390, 820 or 1440, on any scene, or with an open song', async ({ page }) => {
  for (const scene of SCENES) {
    for (const size of [SMALL, PHONE, TABLET, DESKTOP]) {
      await open(page, scene, size);
      await expect(page.locator('.v3-top')).toBeVisible();
      if (!/loading$|error$/.test(scene) || scene.startsWith('library-usage')) {
        await expect(filters(page)).toBeEnabled();
        await filters(page).click();
        await expect(page.getByRole('group', { name: 'Show only' })).toBeVisible();
        expect(await sideways(page), `${scene} with its filters at ${size.width}`).toBeLessThanOrEqual(0);
      }
      expect(await sideways(page), `${scene} at ${size.width}`).toBeLessThanOrEqual(0);
    }
  }
  for (const size of [SMALL, TABLET, { width: 1180, height: 800 }, DESKTOP]) {
    await open(page, 'library', size, 'song=1030');
    await expect(page.locator('.sg-pane')).toBeVisible();
    expect(await sideways(page), `song at ${size.width}`).toBeLessThanOrEqual(0);
  }
});

test.describe('who sees what', () => {
  test('a reader gets no Missing, no Archived, no Double mark and no archived song', async ({ page }) => {
    await open(page, 'library-reader', DESKTOP, 'archived=1&missing=BPM');
    await ready(page);
    await filters(page).click();
    await expect(button(page, 'Sort')).toBeVisible();
    await expect(page.getByRole('button', { name: /Missing|Archived|New song|No BPM/ })).toHaveCount(0);
    await expect(page.locator('.sg-mark')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(35);
  });

  test('an editor gets Missing, Archived and the Double mark', async ({ page }) => {
    await open(page, 'library-editor');
    await ready(page);
    await filters(page).click();
    await expect(button(page, 'Missing')).toBeVisible();
    await expect(page.locator('.sg-mark', { hasText: 'Double' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Archived' }).click();
    await expect(rows(page)).toHaveCount(3);
    expect(param(page, 'archived')).toBe('1');
  });
});

test.describe('the library', () => {
  const shownColumns = (page: Page) =>
    page.locator('.sg-tbl thead th').evaluateAll((all) => all.filter((th) => getComputedStyle(th).display !== 'none').map((th) => th.textContent!.trim()));
  const ALL = ['Title', 'Songwriter', 'Original key', 'BPM', 'Time', 'Themes', 'Last sung', 'Sung'];
  const SHORT = ['Title', 'Original key', 'BPM', 'Last sung', 'Sung'];

  test('from 1180 every column shows, in 40 px rows of 13 px cells', async ({ page }) => {
    await open(page, 'library');
    await ready(page);
    expect(await shownColumns(page)).toEqual(ALL);
    const row = page.locator('.sg-tbl tbody tr:not(.sg-band-tr)', { hasText: 'Anchor Deep' });
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(41);
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(39);
    await expect(row.locator('td').nth(1)).toHaveCSS('font-size', '13px');
  });

  test('from 600 to 1179 Time and Themes drop and the artist moves under the title; an open song changes no column', async ({ page }) => {
    for (const width of [600, 820, 1179]) {
      await open(page, 'library', { width, height: 900 });
      await ready(page);
      expect(await shownColumns(page), `at ${width}`).toEqual(SHORT);
      await expect(page.locator('.sg-under').first()).toBeVisible();
    }
    for (const [width, columns] of [[900, SHORT], [1180, ALL], [1440, ALL]] as const) {
      await open(page, 'library', { width, height: 900 });
      await ready(page);
      const alone = await box(page, '.sg-tbl');
      await page.locator('.sg-t', { hasText: 'All My Days' }).click();
      await expect(page.getByRole('dialog', { name: 'All My Days' })).toBeVisible();
      expect(await shownColumns(page), `under a song at ${width}`).toEqual(columns);
      expect(await box(page, '.sg-tbl')).toEqual(alone);
      await expect(page.locator('.sg-tbl tr[aria-selected]')).toContainText('All My Days');
    }
  });

  test('under 600, two-line rows of 52 px from the side of the screen to the letters, and to the other side without them', async ({ page }) => {
    for (const size of [SMALL, PHONE, { width: 599, height: 900 }]) {
      await open(page, 'library', size);
      await ready(page);
      await expect(page.locator('.sg-tbl')).toHaveCount(0);
      const letters = (await page.locator('.sg-letters i').first().boundingBox())!;
      const row = (await page.locator('.sg-row').nth(1).boundingBox())!;
      expect(row.x).toBe(0);
      expect(row.x + row.width).toBeLessThan(letters.x);
      expect(row.x + row.width).toBeGreaterThan(size.width - 44);
      expect(row.height).toBeGreaterThanOrEqual(52);
      expect(row.height).toBeLessThanOrEqual(56);

      await open(page, 'library', size, 'sort=new');
      await ready(page);
      await expect(page.locator('.sg-letters')).toHaveCount(0);
      expect(await page.locator('.sg-row').nth(1).boundingBox()).toMatchObject({ x: 0, width: size.width });
    }
  });

  test('a muted note stands before every title, and all of a name starts at the title', async ({ page }) => {
    for (const size of [SMALL, PHONE, TABLET, { width: 1000, height: 900 }, DESKTOP]) {
      const where = `at ${size.width}`;
      await open(page, 'library-pages', size);
      await expect(rows(page)).toHaveCount(50);
      const names = await page.locator('.sg-name').evaluateAll((all) =>
        all.map((name) => {
          const note = name.querySelector('.sg-name-i')!;
          const title = name.querySelector('.sg-t, .v3-row-t')!;
          const words = document.createRange();
          words.selectNodeContents(title);
          const [icon, line] = [note.getBoundingClientRect(), words.getClientRects()[0]];
          const under = [...name.querySelectorAll('.sg-under, .v3-row-m')].filter((el) => el.getClientRects().length);
          return {
            size: [icon.width, icon.height],
            gap: line.left - icon.right,
            high: (icon.top + icon.bottom) / 2 - (line.top + line.bottom) / 2,
            left: line.left,
            under: under.map((el) => el.getBoundingClientRect().left - line.left),
            quiet: getComputedStyle(note).color === getComputedStyle(document.querySelector('.v3-row-m, .sg-tbl thead th:last-child')!).color,
          };
        }),
      );
      expect(names, where).toHaveLength(50);
      for (const name of names) {
        expect(name.size, where).toEqual([14, 14]);
        expect(Math.abs(name.gap - 4), where).toBeLessThanOrEqual(0.5);
        expect(Math.abs(name.high), where).toBeLessThanOrEqual(1.5);
        expect(Math.abs(name.left - names[0].left), where).toBeLessThanOrEqual(0.5);
        for (const off of name.under) expect(Math.abs(off), where).toBeLessThanOrEqual(0.5);
        expect(name.quiet, where).toBe(true);
      }
    }
  });

  test('each menu counts its choices and narrows the list', async ({ page }) => {
    await open(page, 'library', PHONE);
    await ready(page);
    await filters(page).click();
    await page.getByRole('button', { name: 'Key', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^G / }).click();
    await expect(filters(page)).toHaveAccessibleName('Filters, 1 on');
    await expect(page.getByRole('button', { name: 'Key: Original G' })).toHaveClass(/sg-chip-on/);
    await expect(rows(page)).toHaveCount(8);
    await page.getByRole('button', { name: 'Tempo', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^Slow/ }).click();
    expect(param(page, 'tempo')).toBe('slow');
    await page.getByRole('button', { name: 'Theme', exact: true }).click();
    await expect(page.getByRole('menuitemradio', { name: /^Trust \d+/ })).toBeVisible();
  });

  test('the states say what they are', async ({ page }) => {
    await open(page, 'library-loading', PHONE);
    await expect(page.getByRole('status', { name: 'Loading songs' })).toBeVisible();
    await expect(button(page, 'Find')).toBeDisabled();
    await expect(filters(page)).toBeDisabled();
    await open(page, 'library-error', PHONE);
    await expect(page.locator('.v3-svcs-err')).toContainText('Could not load the songs.');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await open(page, 'library-empty', PHONE);
    await expect(page.getByText('No songs yet.')).toBeVisible();
    await open(page, 'library-nothing-found', PHONE);
    await expect(page.getByText('No songs match “zzz”.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(rows(page)).toHaveCount(35);
    await open(page, 'library-offline', PHONE);
    await ready(page);
    await expect(page.locator('.v3-offline-strip')).toContainText('9:41AM');
    const [bar, strip] = [await page.locator('.v3-top').boundingBox(), await page.locator('.v3-offline-strip').boundingBox()];
    expect(strip!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);
    await open(page, 'library-usage-error', DESKTOP);
    await ready(page);
    await expect(page.getByText('Could not load when songs were sung.')).toHaveCount(1);
  });

  test('a message over the list keeps its own place above the first row', async ({ page }) => {
    for (const size of [PHONE, DESKTOP]) {
      for (const [scene, words] of [['library-offline', 'Search and pages need a connection.'], ['library-usage-error', 'Could not load when songs were sung.']]) {
        await open(page, scene, size);
        await ready(page);
        const message = await box(page, `.sg-note:has-text("${words}")`);
        const list = await box(page, '.sg-tbl-wrap, .sg-rows');
        const where = `${scene} at ${size.width}`;
        expect(message.bottom, where).toBeLessThanOrEqual(list.top);
        // In the page's column: beside the side menu, and with a phone's gutter.
        expect(message.left, where).toBeGreaterThanOrEqual(size === PHONE ? 16 : (await box(page, '.v3-rail')).right);
      }
    }
  });

  test('500 songs are ten pages of 50', async ({ page }) => {
    await open(page, 'library-500', PHONE);
    await expect(rows(page)).toHaveCount(50);
    await expect(page.locator('.sg-pages-of')).toHaveText('1–50 of 500');
  });
});

/** 120 songs, so three pages. The last one A to Z is the only one whose lyrics say "cobalt". */
test.describe('pages', () => {
  const pager = (page: Page) => page.getByRole('navigation', { name: 'Pages' });
  const range = (page: Page) => page.locator('.sg-pages-of');
  const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

  for (const size of [PHONE, DESKTOP]) {
    test(`at ${size.width}: 50 songs and one page control, and each page is a step for Back`, async ({ page }) => {
      await open(page, 'library-pages', size);
      await expect(rows(page)).toHaveCount(50);
      await expect(range(page)).toHaveText('1–50 of 120');
      await expect(pager(page)).toHaveCount(1);
      await expect(button(page, 'Previous page')).toBeDisabled();
      for (const name of ['Previous page', 'Next page']) {
        const at = (await button(page, name).boundingBox())!;
        expect(at.width, name).toBeGreaterThanOrEqual(44);
        expect(at.height, name).toBeGreaterThanOrEqual(44);
      }
      // Pressing at the foot of the list starts the next page at its top.
      await button(page, 'Next page').click();
      await expect(range(page)).toHaveText('51–100 of 120');
      expect(param(page, 'page')).toBe('2');
      await expect.poll(() => scrolled(page)).toBe(0);
      await button(page, 'Next page').click();
      await expect(range(page)).toHaveText('101–120 of 120');
      await expect(rows(page)).toHaveCount(20);
      await expect(button(page, 'Next page')).toBeDisabled();
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await page.goBack();
      await expect(range(page)).toHaveText('51–100 of 120');
      await page.goBack();
      await expect(range(page)).toHaveText('1–50 of 120');
      expect(param(page, 'page')).toBeNull();
    });

    test(`at ${size.width}: a reload, a return and a closed song keep the page and the place`, async ({ page }) => {
      await open(page, 'library-pages', size, 'page=2');
      await expect(range(page)).toHaveText('51–100 of 120');
      await page.evaluate(() => window.scrollTo(0, 700));
      await expect.poll(() => scrolled(page)).toBe(700);
      // The page hears of the scroll in the next frame, and notes the place then.
      await page.evaluate(() => new Promise((heard) => requestAnimationFrame(() => requestAnimationFrame(heard))));

      await page.reload();
      await expect(range(page)).toHaveText('51–100 of 120');
      await expect.poll(() => scrolled(page)).toBe(700);

      // Away to another page, and Back.
      await page.goto('/dev/v3/S669-service');
      await expect(page.locator('.v3-shell')).toBeVisible();
      await page.goBack();
      await expect(range(page)).toHaveText('51–100 of 120');
      await expect.poll(() => scrolled(page)).toBe(700);

      // Pressed in the page, so that nothing scrolls the row into view first.
      await page.evaluate(() => document.querySelectorAll<HTMLElement>('.sg-t, .sg-row')[12].click());
      await expect(page.locator('.sg-facts')).toBeVisible();
      expect(param(page, 'page')).toBe('2');
      await page.locator('.sg-bar').getByRole('button').click();
      await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
      await expect.poll(() => scrolled(page)).toBe(700);
      expect(param(page, 'page')).toBe('2');
    });

    test(`at ${size.width}: a search finds a song of the last page, by its title and by its lyrics`, async ({ page }) => {
      await open(page, 'library-pages', size);
      await expect(rows(page)).toHaveCount(50);
      await expect(rows(page).filter({ hasText: 'Zion Lantern' })).toHaveCount(0);
      if (size === PHONE) await button(page, 'Find').click();
      for (const text of ['zion', 'cobalt bells']) {
        await find(page).fill(text);
        await expect(rows(page)).toHaveCount(1);
        await expect(rows(page)).toContainText('Zion Lantern');
        await expect(pager(page)).toHaveCount(0);
        await find(page).fill('');
        await expect(rows(page)).toHaveCount(50);
      }
    });
  }
});

/** Under 900 the page control floats, and a swipe turns the page (issue 792). */
test.describe('pages on a phone', () => {
  const nav = (page: Page) => page.getByRole('navigation', { name: 'Pages' });
  const number = (page: Page) => page.locator('.sg-pages-n');
  /** WebKit on a computer has no Touch to make, so the event carries plain ones. */
  const swipe = (page: Page, points: [number, number][]) =>
    page.evaluate(async (all) => {
      const target = document.elementFromPoint(...all[0])!;
      const fire = (type: string, [clientX, clientY]: [number, number], down = true) => {
        const touch = { identifier: 1, clientX, clientY };
        target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: down ? [touch] : [], changedTouches: [touch] }));
      };
      const frame = () => new Promise((next) => requestAnimationFrame(next));
      fire('touchstart', all[0]);
      for (const point of all.slice(1)) {
        await frame();
        fire('touchmove', point);
      }
      const moved = document.querySelector<HTMLElement>('.sg-list')!.style.translate;
      fire('touchend', all.at(-1)!, false);
      return moved;
    }, points);
  const LEFT: [number, number][] = [[300, 400], [260, 402], [150, 404]];
  const RIGHT: [number, number][] = [[100, 400], [140, 402], [250, 404]];

  for (const size of [SMALL, PHONE, { width: 844, height: 390 }, TABLET]) {
    test(`at ${size.width}: the control stays above the tab bar, and rests under the last row`, async ({ page }) => {
      await open(page, 'library-pages', size);
      await ready(page);
      await expect(number(page)).toHaveText('Page 1 of 3');
      await expect(page.locator('.sg-pages-of')).toBeHidden();
      const tabs = await box(page, '.v3-tabbar');
      for (const y of [0, 600, 1200]) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
        const at = await box(page, '.sg-pages');
        expect(at.bottom, `${y}`).toBeLessThanOrEqual(tabs.top - 8);
        expect(at.bottom, `${y}`).toBeGreaterThan(tabs.top - 24);
        expect(Math.abs((at.left + at.right) / 2 - size.width / 2), `${y}`).toBeLessThanOrEqual(1);
      }
      // What the finger gets there is the button, not the row under it.
      await button(page, 'Next page').click();
      await expect(number(page)).toHaveText('Page 2 of 3');
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect
        .poll(async () => (await box(page, '.sg-pages')).top - (await page.locator('.sg-tbl tbody tr:not(.sg-band-tr), .sg-row').last().evaluate((el) => el.getBoundingClientRect().bottom)))
        .toBeGreaterThanOrEqual(0);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await open(page, 'library-pages', size, 'page=3');
      await ready(page);
      await expect(button(page, 'Next page')).toBeDisabled();
      await expect(button(page, 'Previous page')).toBeEnabled();
    });
  }

  test('a row that takes the focus is not under the control', async ({ page }) => {
    await open(page, 'library-pages', PHONE);
    await ready(page);
    for (const n of [14, 15, 16, 17]) {
      await rows(page).nth(n).focus();
      const row = await rows(page).nth(n).evaluate((el) => el.getBoundingClientRect().bottom);
      expect(row, String(n)).toBeLessThanOrEqual((await box(page, '.sg-pages')).top);
    }
  });

  test('a swipe turns the page from its top, and Back and a closed song keep page and place', async ({ page }) => {
    await open(page, 'library-pages', PHONE);
    await ready(page);
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    expect(await swipe(page, LEFT)).toMatch(/^-\d/);
    await expect(number(page)).toHaveText('Page 2 of 3');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect.poll(() => page.locator('.sg-list').evaluate((el) => el.style.translate)).toBe('');
    expect(param(page, 'page')).toBe('2');
    // Up and down is not a swipe.
    await swipe(page, [[200, 500], [202, 440], [260, 300]]);
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('.sg-row')[12].click());
    await expect(page.locator('.sg-facts')).toBeVisible();
    await expect(nav(page)).toBeHidden();
    await page.goBack();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    await expect(number(page)).toHaveText('Page 2 of 3');
    await swipe(page, RIGHT);
    await expect(number(page)).toHaveText('Page 1 of 3');
  });

  test('with less motion the list stays still under a swipe, which still turns the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'library-pages', PHONE);
    await ready(page);
    expect(await swipe(page, LEFT)).toBe('');
    await expect(number(page)).toHaveText('Page 2 of 3');
  });

  test('on a computer the control stays under the list and says which songs', async ({ page }) => {
    await open(page, 'library-pages', DESKTOP);
    await ready(page);
    await expect(number(page)).toBeHidden();
    await expect(page.locator('.sg-pages-of')).toHaveText('1–50 of 120');
    expect((await box(page, '.sg-pages')).top).toBeGreaterThan(DESKTOP.height);
  });
});

/** The artists of the library (issue 793): 61 made-up people, and the songs with none. */
test.describe('artists', () => {
  const artistRows = (page: Page) => page.locator('[data-artist]');
  const scrolled = (page: Page) => page.evaluate(() => window.scrollY);
  const top = (page: Page, y: number) => page.evaluate((to) => window.scrollTo(0, to), y);

  for (const size of [SMALL, PHONE, TABLET, DESKTOP]) {
    test(`at ${size.width}: the switch, an artist's songs, and the way back to the same place`, async ({ page }) => {
      await open(page, 'library-pages', size);
      await ready(page);
      await button(page, 'Songwriters').click();
      await expect(artistRows(page).first()).toBeVisible();
      expect(param(page, 'view')).toBe('songwriters');

      await open(page, 'artists', size);
      await expect(artistRows(page)).toHaveCount(50);
      await button(page, 'Next page').click();
      await expect(artistRows(page)).toHaveCount(12);
      await expect(artistRows(page).last()).toContainText('No songwriter');
      await page.goBack();
      await expect(artistRows(page)).toHaveCount(50);
      await top(page, 700);
      await expect.poll(() => scrolled(page)).toBe(700);
      // The page hears of the scroll in the next frame.
      await page.evaluate(() => new Promise((heard) => requestAnimationFrame(() => requestAnimationFrame(heard))));
      const low = await artistRows(page).first().evaluate((el) => el.getBoundingClientRect().height);
      expect(low).toBeGreaterThanOrEqual(44);
      expect(await sideways(page)).toBeLessThanOrEqual(0);

      for (const back of [() => button(page, 'All songwriters').click(), () => page.goBack()]) {
        await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-artist]')[20].click());
        await ready(page);
        const name = param(page, 'songwriter')!;
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        // Both start where the page's own text does.
        const edge = (await box(page, '.sg-switch')).left;
        for (const part of ['.sg-switch .v3-seg', '.sg-artist-all svg']) expect(Math.abs((await box(page, part)).left - edge), part).toBeLessThanOrEqual(3);
        if (size.width < 600) expect(edge).toBe(16);
        await expect.poll(() => scrolled(page)).toBe(0);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        await back();
        await expect(artistRows(page)).toHaveCount(50);
        await expect.poll(() => scrolled(page)).toBe(700);
        await expect(artistRows(page).nth(20)).toBeFocused();
      }
    });
  }

  test('a reload keeps the artists, their page and the place', async ({ page }) => {
    await open(page, 'artists', PHONE, 'view=songwriters');
    await expect(artistRows(page)).toHaveCount(50);
    await top(page, 500);
    await expect.poll(() => scrolled(page)).toBe(500);
    await page.evaluate(() => new Promise((heard) => requestAnimationFrame(() => requestAnimationFrame(heard))));
    await page.reload();
    await expect(artistRows(page)).toHaveCount(50);
    await expect.poll(() => scrolled(page)).toBe(500);
  });
});

/** A to Z beside both lists (issue 800). */
test.describe('letters', () => {
  const letter = (page: Page, name: string) => page.locator(`.sg-letters [data-to="${name}"]`);
  const marked = (page: Page) => page.locator('.sg-letters [aria-current]');
  /** Presses where the letter is, with a finger or a mouse. */
  const press = async (page: Page, name: string) => {
    const at = (await letter(page, name).boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  };
  /** How far the first entry of a letter is under what stays over the list: the letters, a table's heading or a band's. */
  const under = (page: Page, name: string) =>
    page.evaluate((wanted) => {
      const bottom = (el: Element | null | undefined) => el?.getBoundingClientRect().bottom ?? 0;
      const row = Array.from(document.querySelectorAll<HTMLElement>('[data-letter]')).find((candidate) => candidate.dataset.letter === wanted);
      if (!row) return null;
      const over = [
        bottom(document.querySelector('.v3-top')),
        bottom(document.querySelector('.sg-letters-row')),
        bottom(document.querySelector('.sg-tbl thead th')),
        bottom(row.closest('.sg-band')?.querySelector('.sg-band-h')),
        row.previousElementSibling?.matches('.sg-band-tr') ? bottom(row.previousElementSibling) : 0,
      ];
      return row.getBoundingClientRect().top - Math.max(...over);
    }, name);

  for (const [scene, search, here, later] of [
    ['library-pages', '', 'C', 'W'],
    ['artists', 'view=songwriters', 'C', 'J'],
  ]) {
    for (const size of [SMALL, PHONE, TABLET, { width: 1000, height: 900 }, DESKTOP]) {
      test(`${scene} at ${size.width}: a letter brings its first entry to the top, also from another page, and the mark follows the scroll`, async ({ page }) => {
        await open(page, scene, size, search);
        await expect(marked(page)).toHaveText('A');
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        await press(page, here);
        await expect(marked(page)).toHaveText(here);
        await expect.poll(() => under(page, here)).toBeLessThanOrEqual(16);
        expect(await under(page, here)).toBeGreaterThanOrEqual(-1);
        expect(param(page, 'page')).toBeNull();

        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(marked(page)).toHaveText('A');

        await press(page, later);
        await expect.poll(() => under(page, later)).not.toBeNull();
        expect(Number(param(page, 'page'))).toBeGreaterThan(1);
        await expect(marked(page)).toHaveText(later);
        expect(await under(page, later)).toBeGreaterThanOrEqual(-1);

        // Quiet: no such entry.
        const before = page.url();
        await press(page, 'X');
        await page.waitForTimeout(200);
        expect(page.url()).toBe(before);
        await expect(marked(page)).toHaveText(later);
      });
    }

    for (const size of [SMALL, PHONE, TABLET]) {
      test(`${scene} at ${size.width}: the bar is clear of the rows, the page buttons and the tab bar`, async ({ page }) => {
        await open(page, scene, size, search);
        await expect(marked(page)).toHaveText('A');
        const bar = await box(page, '.sg-letters');
        expect(bar.width).toBeGreaterThanOrEqual(44);
        expect(bar.right).toBe(size.width);
        expect(bar.bottom).toBeLessThanOrEqual((await box(page, '.v3-tabbar')).top);
        expect(bar.top).toBeGreaterThanOrEqual((await box(page, '.sg-switch')).bottom);
        expect((await box(page, '.sg-pages')).right).toBeLessThan(bar.left);
        // No row and no line of one runs through a letter.
        const ink = (await box(page, '.sg-letters i')).left;
        expect((await box(page, '.sg-band-rows, .sg-tbl-wrap')).right).toBeLessThan(ink);
      });
    }
  }

  test('a drag shows the letter large and goes there when it ends, without turning the page', async ({ page }) => {
    await open(page, 'artists', PHONE, 'view=songwriters');
    await expect(marked(page)).toHaveText('A');
    const from = (await letter(page, 'A').boundingBox())!;
    const to = (await letter(page, 'D').boundingBox())!;
    await page.mouse.move(from.x + 15, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 15, to.y + to.height / 2, { steps: 5 });
    await expect(page.locator('.sg-letters-big')).toHaveText('D');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.mouse.up();
    await expect(page.locator('.sg-letters-big')).toHaveCount(0);
    await expect(marked(page)).toHaveText('D');
    await expect.poll(() => under(page, 'D')).toBeLessThanOrEqual(1);
    expect(param(page, 'page')).toBeNull();
  });

  test('on a low screen the letters are a row, and the keyboard goes along them to an entry', async ({ page }) => {
    await open(page, 'artists', { width: 844, height: 390 }, 'view=songwriters');
    await expect(page.locator('.sg-letters-row')).toBeVisible();
    await expect(marked(page)).toHaveText('A');
    await letter(page, 'A').focus();
    await page.keyboard.press('ArrowRight');
    await expect(letter(page, 'B')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-letter="B"] button').first()).toBeFocused();
    await expect.poll(() => under(page, 'B')).toBeLessThanOrEqual(1);
  });
});

/** One width of each table layout: from 600, from 900 beside the side menu, and from 1180 with every column. */
const TABLES = [TABLET, { width: 1000, height: 900 }, DESKTOP];

test.describe('the table', () => {
  const headers = (page: Page) =>
    page.locator('.sg-tbl thead th').evaluateAll((all) =>
      all
        .filter((th) => getComputedStyle(th).display !== 'none')
        .map((th) => {
          const { left, width } = th.getBoundingClientRect();
          return { name: th.textContent!.trim(), left, width };
        }),
    );
  const sameColumns = (now: Awaited<ReturnType<typeof headers>>, first: typeof now, where: string) => {
    expect(now.map((column) => column.name), where).toEqual(first.map((column) => column.name));
    now.forEach((column, i) => {
      expect(Math.abs(column.left - first[i].left), `${column.name} left, ${where}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(column.width - first[i].width), `${column.name} width, ${where}`).toBeLessThanOrEqual(0.5);
    });
  };
  const counted = (page: Page) => expect(page.locator('.sg-tbl tbody .sg-num').first()).not.toBeEmpty();
  /** The texts, icons and pills that leave their cell, and the pills that cut their word off. */
  const spills = (page: Page) =>
    page.evaluate(() => {
      const found: string[] = [];
      for (const cell of document.querySelectorAll<HTMLElement>('.sg-tbl th, .sg-tbl td')) {
        const box = cell.getBoundingClientRect();
        if (!box.width) continue;
        const outside = (r: DOMRect) => r.left < box.left - 0.5 || r.right > box.right + 0.5;
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          // Words for a screen reader alone are not drawn.
          if (node.parentElement!.closest('.v3-vh')) continue;
          range.selectNodeContents(node);
          if ([...range.getClientRects()].some(outside)) found.push(node.textContent!);
        }
        for (const el of cell.querySelectorAll<HTMLElement>('svg, .v3-pill, .sg-mark')) {
          const cut = el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1;
          if (cut || outside(el.getBoundingClientRect())) found.push(el.textContent || el.tagName);
        }
      }
      return found;
    });

  /** The longest contents a row may have, put into the first one. */
  const lengthen = (page: Page) =>
    page.locator('.sg-tbl tbody tr:not(.sg-band-tr)').first().evaluate((row) => {
      const long = 'Averyveryverylongwordwithoutasinglespaceinit'.repeat(2);
      row.querySelector('.sg-t')!.textContent = long;
      row.querySelector('.sg-under')!.textContent = long;
      row.querySelector('.sg-c-artist')!.textContent = long;
      row.querySelector('.sg-themes')!.innerHTML = ['Thanksgiving', 'Invitation', long]
        .map((theme) => `<span class="v3-pill v3-tone-1">${theme}</span>`)
        .join('');
      row.querySelector('.sg-last')!.textContent = '30 Sep 2025 · MNL';
    });

  test('nothing leaves its column at the narrowest of each layout, also with the side menu folded', async ({ page }) => {
    for (const [width, folded] of [[600, false], [900, false], [1180, false], [900, true], [1180, true]] as const) {
      const where = `at ${width}${folded ? ', menu folded' : ''}`;
      await open(page, 'library-pages', { width, height: 900 });
      await counted(page);
      // The menu stays folded from one page load to the next.
      const fold = button(page, 'Collapse sidebar');
      if (folded && (await fold.isVisible())) await fold.click();
      if (folded) await expect.poll(async () => (await box(page, '.v3-rail')).width).toBe(72);
      expect(await spills(page), where).toEqual([]);
      await lengthen(page);
      expect(await spills(page), `${where}, long contents`).toEqual([]);
      expect(await sideways(page), where).toBeLessThanOrEqual(0);
    }
  });

  for (const size of TABLES) {
    test(`at ${size.width}: the columns are the same on every page, with one result and with the longest contents`, async ({ page }) => {
      await open(page, 'library-pages', size);
      await expect(rows(page)).toHaveCount(50);
      await counted(page);
      const first = await headers(page);
      // Title keeps its share of the table.
      const table = (await box(page, '.sg-tbl')).width;
      expect(Math.abs(first[0].width / table - (size.width >= 1180 ? 0.24 : 0.34))).toBeLessThanOrEqual(0.005);
      expect(await spills(page)).toEqual([]);
      for (const range of ['51–100 of 120', '101–120 of 120']) {
        await button(page, 'Next page').click();
        await expect(page.locator('.sg-pages-of')).toHaveText(range);
        sameColumns(await headers(page), first, range);
        expect(await spills(page), range).toEqual([]);
      }
      await find(page).fill('zion');
      await expect(rows(page)).toHaveCount(1);
      sameColumns(await headers(page), first, 'one result');

      // The Sung header also carries the sort's arrow.
      await find(page).fill('');
      await expect(rows(page)).toHaveCount(50);
      await page.locator('.sg-tbl thead').getByRole('button', { name: 'Sung', exact: true }).click();
      await expect(page.locator('.sg-tbl thead [aria-sort]')).toHaveText('Sung');
      sameColumns(await headers(page), first, 'sorted by Sung');
      await lengthen(page);
      sameColumns(await headers(page), first, 'long contents');
      expect(await spills(page), 'long contents').toEqual([]);
      expect(await sideways(page)).toBeLessThanOrEqual(0);

      await open(page, 'library-usage-loading', size);
      await ready(page);
      sameColumns(await headers(page), first, 'while the numbers load');
    });

    test(`at ${size.width}: a mark on a line of its own starts where its title does`, async ({ page }) => {
      await open(page, 'library-pages', size, 'page=2');
      const row = page.locator('.sg-tbl tbody tr:not(.sg-band-tr)', { hasText: 'Morning By Morning (Live) 2' });
      await expect(row.locator('.sg-mark')).toBeVisible();
      const { beside, under } = await row.evaluate((tr) => {
        const title = tr.querySelector('.sg-t')!;
        const edges = (words: string) => {
          title.textContent = words;
          const [a, b] = [title.getBoundingClientRect(), tr.querySelector('.sg-mark')!.getBoundingClientRect()];
          return { title: a.left, mark: b.left, gap: b.left - a.right, wrapped: b.top >= a.bottom - 1 };
        };
        return { beside: edges('Short'), under: edges('A title long enough to run over more than one line of its column, at every width of the table') };
      });
      // Beside its title the mark keeps its gap.
      expect(beside.wrapped).toBe(false);
      expect(Math.abs(beside.gap - 8)).toBeLessThanOrEqual(0.5);
      expect(under.wrapped).toBe(true);
      expect(Math.abs(under.mark - under.title)).toBeLessThanOrEqual(0.5);
    });
  }
});

test.describe('the address and Back', () => {
  test('a filter is in the address and Back clears it', async ({ page }) => {
    await open(page, 'library', PHONE);
    await ready(page);
    await filters(page).click();
    await page.getByRole('button', { name: 'Key', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^G / }).click();
    await expect(rows(page)).toHaveCount(8);
    expect(param(page, 'key')).toBe('G');
    await page.goBack();
    await expect(rows(page)).toHaveCount(35);
    expect(param(page, 'key')).toBeNull();
  });

  test('a link with filters opens that view', async ({ page }) => {
    await open(page, 'library', DESKTOP, 'key=G&sort=last');
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator('.sg-tbl [aria-sort]')).toContainText('Last sung');
  });

  test('typing in Find replaces the address and leaves the history alone', async ({ page }) => {
    await open(page, 'library', DESKTOP);
    await ready(page);
    const steps = await page.evaluate(() => history.length);
    await find(page).pressSequentially('anchor', { delay: 30 });
    await expect(rows(page)).toHaveCount(1);
    await expect.poll(() => param(page, 'find')).toBe('anchor');
    expect(await page.evaluate(() => history.length)).toBe(steps);
  });

  test('on a phone Back returns from a song to the list, filter and scroll place kept', async ({ page }) => {
    await open(page, 'library', PHONE, 'sort=most');
    await ready(page);
    await expect(rows(page)).toHaveCount(35);
    // The numbers are in, so the rows are in their final order.
    await expect(page.locator('.sg-row-end').first()).not.toBeEmpty();
    // The title without its Double mark.
    const title = await page.locator('.sg-row').nth(18).locator('.v3-row-t').evaluate((el) => el.firstChild!.textContent!);
    // Pressed in the page, so that nothing scrolls the row into view first.
    const before = await page.evaluate(() => {
      window.scrollTo(0, 900);
      const at = window.scrollY;
      document.querySelectorAll<HTMLElement>('.sg-row')[18].click();
      return at;
    });
    expect(before).toBeGreaterThan(500);
    await expect(page.locator('.sg-pane h1')).toHaveText(title);
    await expect(page.locator('.sg-row').first()).toBeHidden();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(param(page, 'sort')).toBe('most');
    await page.goBack();
    await expect(page.locator('.sg-pane')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
    expect(param(page, 'sort')).toBe('most');
    // The Back arrow does the same, and Forward opens the song again.
    await page.locator('.sg-row').nth(18).click();
    await page.getByRole('button', { name: 'Back to Songs' }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 5);
    expect(param(page, 'song')).toBeNull();
    await page.goForward();
    await expect(page.locator('.sg-pane h1')).toHaveText(title);
  });
});

/** The row at the top: fixed, with nothing under it that should be seen. */
test.describe('the header row', () => {
  const EDITOR_TOOLS = ['Find', 'Filters', 'New song', 'Account: Jo Reyes'];

  for (const size of [SMALL, PHONE, TABLET, { width: 1180, height: 800 }, DESKTOP]) {
    test(`at ${size.width} it stays at the top, and Find and Filters move no row`, async ({ page }) => {
      await open(page, 'library-editor', size);
      await ready(page);
      const first = '.sg-tbl tbody tr:not(.sg-band-tr), .sg-row';
      const bar = await box(page, '.v3-top');
      expect(bar.top).toBe(0);
      const at = await box(page, first);
      expect(at.top).toBeGreaterThanOrEqual(bar.bottom);

      await filters(page).click();
      await expect(page.getByRole('group', { name: 'Show only' })).toBeVisible();
      expect(await box(page, first)).toEqual(at);
      await page.keyboard.press('Escape');
      if (size.width < 600) await button(page, 'Find').click();
      else await find(page).focus();
      await expect(find(page)).toBeFocused();
      expect(await box(page, first)).toEqual(at);
      expect(await box(page, '.v3-top')).toEqual(bar);
      await page.keyboard.press('Escape');

      await page.evaluate(() => window.scrollTo(0, 600));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
      expect(await box(page, '.v3-top')).toEqual(bar);
      await expect(filters(page)).toBeInViewport({ ratio: 1 });
      // From 900 the row of letters stays too, between the two.
      const over = size.width >= 900 ? (await box(page, '.sg-letters')).bottom : bar.bottom;
      if (size.width >= 600) expect(Math.abs((await box(page, '.sg-tbl thead th')).top - over)).toBeLessThanOrEqual(1);

      // Another filter starts at its first row.
      await filters(page).click();
      await button(page, 'Sort').click();
      await page.getByRole('menuitemradio', { name: 'Newest in the library' }).click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      expect((await box(page, first)).top).toBeGreaterThanOrEqual(bar.bottom);
    });
  }

  test('on a phone it is one row of 44 px icons, and Find lies over it with a field that does not zoom', async ({ page }) => {
    for (const size of [SMALL, PHONE]) {
      await open(page, 'library-editor', size);
      await ready(page);
      const title = await box(page, '.v3-top .v3-page-title');
      let left = title.right;
      for (const name of EDITOR_TOOLS) {
        const at = (await button(page, name).boundingBox())!;
        expect(at.width, name).toBeGreaterThanOrEqual(44);
        expect(at.height, name).toBeGreaterThanOrEqual(44);
        expect(at.x, name).toBeGreaterThanOrEqual(left - 0.5);
        expect(Math.abs(at.y + at.height / 2 - (title.top + title.bottom) / 2), name).toBeLessThan(6);
        left = at.x + at.width;
      }
      expect(left).toBeLessThanOrEqual(size.width);
      expect(await page.locator('.v3-top .v3-page-title').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

      await button(page, 'Find').click();
      await expect(find(page)).toBeFocused();
      expect(await find(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
      await find(page).fill('anchor');
      await expect(rows(page)).toHaveCount(1);
      await button(page, 'Close Find').click();
      await expect(find(page)).toBeHidden();
      await expect(button(page, 'Find: anchor')).toBeFocused();
      await expect(page.locator('.sg-dot')).toBeVisible();
      await expect(rows(page)).toHaveCount(1);
    }
  });

  test('a reader has no New song, and the filters are behind one control that carries their number', async ({ page }) => {
    for (const size of [PHONE, DESKTOP]) {
      await open(page, 'library-reader', size, 'key=G&tempo=slow');
      await ready(page);
      await expect(button(page, 'New song')).toHaveCount(0);
      await expect(page.locator('.sg-chip')).toHaveCount(0);
      await expect(filters(page)).toHaveAccessibleName('Filters, 2 on');
      await expect(page.locator('.sg-on')).toHaveText('2');
      await filters(page).click();
      await expect(page.locator('.sg-chip')).toHaveCount(4);
      await button(page, 'Clear filter').click();
      await expect(rows(page)).toHaveCount(35);
      await expect(filters(page)).toHaveAccessibleName('Filters');
    }
  });

  test('without a connection the strip and the column header stay under the row, and no row starts under them', async ({ page }) => {
    for (const size of [PHONE, TABLET]) {
      await open(page, 'library-offline', size);
      await ready(page);
      const strip = await box(page, '.v3-offline-strip');
      expect((await box(page, '.sg-tbl thead th, .sg-row')).top).toBeGreaterThanOrEqual(strip.bottom);
      await page.evaluate(() => window.scrollTo(0, 400));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
      expect(await box(page, '.v3-offline-strip')).toEqual(strip);
      if (size === TABLET) expect(Math.abs((await box(page, '.sg-tbl thead th')).top - strip.bottom)).toBeLessThanOrEqual(1);
    }
  });
});

/** Each way out of an open song, and the same place in the list after it. */
test.describe('closing a song', () => {
  const WAYS: Array<[string, (page: Page) => Promise<unknown>]> = [
    ['Escape', (page) => page.keyboard.press('Escape')],
    ['a click outside', (page) => page.mouse.click(20, 450)],
    ['the close control', (page) => page.locator('.sg-bar').getByRole('button').click()],
    ['Back', (page) => page.goBack()],
  ];
  const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

  for (const size of [PHONE, DESKTOP]) {
    for (const [name, close] of WAYS) {
      // A page has nothing outside it.
      if (size === PHONE && name === 'a click outside') continue;
      test(`${name} at ${size.width}, from the list: one press, the same place`, async ({ page }) => {
        await open(page, 'library', size, 'sort=most');
        await ready(page);
        await expect(page.locator('.sg-num, .sg-row-end').nth(1)).not.toBeEmpty();
        const before = await page.evaluate(() => {
          window.scrollTo(0, 500);
          document.querySelectorAll<HTMLElement>('.sg-t, .sg-row')[18].click();
          return window.scrollY;
        });
        await expect(page.locator('.sg-facts')).toBeVisible();
        if (size === DESKTOP) expect(await scrolled(page)).toBe(before);
        await close(page);
        await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(before);
        expect(param(page, 'song')).toBeNull();
        expect(param(page, 'sort')).toBe('most');
        await expect(page.locator('.sg-t, .sg-row').nth(18)).toBeFocused();
      });

      test(`${name} at ${size.width}, from a link`, async ({ page }) => {
        await open(page, 'library-reader', size);
        await open(page, 'library', size, 'key=D&song=1002');
        await expect(page.locator('.sg-facts')).toBeVisible();
        await close(page);
        // On a phone the song is a page: Back from its link goes to the page before, as it always did.
        if (size === PHONE && name === 'Back') {
          await expect(page).toHaveURL(/S669-library-reader$/);
          return;
        }
        await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
        await ready(page);
        expect(param(page, 'song')).toBeNull();
        expect(param(page, 'key')).toBe('D');
        expect(await scrolled(page)).toBe(0);
        if (size === DESKTOP) {
          await page.goBack();
          await expect(page).toHaveURL(/S669-library-reader$/);
        }
      });
    }
  }

  test('a song far down the list, closed after its link, gets the focus without moving the list', async ({ page }) => {
    await open(page, 'library', DESKTOP, 'song=1038');
    await expect(page.getByRole('dialog', { name: 'Yours Forever' })).toBeVisible();
    // The window is painted a few ms before it listens for keys. Its step in the history comes with the listeners.
    await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.songsOpened))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
    const row = page.locator('.sg-t', { hasText: 'Yours Forever' });
    await expect(row).toBeFocused();
    await expect(row).not.toBeInViewport();
    expect(await scrolled(page)).toBe(0);
  });

  for (const size of [PHONE, DESKTOP]) {
    for (const when of ['before', 'while', 'after']) {
      test(`Back at ${size.width}, ${when} the page is read again, keeps the place (issue 790)`, async ({ page }) => {
        await open(page, 'library-refresh', size);
        await ready(page);
        await page.evaluate(() => window.scrollTo(0, 700));
        await expect.poll(() => scrolled(page)).toBe(700);
        // Pressed in the page, so that nothing scrolls the row into view first.
        await page.evaluate(() => document.querySelectorAll<HTMLElement>('.sg-t, .sg-row')[12].click());
        await expect(page.locator('.sg-facts')).toBeVisible();
        const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('fixture:refresh')));
        const pending = page.getByText('Loading songs');
        if (when !== 'before') await refresh();
        if (when !== 'before') await expect(pending).toBeAttached();
        if (when === 'after') await expect(pending).toHaveCount(0);
        await page.goBack();
        if (when === 'before') {
          await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
          await refresh();
          await expect(pending).toBeAttached();
        }
        await expect(pending).toHaveCount(0);
        await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
        await expect.poll(() => scrolled(page)).toBe(700);
        await page.waitForTimeout(300);
        expect(await scrolled(page)).toBe(700);
      });
    }
  }

  test('a double click on a row opens its song and leaves it open', async ({ page }) => {
    await open(page, 'library', DESKTOP);
    await ready(page);
    await page.locator('.sg-t').first().dblclick();
    await page.waitForTimeout(600);
    await expect(page.locator('.sg-facts')).toBeVisible();
  });

  test('a resize past 900 with a song open keeps the place in the list', async ({ page }) => {
    await open(page, 'library', TABLET);
    await ready(page);
    await page.evaluate(() => {
      window.scrollTo(0, 300);
      document.querySelectorAll<HTMLElement>('.sg-t')[14].click();
    });
    await expect(page.locator('.sg-facts')).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 800 });
    await expect.poll(() => scrolled(page)).toBe(300);
    await page.keyboard.press('Escape');
    await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
    expect(await scrolled(page)).toBe(300);
  });

  test('the list does not scroll under the window, and the head stays while the song scrolls', async ({ page }) => {
    await open(page, 'song-history-open', DESKTOP);
    await expect(page.locator('.sg-uses').first()).toBeVisible();
    // After it has scaled up.
    await page.locator('.sg-pane').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    await page.mouse.move(20, 450);
    await page.mouse.wheel(0, 400);
    const head = await box(page, '.sg-bar');
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => page.locator('.sg-body').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await scrolled(page)).toBe(0);
    expect(await box(page, '.sg-bar')).toEqual(head);
  });
});

const SONG_SCENES = [
  'song',
  'song-editor',
  'song-reader',
  'song-archived',
  'song-reader-archived',
  'song-long',
  'song-empty',
  'song-offline',
  'song-count-loading',
  'song-count-error',
  'song-history-open',
  'song-history-loading',
  'song-history-error',
  'song-error',
  'song-sheet',
  'song-sheet-archived',
];

test.describe('one song', () => {
  test('a page with the dark green bar under 900, and a window of 896 px in two columns from there', async ({ page }) => {
    for (const size of [PHONE, TABLET, { width: 899, height: 900 }]) {
      await open(page, 'song', size);
      await expect(page.locator('.sg-facts')).toBeVisible();
      await expect(page.locator('.sg-bar')).toHaveCSS('background-color', 'rgb(24, 41, 31)');
      await expect(button(page, 'Back to Songs')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect((await box(page, '.sg-pane')).width).toBe(size.width);
      expect(await sideways(page), `song at ${size.width}`).toBeLessThanOrEqual(0);
    }
    for (const size of [{ width: 900, height: 800 }, { width: 1180, height: 800 }, DESKTOP]) {
      await open(page, 'song', size);
      await expect(page.getByRole('dialog', { name: 'All My Days' })).toBeVisible();
      await expect(page.locator('.sg-facts')).toBeVisible();
      await expect(page.locator('.sg-bar')).toHaveCSS('background-color', 'rgb(24, 41, 31)');
      await expect(page.locator('.sg-bar h2')).toHaveCSS('color', 'rgb(238, 243, 234)');
      // After it has scaled up.
      await expect.poll(async () => (await box(page, '.sg-pane')).width).toBe(Math.min(896, size.width - 48));
      const pane = await box(page, '.sg-pane');
      expect(pane.height).toBeLessThanOrEqual(size.height * 0.9 + 0.5);
      expect(Math.abs(pane.left + pane.right - size.width)).toBeLessThanOrEqual(1);
      const [words, rest] = [await box(page, '.sg-cols > :first-child'), await box(page, '.sg-cols > :last-child')];
      expect(words.right).toBeLessThan(rest.left);
      expect(words.top).toBe(rest.top);
      await expect(page.locator('.sg-tbl tr[aria-selected]')).toContainText('All My Days');
      expect(await sideways(page), `song at ${size.width}`).toBeLessThanOrEqual(0);
    }
  });

  test('no song scene or song sheet scrolls sideways at 360, 390, 820 or 1440', async ({ page }) => {
    for (const scene of SONG_SCENES) {
      for (const size of [SMALL, PHONE, TABLET, DESKTOP]) {
        await open(page, scene, size);
        await expect(page.locator('.sg-pane, [role="dialog"]').first()).toBeVisible();
        expect(await sideways(page), `${scene} at ${size.width}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('Sung opens history, filters by campus, and expands rows', async ({ page }) => {
    await open(page, 'song', DESKTOP);
    await expect(page.locator('.sg-facts')).toContainText('Original key');
    const sungBtn = page.locator('.sg-sung-b');
    await expect(sungBtn).toHaveAttribute('aria-expanded', 'false');

    await sungBtn.click();
    await expect(sungBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sg-pane .sg-last')).toContainText('Last');
    await expect(page.locator('.sg-keys')).toContainText('(original)');
    await expect(page.locator('.sg-day.sg-sun').first()).toBeVisible();
    await expect(page.locator('.sg-use').first()).toHaveAttribute('href', /^\/services\/\d+/);

    const pastRows = page.locator('.sg-pane .sg-uses').last().locator('li');
    await expect(pastRows).toHaveCount(5);

    const campusBtn = page.locator('.sg-camp button').nth(1);
    await expect(campusBtn).toBeVisible();
    await campusBtn.click();
    await expect(campusBtn).toHaveAttribute('aria-pressed', 'true');
    const filteredCount = await pastRows.count();
    expect(filteredCount).toBeGreaterThan(0);
    expect(filteredCount).toBeLessThan(5);
    await campusBtn.click();
    await expect(campusBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(pastRows).toHaveCount(5);

    const showAll = page.locator('.sg-all');
    await expect(showAll).toBeVisible();
    await showAll.click();
    await expect(showAll).toHaveText('Show fewer');
    expect(await pastRows.count()).toBeGreaterThan(5);
  });

  test('archived song omits date and author, empty song says Not sung yet, and count error still opens', async ({ page }) => {
    await open(page, 'song-archived', DESKTOP);
    const archivedNote = page.locator('.sg-pane .v3-note');
    await expect(archivedNote).toContainText('Archived.');
    await expect(archivedNote).not.toContainText(/Oct|Mara Santos|by /i);

    await open(page, 'song-empty', PHONE);
    await expect(page.locator('.sg-sung-t')).toHaveText('Not sung yet');
    await expect(page.locator('.sg-sung-b')).toHaveCount(0);

    await open(page, 'song-count-error', PHONE);
    await expect(page.locator('.sg-sung-b')).toContainText('number not loaded');
    await page.locator('.sg-sung-b').click();
    await expect(page.locator('.sg-pane .sg-last')).toBeVisible();
  });

  test('keyboard opens the song, moves focus into it, shows focus rings, and returns focus to the row on Escape', async ({ page }) => {
    await open(page, 'library', DESKTOP);
    await ready(page);
    const firstRow = page.locator('.sg-t').first();
    await firstRow.focus();
    await page.keyboard.press('Enter');
    const closeBtn = button(page, 'Close');
    await expect(closeBtn).toBeFocused();
    await expect(closeBtn).toHaveCSS('outline-style', 'solid');
    await expect(page.locator('.sg-facts')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('.sg-pane:not([inert])')).toHaveCount(0);
    await expect(firstRow).toBeFocused();
  });

  test('from 1180, heading, sub line and table share one left edge with and without an open song', async ({ page }) => {
    const leftEdges = async () =>
      page.evaluate(() => {
        const left = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().left;
        return {
          title: left('.v3-top .v3-page-title'),
          sub: left('.v3-top .v3-top-sub'),
          table: left('.sg-tbl-wrap'),
        };
      });

    for (const size of [
      { width: 1180, height: 800 },
      DESKTOP,
      { width: 1920, height: 1080 },
    ]) {
      for (const state of ['closed', 'open'] as const) {
        await open(page, state === 'open' ? 'song' : 'library', size);
        await ready(page);
        if (state === 'open') await expect(page.locator('.sg-facts')).toBeVisible();
        const edges = await leftEdges();
        expect(Math.abs(edges.title - edges.sub), `${state} title/sub at ${size.width}`).toBeLessThanOrEqual(1);
        expect(Math.abs(edges.title - edges.table), `${state} title/table at ${size.width}`).toBeLessThanOrEqual(1);
        expect(await sideways(page), `${state} sideways at ${size.width}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('a long chart name stays inside its button, in Songs and in the song sheet, and a short one keeps its height', async ({ page }) => {
    const LONG = 'Little Drummer Boy (For King And Country Version) - Chord Chart With Vocal Parts And Band Notes, Second Arrangement (D)';
    for (const [scene, files] of [
      ['song', '.sg-files'],
      ['song-sheet', '.v3-act-files'],
    ]) {
      for (const size of [SMALL, PHONE, DESKTOP]) {
        await open(page, scene, size);
        const chart = page.locator(`${files} .v3-btn`, { hasText: 'Chord chart' }).first();
        await expect(chart).toBeVisible();
        // offsetHeight, not boundingBox: the song sheet is still scaling up when it first shows.
        expect(await chart.evaluate((el) => (el as HTMLElement).offsetHeight), `${scene} short at ${size.width}`).toBe(44);
        const spill = await chart.evaluate((button, label) => {
          const text = [...button.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()).pop()!;
          text.textContent = label;
          const range = document.createRange();
          range.selectNodeContents(text);
          const [words, own, row] = [range.getBoundingClientRect(), button.getBoundingClientRect(), button.parentElement!.getBoundingClientRect()];
          const icon = button.querySelector('svg')!.getBoundingClientRect();
          return Math.max(own.left - icon.left, icon.right - words.left, words.right - own.right, own.top - words.top, words.bottom - own.bottom, own.right - row.right);
        }, LONG);
        expect(spill, `${scene} long at ${size.width}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('a filter in use stays readable under the mouse', async ({ page }) => {
    await open(page, 'library', DESKTOP, 'key=G');
    await ready(page);
    await filters(page).click();
    const chip = page.locator('.sg-chip-on');
    await expect(chip).toHaveText(/Original G/);
    const colours = () => chip.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
    const rest = await colours();
    await chip.hover();
    await page.waitForTimeout(400);
    expect(await colours()).toEqual(rest);
  });

  test('service song sheet gains Open in Songs and Archived in Songs', async ({ page }) => {
    await open(page, 'song-sheet', DESKTOP);
    const dialog = page.getByRole('dialog', { name: 'All My Days' });
    await expect(dialog.getByRole('link', { name: 'Open in Songs' })).toHaveAttribute('href', '/songs?song=1001');
    await expect(dialog.getByText('Archived in Songs')).toHaveCount(0);

    await open(page, 'song-sheet-archived', DESKTOP);
    const archivedDialog = page.getByRole('dialog', { name: 'Come and See' });
    await expect(archivedDialog.getByText('Archived in Songs')).toBeVisible();
    await expect(archivedDialog.getByRole('link', { name: 'Open in Songs' })).toHaveAttribute('href', '/songs?song=1004');
  });
});

test('a playing video goes on when a large phone is turned on its side and back', async ({ page }) => {
  let loads = 0;
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    loads += 1;
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' });
  });
  await open(page, 'library', { width: 430, height: 932 }, 'song=1001');
  const frame = page.locator('.sg-pane iframe');
  // The frame is lazy: it loads once it is near.
  await frame.scrollIntoViewIfNeeded();
  await expect.poll(() => loads).toBe(1);
  await frame.evaluate((el) => el.setAttribute('data-first', ''));
  for (const [width, height, role] of [[932, 430, 'dialog'], [430, 932, 'complementary']] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole(role, { name: 'All My Days' })).toBeVisible();
    await frame.scrollIntoViewIfNeeded();
    // Time for a second load to start.
    await page.waitForTimeout(500);
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('data-first', '');
    expect(loads).toBe(1);
  }
});

test('video frames fit song windows on phones', async ({ page }) => {
  for (const size of [SMALL, PHONE]) {
    for (const scene of ['library', 'song-sheet']) {
      await open(page, scene, size, scene === 'library' ? 'song=1001' : '');
      const frame = page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]');
      await expect(frame).toBeVisible();
      const dimensions = await frame.evaluate(el => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height, left: r.left, right: r.right }; });
      expect(dimensions.width / dimensions.height).toBeCloseTo(16 / 9, 1);
      expect(dimensions.left).toBeGreaterThanOrEqual(0);
      expect(dimensions.right).toBeLessThanOrEqual(size.width);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    }
  }
});
