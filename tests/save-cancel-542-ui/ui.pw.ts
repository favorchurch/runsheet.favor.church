import { expect, test, type Page } from 'playwright/test';
import { LOOK_KEY } from '../../src/v3/type-controls/look';
import { TYPE_PREFS_KEY } from '../../src/v3/type-controls/prefs';

/** Issue 542: what only a browser can show about the bar, the dialogs, the marks, the chip and the editor foot. */

const SIZES = { 360: 780, 390: 844, 820: 1180, 1440: 900 } as const;
type Width = keyof typeof SIZES;

const SCREENS: Record<string, string> = {
  'S542-ui-bar': '[data-testid="bar-changed"] button',
  'S542-ui-dialogs': '[role="dialog"]',
  'S542-ui-review': '[role="dialog"]',
  'S542-ui-marks': '[data-testid="row-deleted"]',
  'S542-ui-editor': '[data-testid="editor-conflict"]',
  'S542-ui-chip': '[data-testid="chip-saved"]',
};

/** Each screen as it opens, and the states only a press draws. */
const STATES: ReadonlyArray<{ name: string; id: string; press?: string }> = [
  ...Object.keys(SCREENS).map((id) => ({ name: id, id })),
  { name: 'the leave dialog from the editor', id: 'S542-ui-dialogs', press: 'Leave the editor' },
  { name: 'a kept draft', id: 'S542-ui-dialogs', press: 'Open with a kept draft' },
  { name: 'a kept activity', id: 'S542-ui-dialogs', press: 'Open with a kept activity' },
  { name: 'the discarded toast', id: 'S542-ui-dialogs', press: 'Cancel the draft' },
  { name: 'the review of one cell', id: 'S542-ui-review', press: 'Review one cell' },
];

/** Waits for anything still coming in: a dialog or toast on its way is measured smaller than it is. */
function settled(page: Page) {
  return page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/** Closes the dialog the screen opens with, then presses the button that draws the state. */
async function reach(page: Page, press: string | undefined) {
  if (!press) return;
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: press }).click();
  await expect(page.locator('[role="dialog"], .v3-toast').first()).toBeVisible();
  await settled(page);
}

async function open(page: Page, id: string, width: Width, prefs: { size?: number; look?: 'classic' } = {}) {
  await page.setViewportSize({ width, height: SIZES[width] });
  await page.addInitScript(
    ([typeKey, lookKey, size, look]) => {
      if (size !== null) window.localStorage.setItem(typeKey as string, JSON.stringify({ v: 2, size }));
      if (look !== null) window.localStorage.setItem(lookKey as string, look as string);
    },
    [TYPE_PREFS_KEY, LOOK_KEY, prefs.size ?? null, prefs.look ?? null] as const,
  );
  await page.goto(`/dev/v3/${id}`);
  await expect(page.locator(SCREENS[id]).first()).toBeVisible();
  // The fixtures are drawn by the server first: a press before React has taken over would be lost.
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.v3 button, .v3 h1')).some((node) => Object.keys(node).some((key) => key.startsWith('__reactProps'))));
  // The dev server's own badge floats over the page and would cover a control.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  if (prefs.look) await expect(page.locator('html')).toHaveAttribute('data-look', prefs.look);
  await settled(page);
}

/** A colour token as this browser computes it. */
function token(page: Page, name: string) {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = `var(${name})`;
    document.querySelector('.v3')!.appendChild(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, name);
}

