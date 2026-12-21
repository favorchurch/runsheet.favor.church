import { test, expect } from 'playwright/test';
import { R7_ALL_SCENES, R7_SIZES, buildR7Targets } from '../../scripts/v3-visual/renders';
import { r7ScenePasses, runR7Scene, type R7SceneRecord } from '../../scripts/v3-visual/r7';
import { R7_OUT_DIR } from './support';

/**
 * The 31 scenes of the Bulk edit design at 390x844, 820x1180 and 1440x900, captured from the fixture routes
 * (/dev/v3/R7-<scene>) and compared with the design's own captures. The 30 designed scenes are compared as targets, pixel by
 * pixel with the tolerance the report records. Baseline (today's Bulk edit) is read for footprint only (DESIGN W1).
 * Each scene's record and images go to <out>/scenes; scripts/v3-visual/r7Report.ts (the ts-node command is in its header) turns them into the report.
 */
test.describe('Bulk edit R7 scenes', () => {
  for (const size of Object.keys(R7_SIZES) as Array<keyof typeof R7_SIZES>) {
    test(size + ': all 31 scenes', async ({ browser, baseURL }) => {
      const targets = buildR7Targets(R7_ALL_SCENES).filter((target) => target.size === size);
      expect(targets).toHaveLength(31);
      const viewport = R7_SIZES[size].viewport;
      const context = await browser.newContext({ viewport, deviceScaleFactor: viewport.deviceScaleFactor, hasTouch: viewport.hasTouch, isMobile: viewport.hasTouch && viewport.width < 600 });
      context.setDefaultTimeout(30_000);
      const page = await context.newPage();
      const records: R7SceneRecord[] = [];
      for (const target of targets) {
        const record = await runR7Scene(page, target, baseURL!, { outDir: R7_OUT_DIR });
        records.push(record);
        expect.soft(r7ScenePasses(record), target.scene + ' at ' + size + ' ' + JSON.stringify({ status: record.status, error: record.error, diffRatio: record.diffRatio, tolerance: record.tolerance?.ratio, pageErrors: record.pageErrors, overflowX: record.overflowX, footprint: record.footprint?.problems })).toBe(true);
      }
      await context.close();
      expect(records).toHaveLength(31);
    });
  }
});
