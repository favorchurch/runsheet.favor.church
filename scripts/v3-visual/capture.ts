/**
 * Captures every V3 fixture render (Rev5 SPEC section 9, Batch B/BT/BD/N, and Rev6 R6)
 * from /dev/v3/[render] using Playwright, computes pixel diffs and side-by-side images
 * against the design reference renders, and compares Rev5 screens against Rev6 re-renders.
 *
 * Usage (with a local server running V3_FIXTURE_GALLERY=1):
 *   TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-visual/capture.ts --base-url http://127.0.0.1:3100
 */
import { existsSync } from 'fs';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { comparePngBuffers, DimensionMismatchError, type DiffMetrics } from './diff';
import {
  assertReferenceDirsExist,
  buildRenderManifest,
  resolveReferenceDirs,
  type ReferenceDirs,
  type RenderSuite,
  type RenderTarget,
  type RenderViewport,
} from './renders';

export interface CaptureOptions {
  baseUrl: string;
  outDir: string;
  refs: ReferenceDirs;
  suite: RenderSuite | 'all';
  only: Set<string> | null;
  skipPrototypeCompare: boolean;
  threshold: number;
}

export interface RenderCaptureRecord {
  id: string;
  suite: RenderSuite;
  routeId: string | null;
  refFile: string;
  viewport: string;
  status: 'ok' | 'missing-route' | 'missing-reference' | 'error';
  httpStatus: number | null;
  overflowX: number | null;
  pageErrors: string[];
  diffRatio: number | null;
  rev6DiffRatio: number | null;
  meanAbsDiff: number | null;
  sizeMismatch: boolean;
  aliasNote?: string;
  error?: string;
}

export interface PrototypeCompareRecord {
  id: string;
  refFile: string;
  status: 'compared' | 'missing-rev6' | 'error';
  diffRatio: number | null;
  exactDiffPixels: number | null;
  maxChannelDiff: number | null;
  error?: string;
}

export interface VisualRunSummary {
  generatedAt: string;
  baseUrl: string;
  threshold: number;
  captures: RenderCaptureRecord[];
  prototypeRev5VsRev6: PrototypeCompareRecord[];
}

