/**
 * Design acceptance for Bulk edit (issue 351, R7): captures every R7 fixture scene at the design's three sizes
 * from the local /dev/v3 gallery, compares the 30 designed scenes to the design's own captures, and reads the
 * Baseline scene for footprint only. tests/bulk-r7/scenes.spec.ts drives it from Playwright;
 * scripts/v3-visual/r7Report.ts (its header has the ts-node command) turns what it wrote into the report and the Office artifacts.
 *
 * The gallery is local only: V3_FIXTURE_GALLERY=1 outside production and off on Vercel (src/v3/fixtures/gallery/guard.ts),
 * so these captures never run against a Vercel deployment.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { join, resolve } from 'path';
import type { Page } from 'playwright';
import sharp from 'sharp';
import { DimensionMismatchError, comparePngBuffers } from './diff';
import { compareFootprint, measureFootprint, type FootprintComparison } from './r7Footprint';
import { R7_ALL_SCENES, R7_FOOTPRINT_SCENE, R7_REFERENCE_DIR, buildR7Targets, r7ReferencePath, type R7Target } from './renders';
import { R7_KNOWN_ROW_DELTAS, R7_SONG_WRAP_PX, r7ToleranceFor } from './r7Tolerances';

/** The design's evidence folder is <r7>/evidence: the rest of the stamped design sits beside it. */
export const R7_DESIGN_DIR = join(R7_REFERENCE_DIR, '..');
/** sha256 of r7/MANIFEST.sha256 at the Gold Stamp (STAMP.md, HANDOFF.md section 1). */
export const R7_STAMPED_MANIFEST_HASH = 'e4e7c86bc1f7f9d1eaea00157f624d349eb0b989c9f086a6fcfead8a179b42a8';

/** A pixel counts as different when a colour channel is off by more than this (the same 16 the other suites use). */
export const R7_THRESHOLD = 16;

/** Widths at and above this show the Bulk edit bar at the window bottom, which the design drew higher (see maskFor). */
export const R7_DESKTOP_MIN_WIDTH = 900;
/** The height of the design's desktop capture (desktop-1440-grid.png), and where its Bulk edit bar sits in it. */
export const R7_DESIGN_HEIGHT = 900;
/** The design's bar top is this far above the bottom of its capture: row 762 of 900 (the top border of the bar). */
export const R7_DESIGN_BAR_PX = 138;

export interface R7Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a capture reads from the page beside its pixels. */
export interface R7Dom {
  /** The table's scroll frame. */
  wrap: R7Rect | null;
  /** The sticky footer's top, or null when the scene has none. */
  footTop: number | null;
  rows: Array<{ title: string; height: number; song: boolean }>;
  columns: string[];
}

export interface R7Capture {
  png: Buffer;
  httpStatus: number | null;
  pageErrors: string[];
  /** Page width past the window: the app never scrolls sideways. */
  overflowX: number;
  dom: R7Dom;
}

/** The scene's own readiness: what its steps leave on the screen when they are done. Everything else is a stable screenshot. */
export const R7_READY: Record<string, string> = {
  'selected-cell': '[data-cell][data-selected]',
  'text-editor': '.v3-bk-grid [data-editing] [contenteditable="true"]',
  duration: '.v3-bk-grid [data-editing] input',
  'table-undo-redo': '.v3-wsbar [aria-label="Undo"]:not([disabled])',
  'cell-menu': '.v3-bk-menu',
  'row-actions': '.v3-bk-menu',
  'delete-confirm': '.v3-bk-confirm',
  'drag-reorder': '.v3-bk-grid [data-drop]',
  'song-search': '.v3-bk-song-pop',
  'attach-link': '.v3-bk-url',
  'link-chip': '.v3-bk-chip',
};

/**
 * What the workspace header must say before a scene is captured: the edit scene's save is done (never caught during "Saving"),
 * and the live service's header has its Live badge (it comes a moment after the table).
 */
const R7_HEADER_READY: Record<string, string> = { 'table-undo-redo': 'Saved', 'live-service': 'Live' };

const STABLE_TRIES = 20;
const STABLE_GAP_MS = 250;

