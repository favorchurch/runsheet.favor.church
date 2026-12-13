import { describe, expect, it, jest } from '@jest/globals';
import { mkdtempSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import {
  classifyHttpFailure,
  cleanupBrowserResources,
  computeExitCode,
  parseCaptureArgs,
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
} from '../renders';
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

  it('includes all 88 rev5, 28 batch/wordmark, and 76 rev6 R6 render targets without duplicates', () => {
    const rev5 = manifest.filter((t) => t.suite === 'rev5');
    const batch = manifest.filter((t) => t.suite === 'batch');
    const rev6 = manifest.filter((t) => t.suite === 'rev6');

    expect(rev5).toHaveLength(88);
    expect(batch).toHaveLength(28);
    expect(rev6).toHaveLength(76);
    expect(manifest).toHaveLength(192);

    const ids = manifest.map((t) => t.id);
    expect(new Set(ids).size).toBe(manifest.length);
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
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('v3-visual CLI parsing, exit codes, and browser cleanup', () => {
  it('parses valid CLI flags including inline --flag=value', () => {
    const opts = parseCaptureArgs(
      ['--base-url', 'http://127.0.0.1:4100/', '--suite=batch', '--only', 'B01, N01', '--threshold', '10', '--skip-prototype-compare'],
      '/tmp/work',
      {},
    );
    expect(opts.baseUrl).toBe('http://127.0.0.1:4100');
    expect(opts.suite).toBe('batch');
    expect([...(opts.only ?? [])]).toEqual(['B01', 'N01']);
    expect(opts.threshold).toBe(10);
    expect(opts.skipPrototypeCompare).toBe(true);
    expect(opts.outDir).toBe('/tmp/work/.scratch/f781f495/visual');
  });

  it('rejects unknown flags, missing values, empty --only, invalid --suite, and bad --threshold', () => {
    expect(() => parseCaptureArgs(['--unknown'])).toThrow(/Unknown argument/);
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
    expect(computeExitCode({ captures: [{ ...okRecord, status: 'error' }] })).toBe(1);
    expect(computeExitCode({ captures: [{ ...okRecord, status: 'missing-reference' }] })).toBe(1);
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

describe('v3-visual image diff', () => {
  it('returns zero diffRatio for channel-asymmetric identical 2x images and preserves side-by-side dimensions', async () => {
    const ref = await solidPng(20, 10, [200, 15, 45]);
    const act2x = await solidPng(40, 20, [200, 15, 45]);

    const res = await comparePngBuffers(act2x, ref, { threshold: 16 });
    expect(res.metrics.diffRatio).toBe(0);
    expect(res.metrics.diffPixels).toBe(0);
    expect(res.metrics.exactDiffPixels).toBe(0);
    expect(res.metrics.meanAbsDiff).toBe(0);
    expect(res.metrics.sizeMismatch).toBe(false);
    expect(res.metrics.actualWidth).toBe(40);
    expect(res.metrics.actualHeight).toBe(20);

    const sbsMeta = await sharp(res.sideBySidePng).metadata();
    expect(sbsMeta.width).toBe(20 * 3 + 4);
    expect(sbsMeta.height).toBe(10);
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
    const mismatch = await comparePngBuffers(oddSize, ref, { threshold: 16 });
    expect(mismatch.metrics.sizeMismatch).toBe(true);

    await expect(comparePngBuffers(Buffer.alloc(0), ref)).rejects.toThrow();
  });
});

describe('v3-visual parity report formatter', () => {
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
    expect(md).toContain('**Horizontal overflow (> 0px)**: 1');
    expect(md).toContain('**Page / runtime errors**: 2');
    expect(md).toContain('Closer to rev6 re-render than rev5 baseline. [aspect/size mismatch; overflowX=12px; pageErrors=1]');
    expect(md).toContain('line1 line2 \\| pipe');
    expect(md).toContain('Focus ring emulation on sheet heading');
    expect(noteForCapture({ ...base, id: 'UNKNOWN-1', suite: 'batch', diffRatio: 0.5 })).toContain('Scroll or spacing variance');
  });
});
