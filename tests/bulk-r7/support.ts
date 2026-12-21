import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { expect, type Browser, type Page } from 'playwright/test';
import { R7_OUT_DIR } from '../../scripts/v3-visual/r7';
import { R7_CHECK_SECTIONS, type R7CheckSection } from './labels';

/** Where the checks leave their results for the report (R7_OUT_DIR, <repo>/.scratch/bulk-r7 by default): <out>/checks/<section>.json. */
export { R7_OUT_DIR };

/** The design's Studio opened a scene with ?state=<name>; the build serves each scene on its own fixture route. */
const SCENE_ROUTE = { Grid: 'R7-grid', Viewer: 'R7-viewer' } as const;
export type R7Scene = keyof typeof SCENE_ROUTE;

export interface CheckResult {
  section: R7CheckSection;
  label: string;
  pass: boolean;
  note?: unknown;
}


/** One page error list per page, as the design's checks keep them. */
export interface CheckPage extends Page {
  errors: string[];
}

/**
 * Opens a scene on its fixture route at a size: a fresh browser context (the checks never share state), the table up,
 * and 600ms for the scene's own steps to settle, as the design's open() did.
 */
export async function open(browser: Browser, scene: R7Scene, width = 1440, height = 900, touch = false): Promise<CheckPage> {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch && width < 600,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  // Actions have no timeout in Playwright Test by default: a selector that never shows would wait out the whole test.
  context.setDefaultTimeout(15_000);
  const page = (await context.newPage()) as CheckPage;
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(String(error).slice(0, 200)));
  await page.goto('/dev/v3/' + SCENE_ROUTE[scene], { waitUntil: 'load', timeout: 120_000 });
  await page.waitForSelector('.v3-bk-grid');
  await page.waitForTimeout(600);
  return page;
}

/**
 * The design's ok(label, pass, note): records the result and fails the test when it did not pass, without stopping the
 * section, so one run lists every check that failed (a soft expectation).
 */
export function recorder(section: R7CheckSection) {
  const results: CheckResult[] = [];
  return {
    check(label: string, pass: boolean, note?: unknown) {
      const result: CheckResult = { section, label, pass: Boolean(pass), ...(note !== undefined ? { note } : {}) };
      results.push(result);
      writeSection(section, results);
      expect.soft(result.pass, label + (note !== undefined ? ' | ' + JSON.stringify(note) : '')).toBe(true);
    },
    /** The section recorded exactly the labels the design's script recorded, in order. */
    assertComplete() {
      expect(results.map((r) => r.label)).toEqual([...R7_CHECK_SECTIONS[section]]);
    },
    results,
  };
}

/**
 * Each section's results go to <out>/checks/<section>.json as they are recorded: a failed test restarts the worker, so
 * one file per section keeps the earlier sections' results. report (scripts/v3-visual/r7.ts) reads them all.
 */
function writeSection(section: R7CheckSection, results: CheckResult[]) {
  const dir = path.join(R7_OUT_DIR, 'checks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, section + '.json'), JSON.stringify(results, null, 1));
}

/** The design's cell address, data-at="row:col", is data-cell in the build. */
export const cell = (row: number, col: number) => `[data-cell="${row}:${col}"]`;

/**
 * The text of a cell as a person reads it: the cell's innerText without its screen-reader-only status ("Saving", "Failed to save"),
 * which innerText includes and the design's table had no such text to include.
 */
export const text = (page: Page, row: number, col: number) =>
  page.evaluate((selector) => {
    const clone = document.querySelector(selector)?.cloneNode(true) as HTMLElement | undefined;
    if (!clone) return '';
    clone.querySelectorAll('.v3-vh').forEach((el) => el.remove());
    Object.assign(clone.style, { position: 'fixed', left: '-9999px', top: '0', width: '400px' });
    document.body.appendChild(clone);
    const read = clone.innerText;
    clone.remove();
    return read;
  }, cell(row, col));

/** What a Duration cell shows: the value its input holds and the unit beside it. */
export const durationText = (page: Page, row: number) =>
  page.evaluate((selector) => {
    const td = document.querySelector(selector);
    return ((td?.querySelector('input') as HTMLInputElement | null)?.value ?? '') + ' ' + (td?.querySelector('.tc-unit')?.textContent ?? '');
  }, cell(row, 1));

/** The title field of an activity's Activity cell. */
export const title = (page: Page, row: number) =>
  page.evaluate((selector) => (document.querySelector(selector + ' textarea') as HTMLTextAreaElement | null)?.value ?? '', cell(row, 0));

/** The selected or open cell as "row:col:selected" or "row:col:editing" (data-at and data-active in the design). */
export const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-cell][data-selected], [data-cell][data-editing]');
    return el ? el.getAttribute('data-cell') + ':' + (el.hasAttribute('data-editing') ? 'editing' : 'selected') : null;
  });

/** Activity rows of the table (the design counted tbody tr). */
export const rowCount = (page: Page) => page.locator('.v3-bk-grid tbody tr[data-row]').count();