/** Takes screenshots until two in a row are the same: the scenes' steps run on timers. */
async function stableScreenshot(page: Page): Promise<Buffer> {
  let last = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
  for (let i = 0; i < STABLE_TRIES; i++) {
    await page.waitForTimeout(STABLE_GAP_MS);
    const next = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error('The scene never settled: two screenshots ' + STABLE_GAP_MS + 'ms apart kept differing for ' + (STABLE_TRIES * STABLE_GAP_MS) / 1000 + 's');
}

/** Opens a scene's fixture route at the target's size (the page must already have that viewport) and captures it. */
export async function captureR7Target(page: Page, target: R7Target, baseUrl: string): Promise<R7Capture> {
  const pageErrors: string[] = [];
  const onError = (err: Error) => pageErrors.push(err.message);
  page.on('pageerror', onError);
  try {
    const response = await page.goto(baseUrl.replace(/\/+$/, '') + '/dev/v3/' + encodeURIComponent(target.routeId), { waitUntil: 'load', timeout: 120_000 });
    const httpStatus = response?.status() ?? null;
    if (!httpStatus || httpStatus >= 400) throw new Error('HTTP ' + (httpStatus ?? 'none') + ' for /dev/v3/' + target.routeId);
    await page.waitForSelector('.v3-bk', { timeout: 60_000 });
    const ready = R7_READY[target.scene];
    if (ready) await page.waitForSelector(ready, { timeout: 30_000 });
    const header = R7_HEADER_READY[target.scene];
    if (header) {
      await page.waitForFunction(
        ([text, selector]) => (document.querySelector('.v3-ws-top')?.textContent ?? '').includes(text) && !document.querySelector(selector),
        [header, '.v3-cb-s-pending, .v3-bk-pend'] as const,
        { timeout: 30_000 },
      );
    }
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    const png = await stableScreenshot(page);
    const { overflowX, dom } = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) };
      };
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        dom: {
          wrap: rect(document.querySelector('.v3-bk-wrap')),
          footTop: document.querySelector('.v3-bk-foot')?.getBoundingClientRect().top ?? null,
          rows: [...document.querySelectorAll<HTMLElement>('.v3-bk-grid tbody tr[data-row]')].map((tr) => ({
            title: tr.querySelector('textarea')?.value ?? '',
            height: Math.round(tr.getBoundingClientRect().height),
            song: tr.querySelector('.v3-bk-song') !== null,
          })),
          columns: [...document.querySelectorAll('.v3-bk-grid thead th')].map((th) => th.textContent?.trim() ?? ''),
        },
      };
    });
    return { png, httpStatus, pageErrors: [...pageErrors], overflowX, dom };
  } finally {
    page.off('pageerror', onError);
  }
}

/**
 * Issue 360 (745f7d1e, after the design's snapshot cc81e79a) reserved room under the Bulk edit footer at 900px and up so the View
 * and Aa buttons never cover the last row. Issue 502 then ran the frame to the window bottom, so the bar sits there with the buttons
 * 16 px above it. The design drew its bar at R7_DESIGN_HEIGHT - R7_DESIGN_BAR_PX, over an empty band to the bottom of its capture.
 * At 900 and up both images lose the band from the higher of the two bar tops to the bottom of the taller image, across the table
 * frame, so neither bar is compared. The table above is compared as before. The band starts at the higher bar top, so at 900 px
 * tall it also hides the table rows and the View and Aa buttons behind it.
 */
export function maskFor(target: R7Target, dom: R7Dom): R7Rect | null {
  if (target.viewport.width < R7_DESKTOP_MIN_WIDTH || !dom.wrap || dom.footTop === null) return null;
  const top = Math.min(dom.footTop, R7_DESIGN_HEIGHT - R7_DESIGN_BAR_PX);
  const y = Math.max(0, Math.round(top));
  return { x: dom.wrap.x, y, width: dom.wrap.width, height: Math.max(0, Math.max(target.viewport.height, R7_DESIGN_HEIGHT) - y) };
}

async function masked(png: Buffer, rect: R7Rect | null): Promise<Buffer> {
  if (!rect) return png;
  // The band is the build's: on an image of another size it is cut to what that image holds, and the sizes are compared after.
  const meta = await sharp(png).metadata();
  const width = Math.min(rect.width, (meta.width ?? 0) - rect.x);
  const height = Math.min(rect.height, (meta.height ?? 0) - rect.y);
  if (width <= 0 || height <= 0) return png;
  const fill = await sharp({ create: { width, height, channels: 3, background: { r: 255, g: 0, b: 255 } } }).png().toBuffer();
  return sharp(png).composite([{ input: fill, left: rect.x, top: rect.y }]).png().toBuffer();
}

