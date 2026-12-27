import path from 'path';
import { defineConfig } from 'playwright/test';
import base from './playwright.config';

/**
 * The acceptance evidence of issue 542, kept apart from the checks that run on every change. It uses the same
 * servers as playwright.config.ts.
 *
 *   STAMPED=<folder of the stamped pictures> pnpm exec playwright test -c tests/save-cancel-542/evidence.config.ts
 *
 * checks.evidence.ts proves the 21 checks of the design on the built screens, scroll.evidence.ts that no page
 * scrolls sideways, and pictures.evidence.ts writes the built screens into docs/v3/542-save-cancel-build/.
 */
export default defineConfig({
  ...base,
  testMatch: '*.evidence.ts',
  outputDir: path.join(__dirname, '../../.scratch/save-cancel-542/evidence'),
});
