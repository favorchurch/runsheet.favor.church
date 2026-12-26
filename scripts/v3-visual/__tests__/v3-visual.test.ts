import { describe, expect, it, jest } from '@jest/globals';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Page } from 'playwright';
import sharp from 'sharp';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import {
  captureTarget,
  classifyHttpFailure,
  cleanupBrowserResources,
  comparePrototypes,
  computeExitCode,
  parseCaptureArgs,
  runCapture,
  type BrowserLike,
  type RenderCaptureRecord,
  type VisualRunSummary,
} from '../capture';
import { comparePngBuffers } from '../diff';
import {
  assertReferenceDirsExist,
  buildRenderManifest,
  renderIdFromFilename,
  resolveReferenceDirs,
  viewportForRenderId,
  type RenderTarget,
} from '../renders';
import {
  escapeXml,
  packOfficeArtifacts,
  parseArtifactArgs,
} from '../artifacts';
import { generateRenderParityMarkdown, noteForCapture } from '../report';

async function solidPng(width: number, height: number, rgb: [number, number, number]): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 255 },
    },
  })
    .png()
    .toBuffer();
}

describe('v3-visual render manifest and directory resolution', () => {
  const manifest = buildRenderManifest();

  it('includes all 83 rev5 (D11 compare page removed, issue 330; reconcile sheets M25 to M28 removed, issue 542), 28 batch/wordmark, and 76 rev6 R6 render targets without duplicates', () => {
    const rev5 = manifest.filter((t) => t.suite === 'rev5');
    const batch = manifest.filter((t) => t.suite === 'batch');
    const rev6 = manifest.filter((t) => t.suite === 'rev6');

    expect(rev5).toHaveLength(83);
    expect(batch).toHaveLength(28);
    expect(rev6).toHaveLength(76);
    expect(manifest).toHaveLength(187);

    const ids = manifest.map((t) => t.id);
    expect(new Set(ids).size).toBe(manifest.length);

    const registeredKeys = new Set(Object.keys(fixtureRegistry));
    expect(manifest.filter((t) => t.routeId === null).map((t) => t.id)).toEqual([]);
    const missingFromRegistry = manifest.filter((t) => !t.routeId || !registeredKeys.has(t.routeId));
    expect(missingFromRegistry).toEqual([]);
  });

  it('assigns the reference viewport per render id and rejects unknown render ids', () => {
    expect(viewportForRenderId('M01')).toEqual({ width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true });
    expect(viewportForRenderId('S01')).toEqual({ width: 320, height: 640, deviceScaleFactor: 2, hasTouch: true });
    expect(viewportForRenderId('B14')).toEqual({ width: 320, height: 640, deviceScaleFactor: 2, hasTouch: true });
    expect(viewportForRenderId('T01')).toEqual({ width: 768, height: 1024, deviceScaleFactor: 1, hasTouch: true });
    expect(viewportForRenderId('BT01')).toEqual({ width: 768, height: 1024, deviceScaleFactor: 1, hasTouch: true });
    expect(viewportForRenderId('T03')).toEqual({ width: 1024, height: 768, deviceScaleFactor: 1, hasTouch: false });
    expect(viewportForRenderId('N02')).toEqual({ width: 1024, height: 768, deviceScaleFactor: 1, hasTouch: false });
    expect(viewportForRenderId('D01')).toEqual({ width: 1440, height: 900, deviceScaleFactor: 1, hasTouch: false });
    expect(viewportForRenderId('BD03')).toEqual({ width: 1440, height: 900, deviceScaleFactor: 1, hasTouch: false });
    expect(viewportForRenderId('R6-G19')).toEqual({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true });
    expect(viewportForRenderId('R6-G20')).toEqual({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true });
    expect(() => viewportForRenderId('Z99')).toThrow(/Unknown render id viewport mapping/);
  });

  it('extracts render ids cleanly and rejects malformed filenames', () => {
    expect(renderIdFromFilename('R6-P01-running-read-first.png')).toBe('R6-P01');
    expect(renderIdFromFilename('BT01-768-all-sessions.png')).toBe('BT01');
    expect(() => renderIdFromFilename('unknown.png')).toThrow(/Unrecognized render filename/);
  });

  it('resolves reference directories from env or repo-local .scratch and fails fast when missing', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'v3-visual-refs-'));
    try {
      const localRev5 = join(tmp, '.scratch', 'runsheet-v3-design', 'prototype', 'renders');
      mkdirSync(localRev5, { recursive: true });

      const resolved = resolveReferenceDirs(tmp, { V3_VISUAL_BATCH_DIR: '/custom/batch' });
      expect(resolved.rev5).toBe(localRev5);
      expect(resolved.batch).toBe('/custom/batch');

      expect(() => assertReferenceDirsExist(resolved, ['rev5'])).not.toThrow();
      expect(() => assertReferenceDirsExist(resolved, ['batch'])).toThrow(/Reference directory for suite "batch" does not exist/);

      const missingDefaults = {
        rev5: join(tmp, 'no-default-rev5'),
        batch: join(tmp, 'no-default-batch'),
        rev6: join(tmp, 'no-default-rev6'),
      };
      const localOnly = resolveReferenceDirs(tmp, {}, missingDefaults);
      expect(localOnly.batch).toBe(join(tmp, '.scratch', 'runsheet-v3-batch-design', 'prototype', 'renders'));
      expect(localOnly.rev6).toBe(join(tmp, '.scratch', 'runsheet-v3-rev6-design', 'prototype', 'renders'));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('v3-visual CLI parsing, exit codes, and browser cleanup', () => {
  it('parses valid CLI flags including inline --flag=value and directory overrides', () => {
    const opts = parseCaptureArgs(
      [
        '--base-url',
        'http://127.0.0.1:4100/',
        '--suite=batch',
        '--only',
        'B01, N01',
        '--threshold',
        '0',
        '--rev5-dir',
        '/custom/rev5',
        '--batch-dir=/custom/batch',
        '--rev6-dir',
        '/custom/rev6',
        '--skip-prototype-compare',
      ],
      '/tmp/work',
      {},
    );
    expect(opts.baseUrl).toBe('http://127.0.0.1:4100');
    expect(opts.suite).toBe('batch');
    expect([...(opts.only ?? [])]).toEqual(['B01', 'N01']);
    expect(opts.threshold).toBe(0);
    expect(opts.refs).toEqual({ rev5: '/custom/rev5', batch: '/custom/batch', rev6: '/custom/rev6' });
    expect(opts.skipPrototypeCompare).toBe(true);
    expect(opts.outDir).toBe('/tmp/work/.scratch/f781f495/visual');
    expect(parseCaptureArgs(['--base-url', ' http://127.0.0.1:4100/ '], '/tmp/work', {}).baseUrl).toBe(
      'http://127.0.0.1:4100',
    );
    expect(parseCaptureArgs(['--threshold', '255'], '/tmp/work', {}).threshold).toBe(255);
  });

  it('rejects unknown flags, invalid URLs, unknown --only ids, missing values, invalid --suite, and bad --threshold', () => {
    expect(() => parseCaptureArgs(['--unknown'])).toThrow(/Unknown argument/);
    expect(() => parseCaptureArgs(['--base-url='])).toThrow(/requires a non-empty value/);
    expect(() => parseCaptureArgs(['--base-url', '--suite', 'batch'])).toThrow(/requires a value/);
    expect(() => parseCaptureArgs(['--base-url', '/'])).toThrow(/Invalid --base-url/);
    expect(() => parseCaptureArgs(['--base-url', 'ftp://localhost:3000'])).toThrow(/Invalid --base-url protocol/);
    expect(() => parseCaptureArgs(['--only', 'M01,M999'])).toThrow(/Unknown render id\(s\) in --only: M999/);
    expect(() => parseCaptureArgs(['--threshold'])).toThrow(/Missing value for --threshold/);
    expect(() => parseCaptureArgs(['--threshold', '   '])).toThrow(/requires a value/);
    expect(() => parseCaptureArgs(['--threshold', '-1'])).toThrow(/Invalid --threshold/);
    expect(() => parseCaptureArgs(['--threshold', 'abc'])).toThrow(/Invalid --threshold/);
    expect(() => parseCaptureArgs(['--threshold', '999'])).toThrow(/Invalid --threshold/);
    expect(() => parseCaptureArgs(['--suite', 'invalid'])).toThrow(/Invalid --suite/);
    expect(() => parseCaptureArgs(['--only', ' , '])).toThrow(/--only requires at least one/);
    expect(() => parseCaptureArgs(['--skip-prototype-compare=yes'])).toThrow(/takes no value/);
  });

  it('classifies registered route HTTP failures as errors and exits 1 on error, missing-reference, or pageErrors', () => {
    expect(classifyHttpFailure(404, null)).toBe('missing-route');
    expect(classifyHttpFailure(404, 'M01')).toBe('error');
    expect(classifyHttpFailure(500, 'M01')).toBe('error');
    expect(classifyHttpFailure(null, 'M01')).toBe('error');

    const okRecord: RenderCaptureRecord = {
      id: 'M01',
      suite: 'rev5',
      routeId: 'M01',
      refFile: 'M01-home-volunteer.png',
      viewport: '390x844@2x',
      status: 'ok',
      httpStatus: 200,
      overflowX: 0,
      pageErrors: [],
      diffRatio: 0.05,
      rev6DiffRatio: 0.05,
      meanAbsDiff: 0.01,
      sizeMismatch: false,
    };

    expect(computeExitCode({ captures: [okRecord] })).toBe(0);
    expect(computeExitCode({ captures: [{ ...okRecord, status: 'missing-route', routeId: null, diffRatio: null }] })).toBe(1);
    expect(computeExitCode({ captures: [okRecord, { ...okRecord, id: 'D17', status: 'missing-route', routeId: null, diffRatio: null }] })).toBe(1);
    expect(computeExitCode({ captures: [{ ...okRecord, status: 'error' }] })).toBe(1);
    expect(computeExitCode({ captures: [{ ...okRecord, status: 'missing-reference' }] })).toBe(1);
    expect(computeExitCode({ captures: [{ ...okRecord, sizeMismatch: true }] })).toBe(1);
    expect(computeExitCode({ captures: [{ ...okRecord, pageErrors: ['ReferenceError: x'] }] })).toBe(1);
  });

  it('always closes the browser even if a context.close() rejects', async () => {
    const closeRejecting = jest.fn(async () => {
      throw new Error('context already dead');
    });
    const closeOk = jest.fn(async () => undefined);
    const browserClose = jest.fn(async () => undefined);

    await cleanupBrowserResources([{ close: closeRejecting }, { close: closeOk }], { close: browserClose });
    expect(closeRejecting).toHaveBeenCalledTimes(1);
    expect(closeOk).toHaveBeenCalledTimes(1);
    expect(browserClose).toHaveBeenCalledTimes(1);
  });
});

async function quadrantPng(scale: number, bottomRight: [number, number, number] = [20, 40, 220]): Promise<Buffer> {
  const w = 10 * scale;
  const h = 5 * scale;
  return sharp({
    create: { width: w * 2, height: h * 2, channels: 4, background: { r: 220, g: 30, b: 30, alpha: 255 } },
  })
    .composite([
      { input: await solidPng(w, h, [20, 200, 40]), left: w, top: 0 },
      { input: await solidPng(w, h, [240, 220, 20]), left: 0, top: h },
      { input: await solidPng(w, h, bottomRight), left: w, top: h },
    ])
    .png()
    .toBuffer();
}

function makeMockPage(opts: {
  status?: number | null;
  screenshotPng?: Buffer;
  overflowX?: number;
  gotoError?: Error;
  waitError?: Error;
  emitPageError?: string;
}): { page: Page; listeners: Set<(err: Error) => void>; gotoMock: jest.Mock } {
  const listeners = new Set<(err: Error) => void>();
  const gotoMock = jest.fn(async () => {
    if (opts.emitPageError) {
      for (const fn of listeners) fn(new Error(opts.emitPageError));
    }
    if (opts.gotoError) throw opts.gotoError;
    return opts.status === null ? null : { status: () => opts.status };
  });

  const page = {
    on: jest.fn((event: string, fn: (err: Error) => void) => {
      if (event === 'pageerror') listeners.add(fn);
    }),
    off: jest.fn((event: string, fn: (err: Error) => void) => {
      if (event === 'pageerror') listeners.delete(fn);
    }),
    goto: gotoMock,
    waitForFunction: jest.fn(async () => {
      if (opts.waitError) throw opts.waitError;
    }),
    evaluate: jest.fn(async () => opts.overflowX ?? 0),
    waitForTimeout: jest.fn(async () => undefined),
    addStyleTag: jest.fn(async () => undefined),
    screenshot: jest.fn(async () => opts.screenshotPng ?? Buffer.alloc(0)),
  } as unknown as Page;

  return { page, listeners, gotoMock };
}

describe('v3-visual captureTarget, comparePrototypes, and runCapture', () => {
  it('captures a target, writes outputs, compares rev6 when present, handles HTTP/missing/error cases, and cleans up listeners', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'v3-visual-capture-'));
    try {
      const refs = {
        rev5: join(tmp, 'rev5'),
        batch: join(tmp, 'batch'),
        rev6: join(tmp, 'rev6'),
      };
      const outDir = join(tmp, 'out');
      mkdirSync(refs.rev5, { recursive: true });
      mkdirSync(refs.batch, { recursive: true });
      mkdirSync(refs.rev6, { recursive: true });
      mkdirSync(join(outDir, 'actual'), { recursive: true });
      mkdirSync(join(outDir, 'diff'), { recursive: true });
      mkdirSync(join(outDir, 'side-by-side'), { recursive: true });

      const refPng = await solidPng(10, 10, [10, 20, 30]);
      const actPng = await solidPng(10, 10, [10, 20, 30]);
      const rev6DiffPng = await solidPng(10, 10, [200, 200, 200]);
      writeFileSync(join(refs.rev5, 'M01-home-volunteer.png'), refPng);
      writeFileSync(join(refs.rev6, 'M01-home-volunteer.png'), rev6DiffPng);

      const opts = parseCaptureArgs(['--base-url', 'http://127.0.0.1:3100', '--out-dir', outDir], tmp, {});
      opts.refs = refs;

      const target: RenderTarget = {
        id: 'M01',
        suite: 'rev5',
        refFile: 'M01-home-volunteer.png',
        routeId: 'M01',
        viewport: { width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true },
      };

      const missingRoute = await captureTarget(makeMockPage({}).page, { ...target, id: 'D17', routeId: null }, opts);
      expect(missingRoute.status).toBe('missing-route');

      const missingRef = await captureTarget(
        makeMockPage({}).page,
        { ...target, refFile: 'does-not-exist.png' },
        opts,
      );
      expect(missingRef.status).toBe('missing-reference');

      const http404 = makeMockPage({ status: 404 });
      const res404 = await captureTarget(http404.page, target, opts);
      expect(res404.status).toBe('error');
      expect(res404.httpStatus).toBe(404);
      expect(http404.listeners.size).toBe(0);

      const thrown = makeMockPage({ gotoError: new Error('net::ERR_CONNECTION_REFUSED'), emitPageError: 'boom' });
      const resErr = await captureTarget(thrown.page, target, opts);
      expect(resErr.status).toBe('error');
      expect(resErr.httpStatus).toBeNull();
      expect(resErr.pageErrors).toEqual(['boom']);
      expect(thrown.listeners.size).toBe(0);

      const waitErrMock = makeMockPage({ status: 200, waitError: new Error('Timeout 15000ms') });
      const waitErr = await captureTarget(waitErrMock.page, target, opts);
      expect(waitErr.status).toBe('error');
      expect(waitErr.httpStatus).toBe(200);
      expect(waitErr.error).toContain('Timeout');
      expect(waitErrMock.listeners.size).toBe(0);

      const okMock = makeMockPage({ status: 200, screenshotPng: actPng, overflowX: 4, emitPageError: 'hydration warn' });
      const okRes = await captureTarget(okMock.page, target, opts);
      expect(okMock.gotoMock).toHaveBeenCalledWith('http://127.0.0.1:3100/dev/v3/M01', {
        waitUntil: 'networkidle',
        timeout: 30000,
      });
      expect((okMock.page.addStyleTag as jest.Mock)).toHaveBeenCalledWith({
        content: 'nextjs-portal { display: none !important; }',
      });
      expect(okRes.status).toBe('ok');
      expect(okRes.diffRatio).toBe(0);
      expect(okRes.rev6DiffRatio).toBe(1);
      expect(okRes.overflowX).toBe(4);
      expect(okRes.pageErrors).toEqual(['hydration warn']);
      expect(okMock.listeners.size).toBe(0);
      expect(existsSync(join(outDir, 'actual', 'M01.png'))).toBe(true);
      expect(existsSync(join(outDir, 'diff', 'M01.png'))).toBe(true);
      expect(existsSync(join(outDir, 'side-by-side', 'M01.png'))).toBe(true);

      const noRev6Target: RenderTarget = { ...target, id: 'D16', refFile: 'D16-missing.png', routeId: 'D16' };
      writeFileSync(join(refs.rev5, 'D16-missing.png'), refPng);
      const noRev6Res = await captureTarget(makeMockPage({ status: 200, screenshotPng: actPng }).page, noRev6Target, opts);
      expect(noRev6Res.status).toBe('ok');
      expect(noRev6Res.rev6DiffRatio).toBeNull();

      const mismatchedPng = await solidPng(20, 10, [10, 20, 30]);
      const mismatchTarget: RenderTarget = { ...target, id: 'M02', refFile: 'M01-home-volunteer.png', routeId: 'M02' };
      writeFileSync(join(outDir, 'actual', 'M02.png'), actPng);
      writeFileSync(join(outDir, 'diff', 'M02.png'), actPng);
      writeFileSync(join(outDir, 'side-by-side', 'M02.png'), actPng);
      const mismatchCapture = await captureTarget(
        makeMockPage({ status: 200, screenshotPng: mismatchedPng }).page,
        mismatchTarget,
        opts,
      );
      expect(mismatchCapture.status).toBe('error');
      expect(mismatchCapture.sizeMismatch).toBe(true);
      expect(mismatchCapture.diffRatio).toBeNull();
      expect(mismatchCapture.error).toMatch(/Incompatible image dimensions/);
      expect(existsSync(join(outDir, 'actual', 'M02.png'))).toBe(false);
      expect(existsSync(join(outDir, 'diff', 'M02.png'))).toBe(false);
      expect(existsSync(join(outDir, 'side-by-side', 'M02.png'))).toBe(false);
      expect(computeExitCode({ captures: [mismatchCapture] })).toBe(1);

      // Secondary rev6Ref dimension mismatch must not invalidate a valid rev5 capture
      const badRev6Target: RenderTarget = { ...target, id: 'M03', refFile: 'M03-bad-rev6.png', routeId: 'M03' };
      writeFileSync(join(refs.rev5, 'M03-bad-rev6.png'), refPng);
      writeFileSync(join(refs.rev6, 'M03-bad-rev6.png'), mismatchedPng);
      const badRev6Res = await captureTarget(makeMockPage({ status: 200, screenshotPng: actPng }).page, badRev6Target, opts);
      expect(badRev6Res.status).toBe('ok');
      expect(badRev6Res.sizeMismatch).toBe(false);
      expect(badRev6Res.diffRatio).toBe(0);
      expect(badRev6Res.rev6DiffRatio).toBeNull();

      mkdirSync(join(outDir, 'rev5-vs-rev6', 'diff'), { recursive: true });
      mkdirSync(join(outDir, 'rev5-vs-rev6', 'side-by-side'), { recursive: true });
      writeFileSync(join(outDir, 'rev5-vs-rev6', 'diff', 'D01.png'), Buffer.from('stale'));
      writeFileSync(join(outDir, 'rev5-vs-rev6', 'side-by-side', 'D01.png'), Buffer.from('stale'));
      writeFileSync(join(outDir, 'rev5-vs-rev6', 'diff', 'D16.png'), Buffer.from('stale'));
      writeFileSync(join(outDir, 'rev5-vs-rev6', 'side-by-side', 'D16.png'), Buffer.from('stale'));

      writeFileSync(join(refs.rev5, 'D01-home.png'), refPng);
      writeFileSync(join(refs.rev6, 'D01-home.png'), refPng);
      writeFileSync(join(refs.rev5, 'D02-mismatch.png'), refPng);
      writeFileSync(join(refs.rev6, 'D02-mismatch.png'), mismatchedPng);
      const protoResults = await comparePrototypes(
        [
          { ...target, id: 'D01', refFile: 'D01-home.png' },
          { ...target, id: 'M01', refFile: 'M01-home-volunteer.png' },
          { ...target, id: 'D02', refFile: 'D02-mismatch.png' },
          { ...target, id: 'D16', refFile: 'D16-missing.png' },
        ],
        opts,
      );
      expect(protoResults.map((r) => [r.id, r.status, r.diffRatio])).toEqual([
        ['D01', 'compared', 0],
        ['M01', 'compared', 1],
        ['D02', 'error', null],
        ['D16', 'missing-rev6', null],
      ]);
      expect(protoResults[2].error).toMatch(/Incompatible image dimensions/);
      expect(existsSync(join(outDir, 'rev5-vs-rev6', 'diff', 'D01.png'))).toBe(false);
      expect(existsSync(join(outDir, 'rev5-vs-rev6', 'side-by-side', 'D01.png'))).toBe(false);
      expect(existsSync(join(outDir, 'rev5-vs-rev6', 'diff', 'D16.png'))).toBe(false);
      expect(existsSync(join(outDir, 'rev5-vs-rev6', 'diff', 'M01.png'))).toBe(true);
      expect(computeExitCode({ captures: [okRes], prototypeRev5VsRev6: protoResults })).toBe(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('runCapture sets isMobile on touch landscape, clears cookies on shared contexts, writes summary.json, and closes browser', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'v3-visual-run-'));
    try {
      const refs = {
        rev5: join(tmp, 'rev5'),
        batch: join(tmp, 'batch'),
        rev6: join(tmp, 'rev6'),
      };
      const outDir = join(tmp, 'out');
      mkdirSync(refs.rev5, { recursive: true });
      mkdirSync(refs.batch, { recursive: true });
      mkdirSync(refs.rev6, { recursive: true });

      const png = await solidPng(10, 10, [30, 40, 50]);
      writeFileSync(join(refs.rev6, 'R6-G19-landscape-bulk.png'), png);
      writeFileSync(join(refs.rev6, 'R6-G20-landscape-bulk-keyboard.png'), png);

      const opts = parseCaptureArgs(
        ['--out-dir', outDir, '--only', 'R6-G19,R6-G20', '--skip-prototype-compare'],
        tmp,
        {},
      );
      opts.refs = refs;

      const contextOptions: Array<Record<string, unknown>> = [];
      const clearCookies = jest.fn(async () => undefined);
      const contextClose = jest.fn(async () => undefined);
      const browserClose = jest.fn(async () => undefined);
      const pageClose = jest.fn(async () => undefined);

      const mockBrowser: BrowserLike = {
        newContext: jest.fn(async (ctxOpts?: Record<string, unknown>) => {
          if (ctxOpts) contextOptions.push(ctxOpts);
          return {
            newPage: jest.fn(async () => {
              const { page } = makeMockPage({ status: 200, screenshotPng: png });
              (page as unknown as { close: () => Promise<void> }).close = pageClose;
              return page;
            }),
            clearCookies,
            close: contextClose,
          };
        }),
        close: browserClose,
      };

      const summary = await runCapture(opts, { launchBrowser: async () => mockBrowser });
      expect(contextOptions).toEqual([
        { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
      ]);
      expect(clearCookies).toHaveBeenCalledTimes(1);
      expect(pageClose).toHaveBeenCalledTimes(2);
      expect(contextClose).toHaveBeenCalledTimes(1);
      expect(browserClose).toHaveBeenCalledTimes(1);
      expect(summary.captures).toHaveLength(2);
      expect(summary.prototypeRev5VsRev6).toEqual([]);

      const written = JSON.parse(readFileSync(join(outDir, 'summary.json'), 'utf8')) as VisualRunSummary;
      expect(written.captures.map((c) => c.id)).toEqual(['R6-G19', 'R6-G20']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('runCapture skips rev5/rev6 dirs on --suite batch, skips launching browser when 0 targets match, and closes browser on context error', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'v3-visual-suite-'));
    try {
      const batchDir = join(tmp, 'batch');
      const outDir = join(tmp, 'out');
      mkdirSync(batchDir, { recursive: true });
      const png = await solidPng(10, 10, [30, 40, 50]);
      writeFileSync(join(batchDir, 'B01-create-for-options.png'), png);

      const missingRev5 = join(tmp, 'missing-rev5');
      const missingRev6 = join(tmp, 'missing-rev6');

      const batchOpts = parseCaptureArgs(['--out-dir', outDir, '--suite', 'batch', '--only', 'B01'], tmp, {});
      batchOpts.refs = { rev5: missingRev5, batch: batchDir, rev6: missingRev6 };

      const browserCloseOk = jest.fn(async () => undefined);
      const batchBrowser: BrowserLike = {
        newContext: jest.fn(async () => ({
          newPage: jest.fn(async () => ({ ...makeMockPage({ status: 200, screenshotPng: png }).page, close: jest.fn(async () => undefined) })),
          clearCookies: jest.fn(async () => undefined),
          close: jest.fn(async () => undefined),
        })),
        close: browserCloseOk,
      };
      const batchSummary = await runCapture(batchOpts, { launchBrowser: async () => batchBrowser });
      expect(batchSummary.captures.map((c) => [c.id, c.status])).toEqual([['B01', 'ok']]);
      expect(batchSummary.prototypeRev5VsRev6).toEqual([]);
      expect(browserCloseOk).toHaveBeenCalledTimes(1);

      const emptyOpts = parseCaptureArgs(['--out-dir', outDir, '--suite', 'batch', '--only', 'M01'], tmp, {});
      emptyOpts.refs = { rev5: missingRev5, batch: batchDir, rev6: missingRev6 };
      const launchNever = jest.fn(async () => batchBrowser);
      const emptySummary = await runCapture(emptyOpts, { launchBrowser: launchNever });
      expect(emptySummary.captures).toEqual([]);
      expect(launchNever).not.toHaveBeenCalled();

      const d17Dir = join(tmp, 'd17-rev5');
      mkdirSync(d17Dir, { recursive: true });
      writeFileSync(join(d17Dir, 'D17-sidebar-collapsed.png'), png);
      const d17Opts = parseCaptureArgs(['--out-dir', outDir, '--only', 'D17'], tmp, {});
      d17Opts.refs = { rev5: d17Dir, batch: batchDir, rev6: missingRev6 };
      const d17Summary = await runCapture(d17Opts, { launchBrowser: async () => batchBrowser });
      expect(d17Summary.captures.map((c) => [c.id, c.routeId, c.status])).toEqual([['D17', 'D17', 'ok']]);

      const fullAllDirRev5 = join(tmp, 'full-rev5');
      const fullAllDirRev6 = join(tmp, 'full-rev6');
      mkdirSync(fullAllDirRev5, { recursive: true });
      mkdirSync(fullAllDirRev6, { recursive: true });
      writeFileSync(join(fullAllDirRev5, 'D01-home-planner-who-serves.png'), png);
      writeFileSync(join(fullAllDirRev6, 'D01-home-planner-who-serves.png'), png);
      const fullAllOpts = parseCaptureArgs(['--out-dir', outDir], tmp, {});
      fullAllOpts.refs = { rev5: fullAllDirRev5, batch: batchDir, rev6: fullAllDirRev6 };
      const fullAllSummary = await runCapture(fullAllOpts, { launchBrowser: async () => batchBrowser });
      expect(fullAllSummary.prototypeRev5VsRev6).toHaveLength(83);
      expect(fullAllSummary.prototypeRev5VsRev6.find((r) => r.id === 'D01')?.status).toBe('compared');
      expect(fullAllSummary.prototypeRev5VsRev6.find((r) => r.id === 'D16')?.status).toBe('missing-rev6');

      const browserCloseOnErr = jest.fn(async () => undefined);
      const failingBrowser: BrowserLike = {
        newContext: jest.fn(async () => {
          throw new Error('context launch failed');
        }),
        close: browserCloseOnErr,
      };
      await expect(runCapture(batchOpts, { launchBrowser: async () => failingBrowser })).rejects.toThrow('context launch failed');
      expect(browserCloseOnErr).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('v3-visual image diff', () => {
  it('downsamples non-uniform 2x images accurately and renders reference, actual, separator, and diff panels', async () => {
    const ref = await quadrantPng(1);
    const act2x = await quadrantPng(2);

    const res = await comparePngBuffers(act2x, ref, { threshold: 16 });
    // Lanczos3 downsampling may ring slightly along 1px high-contrast quadrant seams, while interior pixels match.
    expect(res.metrics.diffRatio).toBeLessThan(0.05);
    expect(res.metrics.sizeMismatch).toBe(false);
    expect(res.metrics.actualWidth).toBe(40);
    expect(res.metrics.actualHeight).toBe(20);

    const sbsMeta = await sharp(res.sideBySidePng).metadata();
    expect(sbsMeta.width).toBe(20 * 3 + 4);
    expect(sbsMeta.height).toBe(10);

    const sbsRaw = await sharp(res.sideBySidePng).ensureAlpha().raw().toBuffer();
    const px = (x: number, y: number): number[] => {
      const o = (y * (sbsMeta.width ?? 0) + x) * 4;
      return [sbsRaw[o], sbsRaw[o + 1], sbsRaw[o + 2], sbsRaw[o + 3]];
    };
    // Reference panel quadrant corners (top-left red, top-right green, bottom-right blue)
    expect(px(0, 0)).toEqual([220, 30, 30, 255]);
    expect(px(19, 0)).toEqual([20, 200, 40, 255]);
    expect(px(19, 9)).toEqual([20, 40, 220, 255]);
    // 2px sage separator at x=20
    expect(px(20, 2)).toEqual([142, 156, 136, 255]);
    // Normalized actual panel quadrant corners (offset x=22)
    expect(px(22, 0)).toEqual([220, 30, 30, 255]);
    expect(px(41, 0)).toEqual([20, 200, 40, 255]);
    expect(px(41, 9)).toEqual([20, 40, 220, 255]);
    // Diff panel (offset x=44) has no magenta highlights at interior pixels
    expect(px(44, 0)[0]).not.toBe(235);

    const changed2x = await quadrantPng(2, [240, 240, 240]);
    const diffRes = await comparePngBuffers(changed2x, ref, { threshold: 16 });
    expect(diffRes.metrics.diffRatio).toBeGreaterThan(0.2);
    expect(diffRes.metrics.diffRatio).toBeLessThan(0.35);
    const diffPanelRaw = await sharp(diffRes.diffPng).ensureAlpha().raw().toBuffer();
    const bottomRightOffset = (8 * 20 + 18) * 4;
    expect([
      diffPanelRaw[bottomRightOffset],
      diffPanelRaw[bottomRightOffset + 1],
      diffPanelRaw[bottomRightOffset + 2],
      diffPanelRaw[bottomRightOffset + 3],
    ]).toEqual([235, 30, 120, 255]);
  });

  it('enforces exact threshold boundary, highlights changed pixels in diffPng, and rejects empty buffers', async () => {
    const ref = await solidPng(10, 10, [100, 120, 140]);
    const atThreshold = await solidPng(10, 10, [116, 120, 140]);
    const aboveThreshold = await solidPng(10, 10, [117, 120, 140]);

    const boundary = await comparePngBuffers(atThreshold, ref, { threshold: 16 });
    expect(boundary.metrics.diffPixels).toBe(0);
    expect(boundary.metrics.exactDiffPixels).toBe(100);
    expect(boundary.metrics.maxChannelDiff).toBe(16);

    const over = await comparePngBuffers(aboveThreshold, ref, { threshold: 16 });
    expect(over.metrics.diffPixels).toBe(100);
    expect(over.metrics.diffRatio).toBe(1);
    expect(over.metrics.meanAbsDiff).toBeCloseTo(17 / (3 * 255), 5);

    // Paint left half (5x10 = 50 pixels) with asymmetric RGB shift and verify diffPng colors
    const leftHalf = await sharp({
      create: { width: 10, height: 10, channels: 4, background: { r: 100, g: 120, b: 140, alpha: 255 } },
    })
      .composite([{ input: await solidPng(5, 10, [100, 180, 140]), left: 0, top: 0 }])
      .png()
      .toBuffer();

    const halfRes = await comparePngBuffers(leftHalf, ref, { threshold: 16 });
    expect(halfRes.metrics.diffPixels).toBe(50);
    expect(halfRes.metrics.diffRatio).toBe(0.5);

    const diffRaw = await sharp(halfRes.diffPng).ensureAlpha().raw().toBuffer();
    // Pixel (0,0) changed -> bright magenta [235, 30, 120, 255]
    expect([diffRaw[0], diffRaw[1], diffRaw[2], diffRaw[3]]).toEqual([235, 30, 120, 255]);
    // Pixel (9,0) unchanged -> dimmed over white (not magenta)
    const unchangedOffset = 9 * 4;
    expect(diffRaw[unchangedOffset]).not.toBe(235);

    const oddSize = await solidPng(12, 10, [100, 120, 140]);
    await expect(comparePngBuffers(oddSize, ref, { threshold: 16 })).rejects.toThrow(/Incompatible image dimensions: actual 12x10/);

    const stretchedAspect = await solidPng(20, 10, [100, 120, 140]);
    await expect(comparePngBuffers(stretchedAspect, ref, { threshold: 16 })).rejects.toThrow(/Incompatible image dimensions: actual 20x10/);

    const smallerSameAspect = await solidPng(5, 5, [100, 120, 140]);
    await expect(comparePngBuffers(smallerSameAspect, ref, { threshold: 16 })).rejects.toThrow(/Incompatible image dimensions: actual 5x5/);

    const fractionalScale = await solidPng(15, 15, [100, 120, 140]);
    await expect(comparePngBuffers(fractionalScale, ref, { threshold: 16 })).rejects.toThrow(/Incompatible image dimensions: actual 15x15/);

    const transparent = await sharp({
      create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const opaqueBlack = await solidPng(10, 10, [0, 0, 0]);
    const alphaDiff = await comparePngBuffers(transparent, opaqueBlack, { threshold: 16 });
    expect(alphaDiff.metrics.diffRatio).toBe(1);
    expect(alphaDiff.metrics.exactDiffPixels).toBe(100);
    expect(alphaDiff.metrics.maxChannelDiff).toBe(255);

    await expect(comparePngBuffers(Buffer.alloc(0), ref)).rejects.toThrow();
    await expect(comparePngBuffers(ref, ref, { threshold: Number.NaN })).rejects.toThrow('Invalid threshold');
    await expect(comparePngBuffers(ref, ref, { threshold: -1 })).rejects.toThrow('Invalid threshold');
    await expect(comparePngBuffers(ref, ref, { threshold: 256 })).rejects.toThrow('Invalid threshold');
  });
});

describe('v3-visual parity report formatter', () => {
  const rev5Base: RenderCaptureRecord = {
    id: 'D05',
    suite: 'rev5',
    routeId: 'D05',
    refFile: 'D05-timeline.png',
    viewport: '1440x900@1x',
    status: 'ok',
    httpStatus: 200,
    overflowX: 0,
    pageErrors: [],
    diffRatio: 0.11,
    rev6DiffRatio: 0.5,
    meanAbsDiff: 0.02,
    sizeMismatch: false,
  };

  it('never calls a rev5 render parity when it differs from its rev6 re-render by more than the threshold', () => {
    const d05 = noteForCapture(rev5Base);
    expect(d05).toContain('Live badge');
    expect(d05).toContain('R6-D02');
    expect(d05).toContain('Owner: src/v3/workspace/fixtures');
    expect(d05).not.toContain('Parity within');

    expect(noteForCapture({ ...rev5Base, id: 'UNKNOWN-4' })).toBe('Differs from the rev6 re-render by 50.00% and no cause is recorded.');
    expect(noteForCapture({ ...rev5Base, id: 'UNKNOWN-4', rev6DiffRatio: 0.1 })).toContain('Parity within');
    expect(noteForCapture({ ...rev5Base, id: 'UNKNOWN-4', rev6DiffRatio: null })).toContain('Parity within');
  });

  it('gives every changed prototype rev5 vs rev6 screen its own cause, never only the generic category', () => {
    const proto = (id: string, diffRatio: number) => ({
      id,
      refFile: `${id}.png`,
      status: 'compared' as const,
      diffRatio,
      exactDiffPixels: 10,
      maxChannelDiff: 200,
    });
    const md = generateRenderParityMarkdown({
      generatedAt: '2026-12-13T14:46:00.000Z',
      baseUrl: 'http://127.0.0.1:3178',
      threshold: 16,
      captures: [],
      prototypeRev5VsRev6: [proto('D05', 0.4869), proto('D09', 0.3917), proto('M33', 0.1), proto('M42', 0.1), proto('Z99', 0.2)],
    });
    const row = (id: string) => md.split('\n').find((l) => l.startsWith(`| ${id} |`)) ?? '';
    expect(row('D05')).toContain('MC2 expanded with Edit / Add below');
    expect(row('D09')).toContain('replaces the rev5 Runsheet page title and time picker button');
    expect(row('M33')).toContain('loading skeleton rows are unchanged');
    expect(row('M42')).toContain('focuses the Account sheet heading');
    expect(row('D05')).not.toContain('read-first / Runsheet tab / bulk edit');
    expect(row('Z99')).toContain('read-first / Runsheet tab / bulk edit');
    expect(md).toContain('| Render ID | Diff vs Rev5 | Cause |');
  });

  it('lists rev5 renders that differ from rev6 only, with a section explaining why', () => {
    const summary: VisualRunSummary = {
      generatedAt: '2026-12-13T14:46:00.000Z',
      baseUrl: 'http://127.0.0.1:3178',
      threshold: 16,
      captures: [rev5Base, { ...rev5Base, id: 'D09', routeId: 'D09', rev6DiffRatio: 0.38 }, { ...rev5Base, id: 'M01', routeId: 'M01', rev6DiffRatio: 0.05 }],
      prototypeRev5VsRev6: [],
    };
    const md = generateRenderParityMarkdown(summary);
    expect(md).toContain('### Rev5 renders that match the rev5 reference but not the rev6 re-render');
    expect(md).toContain('2 rev5 renders are within 15% of the rev5 reference but differ from their rev6 re-render by more than 15% (`D05`, `D09`)');
    expect(md).not.toMatch(/\| (D05|D09) \|[^\n]*Parity within/);

    const none = generateRenderParityMarkdown({ ...summary, captures: [{ ...rev5Base, rev6DiffRatio: 0.05 }] });
    expect(none).not.toContain('match the rev5 reference but not the rev6 re-render');
  });

  it('surfaces overflow, pageErrors, sizeMismatch, missing-reference, rev6-closer notes, and escapes table cells', () => {
    const base: RenderCaptureRecord = {
      id: 'M01',
      suite: 'rev5',
      routeId: 'M01',
      refFile: 'M01-home-volunteer.png',
      viewport: '390x844@2x',
      status: 'ok',
      httpStatus: 200,
      overflowX: 0,
      pageErrors: [],
      diffRatio: 0.12,
      rev6DiffRatio: 0.12,
      meanAbsDiff: 0.02,
      sizeMismatch: false,
    };

    const summary: VisualRunSummary = {
      generatedAt: '2026-12-13T14:46:00.000Z',
      baseUrl: 'http://127.0.0.1:3178',
      threshold: 16,
      captures: [
        base,
        {
          ...base,
          id: 'D99',
          routeId: 'D99',
          diffRatio: 0.14,
          rev6DiffRatio: 0.02,
          overflowX: 12,
          sizeMismatch: true,
          pageErrors: ['TypeError'],
        },
        {
          ...base,
          id: 'M99',
          suite: 'batch',
          routeId: 'M99',
          status: 'missing-reference',
          diffRatio: null,
          rev6DiffRatio: null,
          error: 'line1\nline2 | pipe',
        },
      ],
      prototypeRev5VsRev6: [
        { id: 'D02', refFile: 'D02-home-volunteer.png', status: 'compared', diffRatio: 0, exactDiffPixels: 0, maxChannelDiff: 0 },
        { id: 'D16', refFile: 'D16-keyboard-focus-ring.png', status: 'missing-rev6', diffRatio: null, exactDiffPixels: null, maxChannelDiff: null },
        { id: 'M06', refFile: 'M06-assignment-pending.png', status: 'compared', diffRatio: 0.0095, exactDiffPixels: 3352, maxChannelDiff: 255 },
      ],
    };

    const md = generateRenderParityMarkdown(summary);
    expect(md).toContain('**Captured & diffed**: 1');
    expect(md).toContain('**Missing routes in `fixtureRegistry`**: 0');
    expect(md).not.toContain('(`D17`, `D21`');
    expect(md).toContain('**Horizontal overflow (> 0px)**: 1');
    expect(md).toContain('**Page / runtime errors**: 2');
    expect(md).toContain('Closer to rev6 re-render than rev5 baseline. [aspect/size mismatch; overflowX=12px; pageErrors=1]');
    expect(md).toContain('line1 line2 \\| pipe');
    expect(md).toContain('**Unchanged (≤ 0.50% pixel diff)**: 1 screens (`D02`)');
    expect(md).toContain('**Missing in Rev6 re-renders**: 1 (`D16`; `D16` was not in `shot-rev5-screens.mjs`)');
    expect(md).toContain('Focus ring emulation on sheet heading');
    expect(md).toContain('Additional targets above threshold**: `D99`, `M99`');
    expect(md).not.toContain('Real CSS cascade defect (`T02`');

    const sizeMismatchOnlyMd = generateRenderParityMarkdown({
      ...summary,
      captures: [{ ...base, id: 'D99', routeId: 'D99', diffRatio: 0.05, sizeMismatch: true }],
    });
    expect(sizeMismatchOnlyMd).toContain('**Captured & diffed**: 0');
    expect(sizeMismatchOnlyMd).toContain('**Page / runtime errors**: 1');
    expect(sizeMismatchOnlyMd).toContain('Additional targets above threshold**: `D99`');

    const skippedMd = generateRenderParityMarkdown({ ...summary, prototypeRev5VsRev6: [] });
    expect(skippedMd).toContain('comparison was skipped (`--skip-prototype-compare`)');
    expect(skippedMd).not.toContain('Compared all 0 revision 5 reference PNGs');

    const noUnchangedMd = generateRenderParityMarkdown({
      ...summary,
      prototypeRev5VsRev6: [summary.prototypeRev5VsRev6[2]],
    });
    expect(noUnchangedMd).toContain('**Unchanged (≤ 0.50% pixel diff)**: 0 screens — Home');
    expect(noUnchangedMd).not.toContain('0 screens (``)');

    expect(noteForCapture({ ...base, id: 'UNKNOWN-1', suite: 'batch', diffRatio: 0.15 })).toContain('within minor font');
    expect(noteForCapture({ ...base, id: 'UNKNOWN-1', suite: 'batch', diffRatio: 0.1501 })).toContain('Scroll or spacing variance');
    expect(noteForCapture({ ...base, id: 'T02', suite: 'rev5', diffRatio: 0.05 })).toContain('within minor font');
    expect(noteForCapture({ ...base, id: 'R6-E04', suite: 'rev6', aliasNote: 'Aliased', diffRatio: 0.2 })).toContain(
      'Aliased; scroll or spacing variance above 15%.',
    );
    expect(noteForCapture({ ...base, id: 'UNKNOWN-2', suite: 'rev5', diffRatio: 0.1, rev6DiffRatio: 0.05 })).toContain(
      'within minor font',
    );
    expect(noteForCapture({ ...base, id: 'UNKNOWN-3', routeId: null, status: 'missing-route', aliasNote: 'Custom alias' })).toBe(
      'missing-route',
    );
    expect(noteForCapture({ ...base, id: 'D17', diffRatio: 0.1 })).toContain('Composed fixture');
    expect(noteForCapture({ ...base, id: 'M42', diffRatio: 0.7 })).toContain('prototype test controls');
    expect(noteForCapture({ ...base, id: 'T02', status: 'error', error: 'HTTP 500', diffRatio: null })).toBe('HTTP 500');
    expect(
      noteForCapture({
        ...base,
        id: 'R6-E01',
        suite: 'rev6',
        aliasNote: 'Aliased',
        status: 'missing-reference',
        error: 'Missing reference PNG',
        diffRatio: null,
      }),
    ).toBe('Missing reference PNG');
    expect(md).toContain('OFFICE_ARTIFACTS/');
    expect(md).toContain('scripts/v3-visual/artifacts.ts');
  });
});

describe('v3-visual artifact packer', () => {
  it('parses CLI flags and escapes XML banner text safely', () => {
    const opts = parseArtifactArgs(['--visual-dir', '/tmp/vis', '--out-dir=/tmp/out'], '/tmp/work');
    expect(opts.visualDir).toBe('/tmp/vis');
    expect(opts.summaryPath).toBe('/tmp/vis/summary.json');
    expect(opts.outDir).toBe('/tmp/out');
    const orderedOpts = parseArtifactArgs(['--summary', '/tmp/custom.json', '--visual-dir', '/tmp/vis']);
    expect(orderedOpts.summaryPath).toBe('/tmp/custom.json');
    expect(() => parseArtifactArgs(['--unknown'])).toThrow(/Unknown argument/);
    expect(() => parseArtifactArgs(['--out-dir='])).toThrow(/non-empty value/);
    expect(escapeXml(`Auto & > < " '`)).toBe('Auto &amp; &gt; &lt; &quot; &apos;');
  });

  it('packs side-by-side contact sheets, T02 defect, summary, and index while enforcing file and byte limits', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'v3-visual-artifacts-'));
    try {
      const visualDir = join(tmp, 'visual');
      const sbsDir = join(visualDir, 'side-by-side');
      const outDir = join(tmp, 'OFFICE_ARTIFACTS');
      mkdirSync(sbsDir, { recursive: true });

      const mobileImg = await solidPng(300, 120, [20, 80, 40]);
      const desktopImg = await solidPng(420, 140, [40, 20, 90]);
      const tabletImg = await solidPng(360, 130, [90, 40, 20]);
      writeFileSync(join(sbsDir, 'M01.png'), mobileImg);
      writeFileSync(join(sbsDir, 'M02.png'), mobileImg);
      writeFileSync(join(sbsDir, 'D07.png'), desktopImg);
      writeFileSync(join(sbsDir, 'T02.png'), tabletImg);

      const baseRec: RenderCaptureRecord = {
        id: 'M01',
        suite: 'rev5',
        routeId: 'M01',
        refFile: 'M01-home-volunteer.png',
        viewport: '390x844@2x',
        status: 'ok',
        httpStatus: 200,
        overflowX: 0,
        pageErrors: [],
        diffRatio: 0.08,
        rev6DiffRatio: 0.08,
        meanAbsDiff: 0.01,
        sizeMismatch: false,
      };
      const summary: VisualRunSummary = {
        generatedAt: '2026-12-14T08:00:00.000Z',
        baseUrl: 'http://127.0.0.1:3178',
        threshold: 16,
        captures: [
          baseRec,
          { ...baseRec, id: 'M02', routeId: 'M02', diffRatio: 0.25 },
          { ...baseRec, id: 'D07', routeId: 'D07', viewport: '1440x900@1x', diffRatio: 0.24 },
          { ...baseRec, id: 'T02', routeId: 'T02', viewport: '768x1024@1x', diffRatio: 0.8 },
          { ...baseRec, id: 'D17', routeId: null, viewport: '1440x900@1x', status: 'missing-route', diffRatio: null, rev6DiffRatio: null },
        ],
        prototypeRev5VsRev6: [],
      };
      writeFileSync(join(visualDir, 'summary.json'), JSON.stringify(summary));

      const result = await packOfficeArtifacts({
        visualDir,
        outDir,
        summaryPath: join(visualDir, 'summary.json'),
        maxFiles: 24,
        maxBytes: 10 * 1024 * 1024,
        targetSheetBytes: 9 * 1024 * 1024,
      });

      expect(result.files.map((f) => f.filename)).toContain('00-visual-summary.json');
      expect(result.files.map((f) => f.filename)).toContain('00-capture-index.txt');
      expect(result.files.map((f) => f.filename)).toContain('01-defect-T02-side-by-side.png');
      expect(result.sheets.length).toBe(4);
      expect(result.renderToSheet.M01).toMatch(/parity-mobile-1\.png$/);
      expect(result.renderToSheet.M02).toMatch(/material-mobile-1\.png$/);
      expect(result.renderToSheet.D07).toMatch(/material-desktop-1\.png$/);
      expect(result.renderToSheet.T02).toMatch(/material-other-1\.png$/);

      for (const f of result.files) {
        expect(existsSync(join(outDir, f.filename))).toBe(true);
      }
      const indexText = readFileSync(join(outDir, '00-capture-index.txt'), 'utf8');
      expect(indexText).toContain('materialOrMissingDispositions: 4');
      expect(indexText).toContain('D17 (1440x900@1x)');

      // Adaptive split when targetSheetBytes is tight, and hard failure when maxFiles is exceeded
      writeFileSync(join(sbsDir, 'M03.png'), mobileImg);
      writeFileSync(
        join(visualDir, 'summary.json'),
        JSON.stringify({
          ...summary,
          captures: [...summary.captures, { ...baseRec, id: 'M03', routeId: 'M03', diffRatio: 0.3 }],
        }),
      );
      const splitRes = await packOfficeArtifacts({
        visualDir,
        outDir,
        summaryPath: join(visualDir, 'summary.json'),
        maxFiles: 24,
        maxBytes: 10 * 1024 * 1024,
        targetSheetBytes: 1,
      });
      expect(splitRes.renderToSheet.M02).not.toBe(splitRes.renderToSheet.M03);

      await expect(
        packOfficeArtifacts({
          visualDir,
          outDir,
          summaryPath: join(visualDir, 'summary.json'),
          maxFiles: 3,
          maxBytes: 10 * 1024 * 1024,
          targetSheetBytes: 9 * 1024 * 1024,
        }),
      ).rejects.toThrow(/exceeds Office limit/);

      await expect(
        packOfficeArtifacts({
          visualDir,
          outDir,
          summaryPath: join(visualDir, 'summary.json'),
          maxFiles: 24,
          maxBytes: 50,
          targetSheetBytes: 50,
        }),
      ).rejects.toThrow(/Summary JSON exceeds maxBytes/);

      // Stale T02.png on disk when T02 is non-material in summary must not emit standalone defect PNG
      writeFileSync(
        join(visualDir, 'summary.json'),
        JSON.stringify({
          ...summary,
          captures: summary.captures.map((c) => (c.id === 'T02' ? { ...c, diffRatio: 0.05 } : c)),
        }),
      );
      const nonMaterialT02Res = await packOfficeArtifacts({
        visualDir,
        outDir,
        summaryPath: join(visualDir, 'summary.json'),
        maxFiles: 24,
        maxBytes: 10 * 1024 * 1024,
        targetSheetBytes: 9 * 1024 * 1024,
      });
      expect(nonMaterialT02Res.files.map((f) => f.filename)).not.toContain('01-defect-T02-side-by-side.png');
      expect(readFileSync(join(outDir, '00-capture-index.txt'), 'utf8')).not.toContain('standaloneDefect:');

      // Sheet-level maxBytes guard fires even when summary JSON & index fit under maxBytes
      writeFileSync(
        join(visualDir, 'summary.json'),
        JSON.stringify({
          ...summary,
          captures: [{ ...baseRec, id: 'M02', routeId: 'M02', diffRatio: 0.25 }],
        }),
      );
      await expect(
        packOfficeArtifacts({
          visualDir,
          outDir,
          summaryPath: join(visualDir, 'summary.json'),
          maxFiles: 24,
          maxBytes: 2500,
          targetSheetBytes: 2000,
        }),
      ).rejects.toThrow(/Artifact sheet material-mobile \(M02\) exceeds maxBytes/);

      writeFileSync(join(visualDir, 'summary.json'), JSON.stringify(summary));
      rmSync(join(sbsDir, 'D07.png'));
      await expect(
        packOfficeArtifacts({
          visualDir,
          outDir,
          summaryPath: join(visualDir, 'summary.json'),
          maxFiles: 24,
          maxBytes: 10 * 1024 * 1024,
          targetSheetBytes: 9 * 1024 * 1024,
        }),
      ).rejects.toThrow(/Missing side-by-side PNG for D07/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
