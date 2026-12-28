import fs from 'fs';
import path from 'path';
import { expect, test, type Page } from 'playwright/test';
import { LOOK_KEY, type Look } from '../../src/v3/type-controls/look';

// The committed pictures are rewritten only on request, so an ordinary run leaves the tree clean.
const SHOTS_DIR = path.resolve(
  __dirname,
  process.env.FILTER_SAVE_SHOTS === '1'
    ? '../../docs/v3/543-four-additions-build/filter'
    : '../../.scratch/four-additions-543-filter/shots',
);

/** The page ground each look paints (--bg in tokens.css). */
const GROUND: Record<Look, string> = { green: 'rgb(232, 238, 229)', classic: 'rgb(252, 252, 251)' };

const HEIGHT_FOR: Record<number, number> = {
  320: 740,
  390: 844,
  820: 1180,
  1440: 900,
};

async function open(
  page: Page,
  url: string,
  width = 390,
  look: Look = 'green',
) {
  const height = HEIGHT_FOR[width] ?? 844;
  await page.setViewportSize({ width, height });
  await page.goto(url);
  // The look boot script keeps <html> on the saved choice and undoes an attribute set from outside,
  // so the choice is saved as the Aa sheet saves it and the page is loaded again.
  const changed = await page.evaluate(
    ([key, next]) => {
      const was = window.localStorage.getItem(key) ?? 'green';
      window.localStorage.setItem(key, next);
      return was !== next;
    },
    [LOOK_KEY, look] as const,
  );
  if (changed) await page.reload();
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await hydrated(page);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** The words are in the server's HTML: a press before React has attached to the box would be lost. */
const hydrated = (page: Page) =>
  page.waitForFunction(() => {
    const box = document.querySelector('.v3-fl input');
    return !box || Object.keys(box).some((key) => key.startsWith('__reactProps'));
  });

const lineBox = (page: Page) => page.locator('.v3-fl').boundingBox();
const rowTitles = (page: Page) => page.locator('.v3-svcs-grp .v3-row-t').allTextContents();
const chipTops = (page: Page) =>
  page.locator('.v3-fl-chip').evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))]);
const filterInput = (page: Page) => page.getByRole('searchbox', { name: 'Filter services' });

for (const width of [320, 390, 820, 1440] as const) {
  test(`B line is 44 high at ${width}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-b', width);
    await expect(page.locator('.v3-fl')).toBeVisible();
    const box = await lineBox(page);
    expect(box).not.toBeNull();
    expect(box!.height).toBe(44);
  });

  test(`B words sit on one line at ${width}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-b', width);
    await expect(page.locator('.v3-fl-chip').first()).toBeVisible();
    const tops = await chipTops(page);
    expect(tops).toHaveLength(1);
  });

  test(`B line stays 44 while typing at ${width}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-b', width);
    const input = filterInput(page);
    await input.click();
    await input.fill('presence 7:30');
    const box = await lineBox(page);
    expect(box).not.toBeNull();
    expect(box!.height).toBe(44);
    expect(await chipTops(page)).toHaveLength(1);
  });

  test(`B page not wider at ${width}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-b', width);
    await expect(page.locator('.v3-fl')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('B Presence shows only Presence', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7PM', 'MNL Presence · 7PM', 'MNL Presence · 7:30PM']);
});

test('B address holds the word', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  expect(new URL(page.url()).searchParams.get('show')).toBe('presence');
});

test('B typing narrows the word and is in the address', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
  const params = new URL(page.url()).searchParams;
  expect(params.get('show')).toBe('presence');
  expect(params.get('q')).toBe('30');
});

test('B reload keeps the filter', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await expect(filterInput(page)).toHaveValue('30');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
});

test('B Back takes the word off', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  await expect(page.locator('.v3-svcs-grp .v3-row-t')).toHaveCount(1);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'false');
  expect(new URL(page.url()).searchParams.get('show')).toBeNull();
  expect(await page.locator('.v3-svcs-grp .v3-row-t').count()).toBe(12);
});

test('B Forward puts it back', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  await page.goBack();
  await expect(page.locator('.v3-svcs-grp .v3-row-t')).toHaveCount(12);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
});

test('B Escape empties the box, the word stays', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  const input = filterInput(page);
  await input.fill('30');
  await input.press('Escape');
  await expect(input).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('show')).toBe('presence');
  expect(new URL(page.url()).searchParams.get('q')).toBeNull();
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7PM', 'MNL Presence · 7PM', 'MNL Presence · 7:30PM']);
});

test('B nothing found says so', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await filterInput(page).fill('retreat');
  await expect(page.getByText('No services match “retreat”.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filter', exact: true })).toBeVisible();
});

test('B Clear filter brings all back', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('retreat');
  await page.getByRole('button', { name: 'Clear filter', exact: true }).click();
  await expect(filterInput(page)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.locator('.v3-svcs-grp .v3-row-t').count()).toBe(12);
});

test('B Archived shows the past services', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Archived' }).click();
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7PM', 'MNL Crowne · 10AM', 'MNL Podium · 5:30PM']);
});

