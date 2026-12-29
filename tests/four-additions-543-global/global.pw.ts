import fs from 'fs';
import path from 'path';
import { expect, test, type Locator, type Page } from 'playwright/test';
import { LOOK_KEY, type Look } from '../../src/v3/type-controls/look';

// The committed pictures are rewritten only on request, so an ordinary run leaves the tree clean.
const SHOTS_DIR = path.resolve(
  __dirname,
  process.env.GLOBAL_SAVE_SHOTS === '1'
    ? '../../docs/v3/543-four-additions-build/global'
    : '../../.scratch/four-additions-543-global/shots',
);

/** The page ground each look paints (--bg in tokens.css). */
const GROUND: Record<Look, string> = { green: 'rgb(232, 238, 229)', classic: 'rgb(252, 252, 251)' };
const HEIGHT_FOR = { 390: 844, 820: 1180, 1440: 900 } as const;
type Width = keyof typeof HEIGHT_FOR;

async function open(page: Page, url: string, width: Width = 390, look: Look = 'green') {
  await page.setViewportSize({ width, height: HEIGHT_FOR[width] });
  await page.goto(url);
  // The look boot script keeps <html> on the saved choice, so the choice is saved as the Aa sheet saves it
  // and the page is loaded again.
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
  // The scene is loaded on demand: wait for its bar, then for React to have attached to the page.
  await expect(page.locator('.v3 .v3-tabbar')).toHaveCount(1);
  await page.waitForFunction(() => {
    const link = document.querySelector('.v3 .v3-tabbar a');
    return Boolean(link && Object.keys(link).some((key) => key.startsWith('__reactProps')));
  });
  await expect(page.locator('.v3').first()).toHaveCSS('background-color', GROUND[look]);
}