/** Clears the results of an earlier run (scenes, checks, report): a run reports only what it captured. */
export function clearR7Results(outDir: string = R7_OUT_DIR): void {
  for (const name of ['scenes', 'checks', 'report.md', 'summary.json']) rmSync(join(outDir, name), { recursive: true, force: true });
}

/** One difference the design and the build are known to have, with where it comes from. */
export interface R7Note {
  /** Why they differ, in words a reviewer can check. */
  reason: string;
  /** Where to look: a commit, file or owner. */
  source: string;
}

/** The scene's tolerance: the most pixels (share of the frame) allowed to differ, and the reason when it is above the strict default. */
export interface R7Tolerance {
  ratio: number;
  notes: R7Note[];
}

/** Strict: only anti-aliasing noise. A scene above it needs a note that says where the difference comes from. */
export const R7_STRICT_RATIO = 0.001;

export interface R7SceneRecord {
  id: string;
  scene: string;
  size: R7Target['size'];
  viewport: string;
  routeId: string;
  refFile: string;
  /** 'compared' for the 30 designed scenes, 'footprint' for Baseline. */
  kind: 'compared' | 'footprint';
  status: 'ok' | 'error' | 'missing-reference';
  httpStatus: number | null;
  pageErrors: string[];
  overflowX: number | null;
  /** Share of the frame (outside the mask) whose colour differs by more than the threshold, 0 to 1. */
  diffRatio: number | null;
  meanAbsDiff: number | null;
  maxChannelDiff: number | null;
  sizeMismatch: boolean;
  /** The tolerance used and why. */
  tolerance: R7Tolerance | null;
  /** The share of the frame left out of the comparison (footer band, issue 360). */
  maskedShare: number;
  withinTolerance: boolean | null;
  footprint: FootprintComparison | null;
  /** What the page held: rows with their heights, for the report and the footprint cross-check. */
  rows: R7Dom['rows'];
  columns: string[];
  error?: string;
}

export function viewportLabel(target: R7Target): string {
  return target.viewport.width + 'x' + target.viewport.height + '@' + target.viewport.deviceScaleFactor + 'x';
}

export interface CompareOptions {
  referenceDir?: string;
  threshold?: number;
  /** The tolerance a scene is held to at a size; the default is strict. */
  toleranceFor?: (target: R7Target) => R7Tolerance;
}

const strict = (): R7Tolerance => ({ ratio: R7_STRICT_RATIO, notes: [] });

/** Compares a capture with the design's: pixels for the designed scenes, footprint for Baseline. */
export async function compareR7Capture(target: R7Target, capture: R7Capture, options: CompareOptions = {}): Promise<{ record: R7SceneRecord; diffPng: Buffer | null; sideBySidePng: Buffer | null }> {
  const refPath = r7ReferencePath(target, options.referenceDir);
  const base: R7SceneRecord = {
    id: target.id,
    scene: target.scene,
    size: target.size,
    viewport: viewportLabel(target),
    routeId: target.routeId,
    refFile: target.refFile,
    kind: target.scene === R7_FOOTPRINT_SCENE ? 'footprint' : 'compared',
    status: 'ok',
    httpStatus: capture.httpStatus,
    pageErrors: capture.pageErrors,
    overflowX: capture.overflowX,
    diffRatio: null,
    meanAbsDiff: null,
    maxChannelDiff: null,
    sizeMismatch: false,
    tolerance: null,
    maskedShare: 0,
    withinTolerance: null,
    footprint: null,
    rows: capture.dom.rows,
    columns: capture.dom.columns,
  };
  if (!existsSync(refPath)) return { record: { ...base, status: 'missing-reference', error: 'Missing reference PNG: ' + refPath }, diffPng: null, sideBySidePng: null };
  const refPng = readFileSync(refPath);

  if (base.kind === 'footprint') {
    // Rows are read above the footer band at the widths that have one: the same line in both images, as for the pixel comparison.
    const bottom = maskFor(target, capture.dom)?.y;
    const [actual, reference] = await Promise.all([measureFootprint(capture.png, bottom), measureFootprint(refPng, bottom)]);
    const songRows = capture.dom.rows.flatMap((row, index) => (row.song ? [index] : []));
    const footprint = compareFootprint(actual, reference, { songRows, songWrapPx: R7_SONG_WRAP_PX[target.size], knownRowDeltas: R7_KNOWN_ROW_DELTAS[target.size] });
    return { record: { ...base, footprint, withinTolerance: footprint.ok }, diffPng: null, sideBySidePng: null };
  }

  const mask = maskFor(target, capture.dom);
  const tolerance = (options.toleranceFor ?? r7ToleranceFor ?? strict)(target);
  const [actualPng, expectedPng] = await Promise.all([masked(capture.png, mask), masked(refPng, mask)]);
  let diff;
  try {
    diff = await comparePngBuffers(actualPng, expectedPng, { threshold: options.threshold ?? R7_THRESHOLD });
  } catch (error) {
    // A capture that is not the design's shape is a result, not a crash: it fails the scene and says why.
    if (!(error instanceof DimensionMismatchError)) throw error;
    return { record: { ...base, status: 'ok', sizeMismatch: true, tolerance, maskedShare: 0, withinTolerance: false, error: error.message }, diffPng: null, sideBySidePng: null };
  }
  const total = diff.metrics.totalPixels;
  const maskedShare = mask ? (mask.width * mask.height) / total : 0;
  return {
    record: {
      ...base,
      diffRatio: diff.metrics.diffRatio,
      meanAbsDiff: diff.metrics.meanAbsDiff,
      maxChannelDiff: diff.metrics.maxChannelDiff,
      sizeMismatch: diff.metrics.sizeMismatch,
      tolerance,
      maskedShare,
      withinTolerance: !diff.metrics.sizeMismatch && diff.metrics.diffRatio <= tolerance.ratio,
    },
    diffPng: diff.diffPng,
    sideBySidePng: diff.sideBySidePng,
  };
}

