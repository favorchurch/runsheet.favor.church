import { readFileSync } from 'fs';
import path from 'path';
import { expect, test } from 'playwright/test';
import { openScene } from './ready';

/**
 * Takes the pictures kept in docs/v3/255-sections-build/timeline/, at desktop and 390, and the heading rows
 * at 820 too. Skipped unless SECTIONS_SHOTS names the code being pictured:
 *
 *   SECTIONS_SHOTS=after pnpm exec playwright test -c tests/sections-255-timeline/playwright.config.ts pictures --project=chromium
 *
 * 'before' is taken in a checkout of the base commit with only these laid over it: this folder,
 * src/v3/sections/timeline/fixtures.ts, src/v3/live-edit/fixtures/screens.tsx,
 * src/v3/services/fixtures/ServicesFixtures.tsx and src/v3/fixtures/registry.ts, with SECTIONS_SHOTS_DIR
 * naming this checkout's picture folder. Take 'before' first: 'after' then checks that every plain Timeline
 * is the same picture, pixel for pixel.
 */
const phase = process.env.SECTIONS_SHOTS;
const out = process.env.SECTIONS_SHOTS_DIR ?? path.resolve(__dirname, '../../docs/v3/255-sections-build/timeline');

const DESKTOP = ['desktop', 1440, 900] as const;
const PHONE = ['390', 390, 844] as const;
const TABLET = ['820', 820, 1180] as const;

/** Every Timeline and Template scene of R1. */
const SCENES = [
  'S255-timeline',
  'S255-timeline-open',
  'S255-timeline-over',
  'S255-timeline-free',
  'S255-timeline-viewer',
  'S255-timeline-lighting',
  'S255-timeline-reorder',
  'S255-timeline-live',
  'S255-timeline-live-hidden',
  'S255-template',
  'S255-templates',
];
/** The heading rows, read-only and the Lighting view are pictured at 820 too. */
const AT_820 = ['S255-timeline', 'S255-timeline-viewer', 'S255-timeline-lighting'];
/** Runsheets without a heading: today's rows, reading while live, editing, a viewer, a template, Global. */
const PLAIN = ['S255-timeline-before', 'R6-P01', 'R6-P04', 'R6-P12', 'R6-P17', 'R422-global-timeline'];

for (const id of [...SCENES, ...PLAIN]) {
  for (const [size, width, height] of AT_820.includes(id) ? [DESKTOP, PHONE, TABLET] : [DESKTOP, PHONE]) {
    test(`picture ${id} ${size}`, async ({ page, browserName }) => {
      test.skip(!phase || browserName !== 'chromium', 'Pictures are taken on request, in Chromium');
      await page.setViewportSize({ width, height });
      await openScene(page, id);
      // The scene's own opening steps and its springs have run.
      await page.waitForTimeout(1000);
      const name = (when: string) => path.join(out, `${when}-${id}-${size}.png`);
      const shot = await page.screenshot({ path: name(phase!), animations: 'disabled' });
      if (phase === 'after' && PLAIN.includes(id)) expect(shot.equals(readFileSync(name('before')))).toBe(true);
    });
  }
}