test.describe('the bar', () => {
  for (const width of [360, 390] as const) {
    test(`never wraps or cuts a button at ${width}, at the largest text size and with 128 changes`, async ({ page }) => {
      await open(page, 'S542-ui-bar', width, { size: 3 });
      await expect(page.locator('html')).toHaveAttribute('data-tc-size', '3');
      const found = await page.locator('.v3-dbar:not([data-tone="none"])').evaluateAll((bars) =>
        bars.map((bar) => {
          const box = bar.getBoundingClientRect();
          const text = bar.querySelector('.v3-dbar-text')!;
          return {
            tone: bar.getAttribute('data-tone'),
            height: box.height,
            // Past the bar's own width, or words cut to an ellipsis.
            spills: bar.scrollWidth > bar.clientWidth + 1,
            clipped: text.scrollWidth > text.clientWidth + 1 ? text.textContent : null,
            buttons: Array.from(bar.querySelectorAll('button')).map((button) => {
              const b = button.getBoundingClientRect();
              return {
                words: button.textContent,
                height: b.height,
                inside: b.left >= box.left - 0.5 && b.right <= box.right + 0.5 && b.right <= document.documentElement.clientWidth + 0.5,
                cut: button.scrollWidth > button.clientWidth + 1,
              };
            }),
          };
        }),
      );
      expect(found.length).toBe(14);
      for (const bar of found) {
        expect(bar.height, `${bar.tone} bar`).toBeLessThanOrEqual(62);
        expect(bar, `${bar.tone} bar`).toMatchObject({ spills: false, clipped: null });
        for (const button of bar.buttons) {
          expect(button, `${bar.tone} ${button.words}`).toMatchObject({ inside: true, cut: false });
          expect(button.height, `${bar.tone} ${button.words}`).toBeGreaterThanOrEqual(44);
          expect(button.height, `${bar.tone} ${button.words} is on one line`).toBeLessThanOrEqual(46);
        }
      }
    });
  }

  test('hides the second half of the text under 480, and shows it from there', async ({ page }) => {
    await open(page, 'S542-ui-bar', 390);
    const rest = page.getByTestId('bar-changed').locator('.v3-dbar-rest');
    expect((await rest.boundingBox())!.width).toBeLessThanOrEqual(1);
    // Still in the words a screen reader is given.
    await expect(page.getByTestId('bar-changed').getByRole('status')).toHaveText('6 changes not saved');
    await page.setViewportSize({ width: 820, height: SIZES[820] });
    await expect.poll(async () => (await rest.boundingBox())!.width).toBeGreaterThan(20);
  });

  for (const width of [390, 820, 1440] as const) {
    test(`is 61 high at ${width}, in every tone`, async ({ page }) => {
      await open(page, 'S542-ui-bar', width);
      const heights = await page
        .locator('.v3-dbar:not([data-tone="none"])')
        .evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().height));
      expect(heights).toEqual(Array(14).fill(61));
      await expect(page.getByTestId('bar-changed').locator('.v3-dbar')).toHaveCSS('padding', '8px 12px');
    });
  }

  test('colours each tone from the tokens', async ({ page }) => {
    await open(page, 'S542-ui-bar', 820);
    const tones = {
      changed: ['--surface', '--rule-2'],
      saving: ['--surface', '--rule-2'],
      saved: ['--surface', '--rule-2'],
      failed: ['--bad-soft', '--bad'],
      partly: ['--bad-soft', '--bad'],
      review: ['--warn-soft', '--warn'],
      offline: ['--warn-soft', '--warn'],
    };
    for (const [name, [ground, rule]] of Object.entries(tones)) {
      const bar = page.getByTestId(`bar-${name}`).locator('.v3-dbar');
      await expect(bar, name).toHaveCSS('background-color', await token(page, ground));
      await expect(bar, name).toHaveCSS('border-top-color', await token(page, rule));
    }
  });

  test('leaves 2 seconds after Saved', async ({ page }) => {
    await open(page, 'S542-ui-bar', 390);
    const live = page.getByTestId('bar-live');
    await page.getByRole('button', { name: 'Make a change' }).click();
    await expect(live.getByRole('status')).toHaveText('6 changes not saved');
    await page.getByRole('button', { name: 'Finish the save' }).click();
    const from = Date.now();
    await expect(live.getByRole('status')).toHaveText('Saved');
    await expect(live.getByRole('status')).toHaveText('', { timeout: 6000 });
    expect(Date.now() - from).toBeGreaterThanOrEqual(1500);
  });

  /** Stand-ins for what the bar lifts: the text button, the eye button and a message. */
  const LIFTED = ['tc-float', 'v3-ws-fab', 'v3-toast'];
  const addFloat = (page: Page) =>
    page.evaluate((names) => {
      for (const name of names) {
        const probe = document.createElement('div');
        probe.className = name;
        probe.id = `probe-${name}`;
        document.querySelector('.v3')!.appendChild(probe);
      }
    }, LIFTED);

  test('lifts nothing on a screen with no bar', async ({ page }) => {
    await open(page, 'S542-ui-chip', 390);
    await addFloat(page);
    for (const name of LIFTED) await expect(page.locator(`#probe-${name}`)).toHaveCSS('margin-bottom', '0px');
  });

  test('lifts nothing for a mounted bar with nothing to save', async ({ page }) => {
    await open(page, 'S542-ui-bar', 390);
    await page.evaluate(() => document.querySelectorAll('[data-testid^="bar-"]:not([data-testid="bar-live"])').forEach((bar) => bar.remove()));
    await addFloat(page);
    for (const name of LIFTED) await expect(page.locator(`#probe-${name}`)).toHaveCSS('margin-bottom', '0px');
  });

  test('lifts the text and eye buttons and a message by its own height, under 900 only', async ({ page }) => {
    await open(page, 'S542-ui-bar', 390);
    await addFloat(page);
    const height = (await page.getByTestId('bar-changed').locator('.v3-dbar').boundingBox())!.height;
    for (const name of LIFTED) await expect(page.locator(`#probe-${name}`)).toHaveCSS('margin-bottom', `${height}px`);
    await page.setViewportSize({ width: 1440, height: SIZES[1440] });
    for (const name of LIFTED) await expect(page.locator(`#probe-${name}`)).toHaveCSS('margin-bottom', '0px');
  });
});

