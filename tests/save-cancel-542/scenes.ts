/**
 * The 28 scenes of the stamped pictures over their fixtures (/dev/v3/S542-*), and what tells that each one is
 * on screen.
 */
import { expect, type Page } from 'playwright/test';

/** The window height the pictures have at each width. */
export const HEIGHTS = { 360: 780, 390: 844, 820: 1180, 1440: 900 } as const;

/** 9:47 AM in Manila on the scenes' Sunday. */
const NOW = '2026-12-20T01:47:00Z';

type Shown = (page: Page) => Promise<unknown>;

const barText = (page: Page) => page.locator('.v3-dbar-msg');
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const editorAlert = (page: Page) => page.locator('.v3-ed').getByRole('alert');

export const SCENES: Record<string, Shown> = {
  't-rest': async (page) => {
    await expect(page.getByRole('table', { name: 'Table grid' })).toBeVisible();
    await expect(barText(page)).toHaveText('');
  },
  't-changed': (page) => expect(barText(page)).toContainText('6 changes'),
  't-saving': (page) => expect(barText(page)).toContainText('Saving 6 changes'),
  't-saved': (page) => expect(barText(page)).toHaveText('Saved'),
  't-failed': (page) => expect(barText(page)).toContainText('Could not save'),
  't-partly': (page) => expect(barText(page)).toContainText('1 not saved'),
  't-conflict': async (page) => {
    await expect(barText(page)).toContainText('1 to review');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },
  't-review': (page) => expect(dialog(page, '1 change to review')).toBeVisible(),
  't-leaving': (page) => expect(dialog(page, 'Save 6 changes?')).toBeVisible(),
  't-found': (page) => expect(dialog(page, 'Pick up your unsaved changes?')).toBeVisible(),
  't-offline': (page) => expect(page.locator('.v3-dbar').getByRole('button', { name: 'Save' })).toBeDisabled(),
  't-live': (page) => expect(barText(page)).toContainText('6 changes'),
  't-roles': (page) => expect(page.getByText('Key roles are stored when picked.')).toBeAttached(),
  't-cancelled': (page) => expect(page.locator('.v3-toast')).toContainText('6 changes discarded'),
  't-readonly': async (page) => {
    await expect(page.getByRole('table', { name: 'Runsheet table' })).toBeVisible();
    await expect(page.locator('.v3-dbar')).toHaveCount(0);
  },
  'c-new': (page) => expect(page.getByRole('heading', { name: 'New activity' })).toBeVisible(),
  'c-changed': (page) => expect(page.locator('.v3-ed').getByText('Not saved yet.')).toBeVisible(),
  'c-saving': (page) => expect(page.locator('.v3-ed button[aria-busy="true"], .v3-ed button:has-text("Saving")').first()).toBeVisible(),
  'c-saved': (page) => expect(page.locator('.v3-ws-list').getByText('MC2 and offering')).toBeVisible(),
  'c-failed': (page) => expect(editorAlert(page)).toContainText('Could not save.'),
  'c-partly': (page) => expect(editorAlert(page)).toContainText('Duration is not saved.'),
  'c-conflict': (page) => expect(editorAlert(page)).toContainText('Paolo Reyes saved Duration'),
  'c-leaving': (page) => expect(dialog(page, 'Save changes to MC2?')).toBeVisible(),
  'c-found': (page) => expect(dialog(page, 'Pick up your unsaved changes?')).toBeVisible(),
  'c-live': (page) => expect(page.locator('.v3-ed').getByText('Not saved yet.')).toBeVisible(),
  'c-cancelled': (page) => expect(page.locator('.v3-toast')).toContainText('Changes to MC2 discarded'),
  'c-reorder': async (page) => {
    // The end of the scene: both rows moved, and MC2 selected.
    await expect(page.locator('.v3-ws-list [aria-pressed="true"]')).toContainText('MC2');
    await expect(page.locator('.v3-sync')).toContainText('not saved');
  },
  'c-readonly': (page) => expect(page.locator('.v3-ws-list > li.v3-ws-item').first()).toBeVisible(),
};

/** Waits for anything still coming in: a dialog or toast on its way is pictured smaller than it is. */
export async function settled(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/** Opens a fixture route. Nothing beyond this machine is asked for. */
export async function openFixture(page: Page, id: string, shown: Shown) {
  await page.context().route(
    (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
    (route) => route.abort(),
  );
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto(`/dev/v3/${id}`);
  await shown(page);
  // The dev server's own badge floats over the page and would cover a control.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await settled(page);
}

export const openScene = (page: Page, scene: string) => openFixture(page, `S542-${scene}`, SCENES[scene]);

export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