test('B a word takes a tap 5 px above its edge', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 1440);
  const chip = page.getByRole('button', { name: 'Presence' });
  const box = await chip.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y - 5);
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
});

for (const width of [390, 820, 1440] as const) {
  test(`B line does not move when the list arrives, ${width}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-b-stream', width);
    await expect(filterInput(page)).toBeDisabled();
    const before = await lineBox(page);
    expect(before).not.toBeNull();
    await page.evaluate(() => window.dispatchEvent(new Event('f543-resolve')));
    await expect(filterInput(page)).toBeEnabled();
    await expect(page.locator('.v3-svcs-grp').first()).toBeVisible();
    const after = await lineBox(page);
    expect(after).not.toBeNull();
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(0.5);
  });
}

test('S2 clear button is 44px while box holds text and restores focus without browser clear', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await expect(page.getByRole('button', { name: 'Clear filter text' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Presence' }).click();
  const input = filterInput(page);
  await input.fill('7:30');
  const clearBtn = page.getByRole('button', { name: 'Clear filter text' });
  await expect(clearBtn).toBeVisible();
  const box = await clearBtn.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await clearBtn.click();
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(clearBtn).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
});

test('S3 end times use short form and rows without one stay without one', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  const metas = await page.locator('.v3-svcs-grp .v3-row-m').allTextContents();
  expect(metas).toContain('Sunday · 13 activities, ends 11:46AM');
  expect(metas).toContain('Kids · 8 activities, ends 11:30AM');
  expect(metas).toContain('Midweek · 9 activities, ends 9PM');
  expect(metas).toContain('11 activities, ends 12:15AM');
  expect(metas).toContain('Youth · From template, not edited yet');
  for (const meta of metas) {
    expect(meta).not.toMatch(/ends \d{1,2}(?::\d{2})?\s+(?:AM|PM)/);
  }
});

test('filtering sends no request and works offline on the loaded list', async ({ page, context }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await expect(page.locator('.v3-svcs-grp').first()).toBeVisible();
  const requests: string[] = [];
  page.on('request', (req) => requests.push(req.url()));
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
  await filterInput(page).fill('retreat');
  await page.getByRole('button', { name: 'Clear filter', exact: true }).click();
  expect(await page.locator('.v3-svcs-grp .v3-row-t').count()).toBe(12);
  expect(requests).toEqual([]);
  await context.setOffline(false);
});

test('error state has no filter line', async ({ page }) => {
  await open(page, '/dev/v3/F543-b-error', 390);
  await expect(page.locator('.v3-svcs-err')).toContainText('Services could not be loaded from Rock.');
  await expect(page.locator('.v3-fl')).toHaveCount(0);
});

test('returning from a service via Back keeps the filter', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');
  const target = page.getByRole('link', { name: /MNL Presence · 7:30PM/ });
  const href = await target.getAttribute('href');
  expect(href).toBe('/services/611');
  await page.route('**/services/611**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body>Service 611</body></html>' }),
  );
  await target.click();
  await expect(page.getByText('Service 611')).toBeVisible();
  await page.goBack();
  await page.evaluate(() => document.fonts.ready);
  await expect(filterInput(page)).toHaveValue('30');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
});

test('the app router keeps the filter through a refresh, a page change and Back', async ({ page }) => {
  type Router = { push: (url: string) => void; refresh: () => void };
  type Win = { next: { router: Router }; sameDocument?: boolean };
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');

  const refreshed = page.waitForResponse((res) => res.url().includes('/dev/v3/F543-b') && res.request().headers()['rsc'] === '1');
  await page.evaluate(() => {
    const win = window as unknown as Win;
    win.sameDocument = true;
    win.next.router.refresh();
  });
  await (await refreshed).finished();
  await page.waitForTimeout(500);
  expect(new URL(page.url()).search).toBe('?show=presence&q=30');

  await page.evaluate(() => (window as unknown as Win).next.router.push('/dev/v3/F543-b-few'));
  await expect(page).toHaveURL(/F543-b-few/);
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveCount(0);
  await page.goBack();
  await expect(filterInput(page)).toHaveValue('30');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
  // Still the same document: the router brought the page back, not a reload.
  expect(await page.evaluate(() => (window as unknown as Win).sameDocument)).toBe(true);
});

test('the app router dropping the query on the same page empties the filter, and Back restores it', async ({ page }) => {
  type Win = { next: { router: { push: (url: string) => void } } };
  await open(page, '/dev/v3/F543-b', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('30');

  await page.evaluate(() => (window as unknown as Win).next.router.push('/dev/v3/F543-b'));
  await expect(filterInput(page)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.v3-svcs-grp .v3-row-t')).toHaveCount(12);
  await page.goBack();
  await expect(filterInput(page)).toHaveValue('30');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveAttribute('aria-pressed', 'true');
});

test('fast typing keeps every letter, and more changes than Safari allows writes leave the page standing', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 390);
  const input = filterInput(page);
  await input.focus();
  await page.keyboard.type('presence');
  await expect(input).toHaveValue('presence');
  for (let i = 0; i < 70; i += 1) {
    await page.keyboard.press('x');
    await page.keyboard.press('Backspace');
  }
  await page.keyboard.type(' 7:30');
  await expect(input).toHaveValue('presence 7:30');
  await expect(page).toHaveURL(/q=presence\+7%3A30/);
  expect(await rowTitles(page)).toEqual(['MNL Presence · 7:30PM']);
});

test('a slow mouse press on a word lands while the empty box has the focus', async ({ page }) => {
  await open(page, '/dev/v3/F543-b', 1440);
  const input = filterInput(page);
  await input.click();
  await page.waitForTimeout(400);
  const chip = page.getByRole('button', { name: 'Presence' });
  const box = (await chip.boundingBox())!;
  // Near the word's right edge: a box that narrows during the press slides the word left, out from under the pointer.
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
});

test('campus switch with a filter on ignores missing chip and keeps typed text', async ({ page }) => {
  await open(page, '/dev/v3/F543-b-campus', 390);
  await page.getByRole('button', { name: 'Presence' }).click();
  await filterInput(page).fill('kelvin');
  await expect(page.getByText('No Presence services match “kelvin”.')).toBeVisible();
  await page.getByRole('button', { name: 'Campus: Manila' }).click();
  await page.getByRole('menuitemradio', { name: 'Brisbane' }).click();
  await expect(filterInput(page)).toHaveValue('kelvin');
  await expect(page.getByRole('button', { name: 'Presence' })).toHaveCount(0);
  expect(await rowTitles(page)).toEqual(['BNE Kelvin Grove · 9:30AM', 'BNE Kelvin Grove · 9:30AM']);
});

test('Global list shows filter line with chips and matches global', async ({ page }) => {
  await open(page, '/dev/v3/F543-b-global', 390);
  await expect(page.locator('.v3-fl')).toBeVisible();
  const box = page.getByRole('searchbox', { name: 'Search Global events' });
  await expect(page.getByRole('button', { name: 'Archived' })).toHaveCount(0);
  await box.fill('global');
  expect(await page.locator('.v3-svcs-grp .v3-row-t').count()).toBe(3);
  await page.getByRole('button', { name: 'Leaders Briefing', exact: true }).click();
  expect(await page.locator('.v3-svcs-grp .v3-row-t').allTextContents()).toEqual(['Global Leaders Briefing · 6PM']);
});

const SCENES: Array<{ name: string; url: string; waitFor?: string }> = [
  { name: 'b', url: '/dev/v3/F543-b', waitFor: '.v3-fl' },
  { name: 'b-archived', url: '/dev/v3/F543-b?show=archived', waitFor: '.v3-fl-chip[aria-pressed="true"]' },
  { name: 'b-empty', url: '/dev/v3/F543-b-empty', waitFor: '.v3-svcs-empty' },
  { name: 'b-error', url: '/dev/v3/F543-b-error', waitFor: '.v3-svcs-err' },
  { name: 'b-few', url: '/dev/v3/F543-b-few', waitFor: '.v3-fl' },
  { name: 'b-largest', url: '/dev/v3/F543-b-largest', waitFor: '.v3-fl' },
  { name: 'b-loading', url: '/dev/v3/F543-b-loading', waitFor: '.v3-pg-sk' },
  { name: 'b-offline', url: '/dev/v3/F543-b-offline', waitFor: '.v3-offline-strip' },
  { name: 'b-presence', url: '/dev/v3/F543-b?show=presence', waitFor: '.v3-fl-chip[aria-pressed="true"]' },
  { name: 'b-retreat', url: '/dev/v3/F543-b?q=retreat', waitFor: '.v3-fl-clear' },
  { name: 'b-viewer', url: '/dev/v3/F543-b-viewer', waitFor: '.v3-fl' },
  { name: 'b-youth', url: '/dev/v3/F543-b?q=youth', waitFor: '.v3-fl-x' },
];

test('save every b scene at 390, 820 and 1440 in both looks', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Screenshots are captured once in Chromium');
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  // The typed box widens with a transition: a shot has to show where it ends up.
  const shot = async (name: string, look: Look = 'green') => {
    // A picture in the wrong look fails here.
    await expect(page.locator('.v3').first()).toHaveCSS('background-color', GROUND[look]);
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), animations: 'disabled' });
  };
  for (const width of [390, 820, 1440] as const) {
    for (const scene of SCENES) {
      await open(page, scene.url, width);
      if (scene.waitFor) await expect(page.locator(scene.waitFor).first()).toBeVisible();
      await shot(`${scene.name}-${width}`);
      if (scene.name !== 'b') {
        await open(page, scene.url, width, 'classic');
        if (scene.waitFor) await expect(page.locator(scene.waitFor).first()).toBeVisible();
        await shot(`${scene.name}-classic-${width}`, 'classic');
      }
    }
    await open(page, '/dev/v3/F543-b-classic', width, 'classic');
    await expect(page.locator('.v3-fl')).toBeVisible();
    await shot(`b-classic-${width}`, 'classic');
  }
});