test.describe('the dialogs', () => {
  test('Leave opens on Keep editing, and Escape returns focus to where it was', async ({ page }) => {
    await open(page, 'S542-ui-dialogs', 390);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const opener = page.getByRole('button', { name: 'Leave the Table' });
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('a kept draft opens with focus on Continue', async ({ page }) => {
    await open(page, 'S542-ui-dialogs', 390);
    await reach(page, 'Open with a kept draft');
    await expect(page.getByRole('button', { name: 'Continue' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Review keeps Save off until each card has a pick', async ({ page }) => {
    await open(page, 'S542-ui-review', 390);
    const save = page.getByRole('button', { name: 'Save 6 changes' });
    const cards = page.getByRole('radiogroup');
    await expect(cards).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) {
      await expect(save).toBeDisabled();
      await cards.nth(i).getByRole('radio').first().click();
    }
    await expect(save).toBeEnabled();
  });
});

test.describe('on a phone', () => {
  for (const { name, id, press } of STATES) {
    test(`${name}: every control is at least 44 by 44`, async ({ page }) => {
      await open(page, id, 390);
      await reach(page, press);
      const small = await page.locator('button:visible').evaluateAll((buttons) =>
        buttons
          // The small "Restore" carries its target around it: measured on its own below.
          .filter((button) => !button.classList.contains('v3-dm-restore'))
          .map((button) => ({ words: button.textContent || button.getAttribute('aria-label'), box: button.getBoundingClientRect() }))
          .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
          .map(({ words, box }) => `${words} ${box.width}x${box.height}`),
      );
      expect(small).toEqual([]);
    });
  }

  test('Restore is pressed from 21 pixels around its middle', async ({ page }) => {
    await open(page, 'S542-ui-marks', 390);
    const restore = page.getByRole('button', { name: 'Restore' });
    await restore.scrollIntoViewIfNeeded();
    const box = (await restore.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (const [dx, dy] of [
      [0, -21],
      [0, 21],
      [-21, 0],
      [21, 0],
    ]) {
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.className, [x + dx, y + dy]);
      expect(hit, `at ${dx},${dy}`).toBe('v3-dm-restore');
    }
  });
});

test.describe('contrast is at least 4.5 to 1', () => {
  for (const look of [undefined, 'classic'] as const) {
    for (const { name, id, press } of STATES) {
      test(`${name} in ${look ?? 'Rosemary'}`, async ({ page }) => {
        await open(page, id, 820, { look });
        await reach(page, press);
        // Disabled and busy controls are dimmed on purpose and are exempt.
        const found = await page.evaluate(() => {
          const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
          const light = ([r, g, b]: number[]) => {
            const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
            return 0.2126 * x + 0.7152 * y + 0.0722 * z;
          };
          const groundOf = (element: Element): number[] => {
            for (let node: Element | null = element; node; node = node.parentElement) {
              const colour = rgb(getComputedStyle(node).backgroundColor);
              if (colour.length === 3 || colour[3] === 1) return colour;
            }
            return [255, 255, 255];
          };
          let measured = 0;
          const low: string[] = [];
          for (const element of Array.from(document.querySelectorAll('.v3 *'))) {
            const words = Array.from(element.childNodes)
              .filter((node) => node.nodeType === Node.TEXT_NODE)
              .map((node) => node.textContent?.trim())
              .join('');
            const box = element.getBoundingClientRect();
            if (!words || box.width <= 1 || box.height <= 1) continue;
            if (element.closest('.v3-vh, script, style, nextjs-portal, :disabled, [aria-disabled="true"], [aria-busy="true"]')) continue;
            const [a, b] = [light(rgb(getComputedStyle(element).color)), light(groundOf(element))].sort((p, q) => q - p);
            const ratio = (a + 0.05) / (b + 0.05);
            measured += 1;
            if (ratio < 4.5) low.push(`${words}: ${ratio.toFixed(2)}`);
          }
          return { measured, low };
        });
        expect(found.measured).toBeGreaterThan(3);
        expect(found.low).toEqual([]);
      });
    }
  }
});

test.describe('the marks and the editor foot', () => {
  const style = (page: Page, testId: string, property: string, pseudo?: string, child?: string) =>
    page
      .getByTestId(testId)
      .evaluate(
        (element, [property, pseudo, child]) =>
          getComputedStyle(child ? element.querySelector(child)! : element, pseudo || null).getPropertyValue(property),
        [property, pseudo ?? '', child ?? ''] as const,
      );

  test('draws each mark on the grid', async ({ page }) => {
    await open(page, 'S542-ui-marks', 390);
    for (const cell of ['cell-changed', 'cell-review', 'cell-bad']) {
      expect(await style(page, cell, 'clip-path', '::after'), cell).toContain('polygon');
      expect(await style(page, cell, 'width', '::after'), cell).toBe('10px');
    }
    expect(await style(page, 'cell-review', 'box-shadow', '::before')).toContain('inset');
    expect(await style(page, 'cell-bad', 'box-shadow', '::before')).toContain('inset');
    // The title column stays sticky, with the row's edge on it.
    for (const row of ['row-new', 'row-moved', 'row-deleted']) {
      expect(await style(page, row, 'width', '::before', 'th'), row).toBe('3px');
      expect(await style(page, row, 'position', undefined, 'th'), row).toBe('sticky');
    }
    expect(await style(page, 'row-deleted', 'text-decoration-line', undefined, 'th')).toContain('line-through');
    expect(await style(page, 'card-draft', 'outline-style')).toBe('dashed');
  });

  for (const width of [390, 820] as const) {
    test(`Cancel and Save are ${width < 600 ? 'equal halves' : 'at the right'} at ${width}`, async ({ page }) => {
      await open(page, 'S542-ui-editor', width);
      const panel = page.getByTestId('editor-changed');
      const cancel = (await panel.getByRole('button', { name: 'Cancel' }).boundingBox())!;
      const save = (await panel.getByRole('button', { name: 'Save' }).boundingBox())!;
      const whole = (await panel.boundingBox())!;
      expect(cancel.x).toBeLessThan(save.x);
      expect(whole.x + whole.width - (save.x + save.width)).toBeLessThanOrEqual(20);
      if (width < 600) expect(Math.abs(cancel.width - save.width)).toBeLessThanOrEqual(1);
      else expect(cancel.x - whole.x).toBeGreaterThan(whole.width / 2);
    });
  }
});