export function parseCaptureArgs(
  argv: string[],
  cwd: string = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): CaptureOptions {
  const opts: CaptureOptions = {
    baseUrl: 'http://127.0.0.1:3000',
    outDir: join(cwd, '.scratch', 'f781f495', 'visual'),
    refs: resolveReferenceDirs(cwd, env),
    suite: 'all',
    only: null,
    skipPrototypeCompare: false,
    threshold: 16,
  };

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eqIdx = raw.indexOf('=');
    const flag = eqIdx === -1 ? raw : raw.slice(0, eqIdx);
    const inline = eqIdx === -1 ? undefined : raw.slice(eqIdx + 1);

    const takeValue = (): string => {
      if (inline !== undefined) {
        if (!inline.trim()) throw new Error(`${flag} requires a non-empty value`);
        return inline;
      }
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${flag}`);
      }
      const next = argv[++i];
      if (!next.trim() || next.startsWith('--')) {
        throw new Error(`${flag} requires a value`);
      }
      return next;
    };

    switch (flag) {
      case '--base-url': {
        const normalized = takeValue().trim().replace(/\/+$/, '');
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(normalized);
        } catch {
          throw new Error(`Invalid --base-url value: ${normalized}`);
        }
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          throw new Error(`Invalid --base-url protocol: ${parsedUrl.protocol}`);
        }
        opts.baseUrl = normalized;
        break;
      }
      case '--out-dir':
        opts.outDir = takeValue();
        break;
      case '--rev5-dir':
        opts.refs.rev5 = takeValue();
        break;
      case '--batch-dir':
        opts.refs.batch = takeValue();
        break;
      case '--rev6-dir':
        opts.refs.rev6 = takeValue();
        break;
      case '--suite': {
        const val = takeValue();
        if (val !== 'rev5' && val !== 'batch' && val !== 'rev6' && val !== 'all') {
          throw new Error(`Invalid --suite value: ${val}`);
        }
        opts.suite = val;
        break;
      }
      case '--only': {
        const items = takeValue()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (items.length === 0) {
          throw new Error('--only requires at least one render id');
        }
        const knownIds = new Set(buildRenderManifest().map((t) => t.id));
        const unknown = items.filter((id) => !knownIds.has(id));
        if (unknown.length > 0) {
          throw new Error(`Unknown render id(s) in --only: ${unknown.join(', ')}`);
        }
        opts.only = new Set(items);
        break;
      }
      case '--skip-prototype-compare':
        if (inline !== undefined) {
          throw new Error('--skip-prototype-compare takes no value');
        }
        opts.skipPrototypeCompare = true;
        break;
      case '--threshold': {
        const rawThreshold = takeValue().trim();
        const parsed = Number(rawThreshold);
        if (!rawThreshold || !Number.isFinite(parsed) || parsed < 0 || parsed > 255) {
          throw new Error(`Invalid --threshold value: ${rawThreshold}`);
        }
        opts.threshold = parsed;
        break;
      }
      default:
        throw new Error(`Unknown argument: ${raw}`);
    }
  }

  return opts;
}

/** Classifies non-2xx responses: any registered route returning >= 400 or null status is an error. */
export function classifyHttpFailure(httpStatus: number | null, routeId: string | null): 'missing-route' | 'error' {
  if (!routeId && (httpStatus === 404 || httpStatus === null)) return 'missing-route';
  return 'error';
}

/** Returns true when a capture failed, missed its reference, had a dimension/aspect mismatch, or raised a pageerror. */
export function isCaptureFailure(record: RenderCaptureRecord): boolean {
  return (
    record.status === 'error' ||
    record.status === 'missing-reference' ||
    record.sizeMismatch ||
    record.pageErrors.length > 0
  );
}

/** Returns exit code 1 when any capture errored, missed its reference or its route (every target is required), had a dimension/aspect mismatch, raised a runtime pageerror, or when a prototype comparison errored. */
export function computeExitCode(
  summary: Pick<VisualRunSummary, 'captures'> & { prototypeRev5VsRev6?: PrototypeCompareRecord[] },
): number {
  const hasPrototypeFailure = summary.prototypeRev5VsRev6?.some((p) => p.status === 'error') ?? false;
  const hasMissingRoute = summary.captures.some((c) => c.status === 'missing-route');
  return summary.captures.some(isCaptureFailure) || hasMissingRoute || hasPrototypeFailure ? 1 : 0;
}

/** Closes all contexts and the browser without letting a single context failure leak the browser process. */
export async function cleanupBrowserResources(
  contexts: Iterable<{ close: () => Promise<void> }>,
  browser: { close: () => Promise<void> },
): Promise<void> {
  await Promise.allSettled([...contexts].map((c) => c.close()));
  await browser.close().catch(() => undefined);
}

function viewportKey(vp: RenderViewport): string {
  return `${vp.width}x${vp.height}@${vp.deviceScaleFactor}x${vp.hasTouch ? ':touch' : ''}`;
}

function refDirForSuite(suite: RenderSuite, refs: ReferenceDirs): string {
  return refs[suite];
}

async function waitForFixtureReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const root = document.querySelector('.v3');
    return Boolean(root && root.children.length > 0);
  }, undefined, { timeout: 15000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  // Allow entrance animations (max 240ms) and async dynamic chunks to settle.
  await page.waitForTimeout(320);
}

function baseRecord(
  target: RenderTarget,
  viewport: string,
  status: RenderCaptureRecord['status'],
  extra: Partial<RenderCaptureRecord> = {},
): RenderCaptureRecord {
  return {
    id: target.id,
    suite: target.suite,
    routeId: target.routeId,
    refFile: target.refFile,
    viewport,
    status,
    httpStatus: null,
    overflowX: null,
    pageErrors: [],
    diffRatio: null,
    rev6DiffRatio: null,
    meanAbsDiff: null,
    sizeMismatch: false,
    aliasNote: target.aliasNote,
    ...extra,
  };
}

async function removeTargetOutputs(outDir: string, id: string): Promise<void> {
  await Promise.all([
    rm(join(outDir, 'actual', `${id}.png`), { force: true }),
    rm(join(outDir, 'diff', `${id}.png`), { force: true }),
    rm(join(outDir, 'side-by-side', `${id}.png`), { force: true }),
  ]);
}

async function removePrototypeOutputs(outDiffDir: string, outSbsDir: string, id: string): Promise<void> {
  await Promise.all([
    rm(join(outDiffDir, `${id}.png`), { force: true }),
    rm(join(outSbsDir, `${id}.png`), { force: true }),
  ]);
}

export async function captureTarget(
  page: Page,
  target: RenderTarget,
  opts: CaptureOptions,
): Promise<RenderCaptureRecord> {
  const vpLabel = `${target.viewport.width}x${target.viewport.height}@${target.viewport.deviceScaleFactor}x`;
  if (!target.routeId) {
    await removeTargetOutputs(opts.outDir, target.id);
    return baseRecord(target, vpLabel, 'missing-route', { aliasNote: 'Not registered in fixtureRegistry' });
  }

  const refPath = join(refDirForSuite(target.suite, opts.refs), target.refFile);
  if (!existsSync(refPath)) {
    await removeTargetOutputs(opts.outDir, target.id);
    return baseRecord(target, vpLabel, 'missing-reference', { error: `Missing reference PNG: ${refPath}` });
  }

  const pageErrors: string[] = [];
  const onError = (err: Error) => pageErrors.push(err.message);
  page.on('pageerror', onError);
  let httpStatus: number | null = null;

  try {
    const url = `${opts.baseUrl}/dev/v3/${encodeURIComponent(target.routeId)}`;
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    httpStatus = response?.status() ?? null;
    if (!httpStatus || httpStatus >= 400) {
      await removeTargetOutputs(opts.outDir, target.id);
      return baseRecord(target, vpLabel, classifyHttpFailure(httpStatus, target.routeId), {
        httpStatus,
        pageErrors,
        error: `HTTP ${httpStatus ?? 'none'}`,
      });
    }

    await waitForFixtureReady(page);
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    const actualPng = await page.screenshot({ type: 'png' });
    const refPng = await readFile(refPath);
    const diff = await comparePngBuffers(actualPng, refPng, { threshold: opts.threshold });

    let rev6DiffRatio: number | null = null;
    if (target.suite === 'rev5') {
      const rev6Path = join(opts.refs.rev6, target.refFile);
      if (existsSync(rev6Path)) {
        try {
          const rev6Ref = await readFile(rev6Path);
          const rev6Diff = await comparePngBuffers(actualPng, rev6Ref, { threshold: opts.threshold });
          rev6DiffRatio = rev6Diff.metrics.diffRatio;
        } catch {
          rev6DiffRatio = null;
        }
      }
    }

    await writeFile(join(opts.outDir, 'actual', `${target.id}.png`), actualPng);
    await writeFile(join(opts.outDir, 'diff', `${target.id}.png`), diff.diffPng);
    await writeFile(join(opts.outDir, 'side-by-side', `${target.id}.png`), diff.sideBySidePng);

    return baseRecord(target, vpLabel, 'ok', {
      httpStatus,
      overflowX,
      pageErrors,
      diffRatio: diff.metrics.diffRatio,
      rev6DiffRatio,
      meanAbsDiff: diff.metrics.meanAbsDiff,
      sizeMismatch: diff.metrics.sizeMismatch,
    });
  } catch (err) {
    await removeTargetOutputs(opts.outDir, target.id);
    return baseRecord(target, vpLabel, 'error', {
      httpStatus,
      pageErrors,
      sizeMismatch: err instanceof DimensionMismatchError,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    page.off('pageerror', onError);
  }
}

export async function comparePrototypes(
  rev5Targets: RenderTarget[],
  opts: CaptureOptions,
): Promise<PrototypeCompareRecord[]> {
  const results: PrototypeCompareRecord[] = [];
  const outDiffDir = join(opts.outDir, 'rev5-vs-rev6', 'diff');
  const outSbsDir = join(opts.outDir, 'rev5-vs-rev6', 'side-by-side');
  await mkdir(outDiffDir, { recursive: true });
  await mkdir(outSbsDir, { recursive: true });

  for (const target of rev5Targets) {
    const rev5Path = join(opts.refs.rev5, target.refFile);
    const rev6Path = join(opts.refs.rev6, target.refFile);
    if (!existsSync(rev5Path) || !existsSync(rev6Path)) {
      await removePrototypeOutputs(outDiffDir, outSbsDir, target.id);
      results.push({
        id: target.id,
        refFile: target.refFile,
        status: 'missing-rev6',
        diffRatio: null,
        exactDiffPixels: null,
        maxChannelDiff: null,
      });
      continue;
    }

    try {
      const [rev5Png, rev6Png] = await Promise.all([readFile(rev5Path), readFile(rev6Path)]);
      const diff = await comparePngBuffers(rev6Png, rev5Png, { threshold: opts.threshold });
      const metrics: DiffMetrics = diff.metrics;
      if (metrics.diffRatio > 0) {
        await writeFile(join(outDiffDir, `${target.id}.png`), diff.diffPng);
        await writeFile(join(outSbsDir, `${target.id}.png`), diff.sideBySidePng);
      } else {
        await removePrototypeOutputs(outDiffDir, outSbsDir, target.id);
      }

      results.push({
        id: target.id,
        refFile: target.refFile,
        status: 'compared',
        diffRatio: metrics.diffRatio,
        exactDiffPixels: metrics.exactDiffPixels,
        maxChannelDiff: metrics.maxChannelDiff,
      });
    } catch (err) {
      await removePrototypeOutputs(outDiffDir, outSbsDir, target.id);
      results.push({
        id: target.id,
        refFile: target.refFile,
        status: 'error',
        diffRatio: null,
        exactDiffPixels: null,
        maxChannelDiff: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return results;
}

export interface BrowserLike {
  newContext(options?: Parameters<import('playwright').Browser['newContext']>[0]): Promise<
    Pick<BrowserContext, 'newPage' | 'clearCookies' | 'close'>
  >;
  close(): Promise<void>;
}

export async function runCapture(
  opts: CaptureOptions,
  deps: { launchBrowser?: () => Promise<BrowserLike> } = {},
): Promise<VisualRunSummary> {
  await mkdir(join(opts.outDir, 'actual'), { recursive: true });
  await mkdir(join(opts.outDir, 'diff'), { recursive: true });
  await mkdir(join(opts.outDir, 'side-by-side'), { recursive: true });

  const allTargets = buildRenderManifest();
  const targets = allTargets.filter((t) => {
    if (opts.suite !== 'all' && t.suite !== opts.suite) return false;
    if (opts.only && !opts.only.has(t.id)) return false;
    return true;
  });

  const shouldComparePrototypes = !opts.skipPrototypeCompare && opts.suite === 'all' && !opts.only;
  const requiredSuites = new Set<RenderSuite>(targets.filter((t) => t.routeId !== null).map((t) => t.suite));
  if (shouldComparePrototypes) {
    requiredSuites.add('rev5');
    requiredSuites.add('rev6');
  }
  assertReferenceDirsExist(opts.refs, [...requiredSuites]);

  const captures: RenderCaptureRecord[] = [];
  const runnableTargets = targets.filter((t) => t.routeId !== null);
  if (runnableTargets.length === 0) {
    for (const target of targets) {
      const vpLabel = `${target.viewport.width}x${target.viewport.height}@${target.viewport.deviceScaleFactor}x`;
      captures.push(baseRecord(target, vpLabel, 'missing-route', { aliasNote: 'Not registered in fixtureRegistry' }));
    }
  } else {
    const browser = await (deps.launchBrowser ? deps.launchBrowser() : chromium.launch({ headless: true }));
    const contexts = new Map<string, Pick<BrowserContext, 'newPage' | 'clearCookies' | 'close'>>();

    try {
      for (const target of targets) {
        if (!target.routeId) {
          const vpLabel = `${target.viewport.width}x${target.viewport.height}@${target.viewport.deviceScaleFactor}x`;
          captures.push(baseRecord(target, vpLabel, 'missing-route', { aliasNote: 'Not registered in fixtureRegistry' }));
          continue;
        }
        const key = viewportKey(target.viewport);
        let context = contexts.get(key);
        if (!context) {
          context = await browser.newContext({
            viewport: { width: target.viewport.width, height: target.viewport.height },
            deviceScaleFactor: target.viewport.deviceScaleFactor,
            hasTouch: target.viewport.hasTouch,
            isMobile: target.viewport.hasTouch && Math.min(target.viewport.width, target.viewport.height) < 800,
          });
          contexts.set(key, context);
        } else {
          await context.clearCookies();
        }

        const page = await context.newPage();
        let record: RenderCaptureRecord;
        try {
          record = await captureTarget(page, target, opts);
        } finally {
          await page.close().catch(() => undefined);
        }
        captures.push(record);
        const pct = record.diffRatio === null ? record.status : `${(record.diffRatio * 100).toFixed(2)}%`;
        console.log(`[${target.suite}] ${target.id} (${record.viewport}) -> ${pct}`);
      }
    } finally {
      await cleanupBrowserResources(contexts.values(), browser);
    }
  }

  const prototypeRev5VsRev6 = shouldComparePrototypes
    ? await comparePrototypes(
        allTargets.filter((t) => t.suite === 'rev5'),
        opts,
      )
    : [];

  const summary: VisualRunSummary = {
    generatedAt: new Date().toISOString(),
    baseUrl: opts.baseUrl,
    threshold: opts.threshold,
    captures,
    prototypeRev5VsRev6,
  };

  await writeFile(join(opts.outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}

async function main(): Promise<void> {
  const opts = parseCaptureArgs(process.argv.slice(2));
  const summary = await runCapture(opts);
  const ok = summary.captures.filter((c) => c.status === 'ok' && !c.sizeMismatch).length;
  const missing = summary.captures.filter((c) => c.status === 'missing-route').length;
  const errors = summary.captures.filter(isCaptureFailure).length;
  console.log(`Done: ${ok} ok, ${missing} missing-route, ${errors} errors. Summary: ${join(opts.outDir, 'summary.json')}`);
  process.exitCode = computeExitCode(summary);
  if (missing > 0) console.error(`FAIL: ${missing} required render target(s) have no /dev/v3 route; register them in src/v3/fixtures/registry.ts.`);
}

const invokedAsCli = /(?:^|[\\/])capture(?:\.(?:ts|js))?$/.test(process.argv[1] || '');
if (invokedAsCli) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