/** The 93 targets: every scene at every size. */
export function allR7Targets(): R7Target[] {
  return buildR7Targets(R7_ALL_SCENES);
}

/** Where a run leaves what it captured and compared: <repo>/.scratch/bulk-r7 unless R7_OUT_DIR says otherwise. */
export const R7_OUT_DIR = process.env.R7_OUT_DIR ?? resolve(__dirname, '../..', '.scratch', 'bulk-r7');

/** The scene results (JSON and PNGs) sit under <out>/scenes, one set per size and scene. */
export const r7SceneDir = (outDir: string = R7_OUT_DIR) => join(outDir, 'scenes');

/** <size>-<scene>: the id of a scene at a size, the same as the design's own file names without the prefix. */
export const r7SceneKey = (target: Pick<R7Target, 'size' | 'scene'>) => target.size + '-' + target.scene;

/** Captures one scene at a size, compares it with the design and writes the record and its images under <out>/scenes. */
export async function runR7Scene(page: Page, target: R7Target, baseUrl: string, options: CompareOptions & { outDir?: string } = {}): Promise<R7SceneRecord> {
  const dir = r7SceneDir(options.outDir);
  mkdirSync(dir, { recursive: true });
  const key = r7SceneKey(target);
  await page.setViewportSize({ width: target.viewport.width, height: target.viewport.height });
  let record: R7SceneRecord;
  try {
    const capture = await captureR7Target(page, target, baseUrl);
    const compared = await compareR7Capture(target, capture, options);
    record = compared.record;
    writeFileSync(join(dir, key + '.actual.png'), capture.png);
    if (compared.diffPng) writeFileSync(join(dir, key + '.diff.png'), compared.diffPng);
    if (compared.sideBySidePng) writeFileSync(join(dir, key + '.side.png'), compared.sideBySidePng);
  } catch (error) {
    record = {
      id: target.id,
      scene: target.scene,
      size: target.size,
      viewport: viewportLabel(target),
      routeId: target.routeId,
      refFile: target.refFile,
      kind: target.scene === R7_FOOTPRINT_SCENE ? 'footprint' : 'compared',
      status: 'error',
      httpStatus: null,
      pageErrors: [],
      overflowX: null,
      diffRatio: null,
      meanAbsDiff: null,
      maxChannelDiff: null,
      sizeMismatch: false,
      tolerance: null,
      maskedShare: 0,
      withinTolerance: null,
      footprint: null,
      rows: [],
      columns: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
  writeFileSync(join(dir, key + '.json'), JSON.stringify(record, null, 1));
  return record;
}

/** A scene passes when it rendered, threw nothing, did not scroll sideways, and is within its tolerance (or, for Baseline, its footprint). */
export function r7ScenePasses(record: R7SceneRecord): boolean {
  return record.status === 'ok' && record.pageErrors.length === 0 && (record.overflowX ?? 0) <= 0 && record.withinTolerance === true;
}

/** sha256 of a file as hex, or null when it is not there. */
export function sha256File(path: string): string | null {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
}