/** The contrast of an element's text against the first painted ground at or above it. */
const contrast = (target: Locator) =>
  target.evaluate((el) => {
    const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (colour: string) => {
      const [r, g, b] = channels(colour).map((n) => {
        const x = n / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let at: Element | null = el;
    let ground = 'rgb(255, 255, 255)';
    while (at) {
      const colour = getComputedStyle(at).backgroundColor;
      const alpha = channels(colour)[3];
      if (alpha === undefined || alpha > 0) {
        ground = colour;
        break;
      }
      at = at.parentElement;
    }
    const [high, low] = [luminance(getComputedStyle(el).color), luminance(ground)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  });

/** The colour a token has on the page, as the browser computes it. */
const tokenColour = (page: Page, name: string) =>
  page.evaluate((token) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${token})`;
    document.querySelector('.v3')!.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);

const rowTitles = (page: Page) => page.locator('.v3-svcs-grp .v3-row-t').allTextContents();

test('C Brisbane reads its own clock and the Manila one', async ({ page }) => {
  await open(page, '/dev/v3/F543-c-brisbane');
  const row = page.locator('.v3-lrow.v3-glb-row').last();
  await expect(row.locator('.v3-row-t')).toHaveText('Global Prayer Night · 8PM');
  await expect(row.locator('.v3-row-m')).toHaveText('6 activities, ends 8:30PM');
  await expect(row.locator('.v3-glb-mnl')).toHaveText('6PM MNL');
  await expect(row.locator('.v3-gm')).toHaveText('Global');
});

test('C text contrast 4.5 or more', async ({ page }) => {
  for (const look of ['green', 'classic'] as const) {
    await open(page, '/dev/v3/F543-c-brisbane', 390, look);
    const row = page.locator('.v3-lrow.v3-glb-row').last();
    // The row is the navigation colour of the look.
    await expect(row).toHaveCSS('background-color', await tokenColour(page, '--nav-bg'));
    for (const part of ['.v3-row-t', '.v3-row-m', '.v3-glb-mnl', '.v3-gm']) {
      expect(await contrast(row.locator(part)), `${part} ${look}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

for (const look of ['green', 'classic'] as const) {
  test(`C Live badge contrast 4.5, ${look}`, async ({ page }) => {
    await open(page, '/dev/v3/F543-c-home-live', 390, look);
    const badge = page.locator('.v3-hd-global .v3-hd-live');
    await expect(badge).toBeVisible();
    expect(await contrast(badge)).toBeGreaterThanOrEqual(4.5);
  });

  for (const scene of ['c-sheet-viewer', 'c-sheet-brisbane'] as const) {
    const url = `/dev/v3/F543-${scene}`;

    test(`C mark is whole in the phone header, ${scene} ${look}`, async ({ page }) => {
      await open(page, url, 390, look);
      const mark = page.locator('.v3-ws-top .v3-gm');
      await expect(mark).toBeVisible();
      const whole = await mark.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const hit = (x: number) => {
          const at = document.elementFromPoint(x, box.top + box.height / 2);
          return Boolean(at && (at === el || el.contains(at)));
        };
        return box.left >= 0 && box.right <= window.innerWidth && hit(box.left + 3) && hit(box.right - 4) && el.scrollWidth <= el.clientWidth;
      });
      expect(whole).toBe(true);
    });

    test(`C mark contrast, ${scene} ${look}`, async ({ page }) => {
      await open(page, url, 390, look);
      expect(await contrast(page.locator('.v3-ws-top .v3-gm'))).toBeGreaterThanOrEqual(4.5);
    });

    test(`C a viewer sees no preacher notes, ${scene} ${look}`, async ({ page }) => {
      await open(page, url, 390, look);
      // The runsheet itself is there.
      await expect(page.locator('.v3-ws-list').getByText('Tech Check').first()).toBeVisible();
      await expect(page.getByText('Preacher notes')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add activity' })).toHaveCount(0);
    });
  }
}

for (const [scene, time] of [['c-sheet-viewer', '6PM'], ['c-sheet-brisbane', '8PM']] as const) {
  test(`S5 the phone header cuts nothing off, ${scene}`, async ({ page }) => {
    await open(page, `/dev/v3/F543-${scene}`);
    const title = page.locator('.v3-ws-top h1');
    const line = page.locator('.v3-ws-top .v3-ws-sub');
    await expect(title).toContainText('Global Prayer Night');
    await expect(line).toContainText(time);
    await expect(line).toContainText('Wed 20 Jan');
    for (const part of [title, line]) {
      expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    // The mark leads the line.
    const mark = (await line.locator('.v3-gm').boundingBox())!;
    const box = (await line.boundingBox())!;
    expect(Math.abs(mark.x - box.x)).toBeLessThanOrEqual(1);
    // "Updated" is heard, and only its tick and time are seen.
    await expect(page.locator('.v3-ws-upd-word')).toHaveText('Updated');
    expect((await page.locator('.v3-ws-upd-word').boundingBox())!.width).toBeLessThanOrEqual(1);
    await expect(page.locator('.v3-ws-top .v3-sync')).toContainText('9:46 AM');
  });
}

test('S5 "Updated" is written out from 600', async ({ page }) => {
  await open(page, '/dev/v3/F543-c-sheet-viewer', 820);
  expect((await page.locator('.v3-ws-upd-word').boundingBox())!.width).toBeGreaterThan(20);
});

test('S4 typing "global" finds every Global row', async ({ page }) => {
  await open(page, '/dev/v3/F543-c');
  await page.getByRole('searchbox', { name: 'Filter services' }).fill('global');
  expect(await rowTitles(page)).toEqual(['Global Prayer Hour · 12PM', 'Global Prayer Night · 6PM']);
});

test('a campus with only Global coming up lists it, on its own clock', async ({ page }) => {
  await open(page, '/dev/v3/F543-c-seoul');
  expect(await rowTitles(page)).toEqual(['Global Prayer Hour · 1PM', 'Global Prayer Night · 7PM']);
  await expect(page.locator('.v3-fl-chip')).toHaveCount(0);
});

test('Home reads a Global card on the campus clock', async ({ page }) => {
  await open(page, '/dev/v3/F543-c-home-brisbane');
  const card = page.locator('.v3-hd-global');
  await expect(card.locator('.v3-hd-when')).toHaveText('8PM');
  await expect(card.locator('.v3-hd-meta')).toHaveText('Global Prayer Night · 6PM MNL');
  await expect(card.locator('.v3-hd-time').first()).toHaveText('7:30');
  await expect(card.locator('.v3-hd-top')).toHaveCSS('background-color', await tokenColour(page, '--nav-bg'));
});

for (const [scene, look] of [['c-home', 'green'], ['c-home-live', 'green'], ['c-home-offline', 'green'], ['c-home-classic', 'classic']] as const) {
  test(`the Global card on Home keeps the light edge of every card, ${scene}`, async ({ page }) => {
    await open(page, `/dev/v3/F543-${scene}`, 390, look);
    const edge = await tokenColour(page, '--rule');
    expect(edge).not.toBe(await tokenColour(page, '--nav-bg'));
    const card = page.locator('.v3-hd-global');
    for (const side of ['top', 'right', 'bottom', 'left']) await expect(card).toHaveCSS(`border-${side}-color`, edge);
  });
}

const SCENES: Array<{ name: string; waitFor: string; look?: Look }> = [
  { name: 'c', waitFor: '.v3-glb-row' },
  { name: 'c-viewer', waitFor: '.v3-glb-row' },
  { name: 'c-brisbane', waitFor: '.v3-glb-row' },
  { name: 'c-seoul', waitFor: '.v3-glb-row' },
  { name: 'c-classic', waitFor: '.v3-glb-row', look: 'classic' },
  { name: 'c-home', waitFor: '.v3-hd-global' },
  { name: 'c-home-brisbane', waitFor: '.v3-hd-global' },
  { name: 'c-home-classic', waitFor: '.v3-hd-global', look: 'classic' },
  { name: 'c-home-live', waitFor: '.v3-hd-live' },
  { name: 'c-home-offline', waitFor: '.v3-offline-strip' },
  { name: 'c-sheet-viewer', waitFor: '.v3-ws-top .v3-gm' },
  { name: 'c-sheet-viewer-classic', waitFor: '.v3-ws-top .v3-gm', look: 'classic' },
  { name: 'c-sheet-brisbane', waitFor: '.v3-ws-tz' },
  { name: 'c-sheet-editor', waitFor: '.v3-ws-top .v3-gm' },
];

test('save every c scene at 390, 820 and 1440', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Screenshots are captured once in Chromium');
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  for (const width of [390, 820, 1440] as const) {
    for (const scene of SCENES) {
      await open(page, `/dev/v3/F543-${scene.name}`, width, scene.look ?? 'green');
      await expect(page.locator(scene.waitFor).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: path.join(SHOTS_DIR, `${scene.name}-${width}.png`), animations: 'disabled' });
    }
  }
});
