import { describe, expect, it, jest } from '@jest/globals';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { R7_520_REFERENCE_DIR, R7_ALL_SCENES, R7_FOOTPRINT_SCENE, R7_REFERENCE_DIR, R7_TARGET_SCENES, buildR7Targets, hasR7520Reference, r7ReferencePath } from '../renders';
import { clearR7Results, compareR7Capture, maskFor, r7ScenePasses, type R7Capture, type R7SceneRecord } from '../r7';
import {
  BASELINE_HEADER_PX,
  BUILD_HEADER_PX,
  EDGE_RGB,
  HEADER_RGB,
  RULE_RGB,
  SONG_LINE_PX,
  SONG_WRAP_LINE_PX,
  compareFootprint,
  measureFootprint,
  type Footprint,
} from '../r7Footprint';
import { R7_OWN_DIFFERENCE, arg, assertSafeArtifactsDir, buildReportMarkdown, designFacts, ownDifferences, packArtifacts, parseManifest, type ReportInput } from '../r7Report';
import { choosePort, devServerCommand, parsePort } from '../r7Server';
import { R7_CAUSES, R7_KNOWN_ROW_DELTAS, R7_RATIOS, R7_SONG_WRAP_PX, r7SceneCauses, r7ToleranceFor } from '../r7Tolerances';

// The gallery routes are looked up by id.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

describe('R7 acceptance targets (issue 351 T7)', () => {
  it('is the 31 scenes of the design at the three sizes, each with a fixture route', () => {
    expect(new Set(R7_ALL_SCENES).size).toBe(31);
    const targets = buildR7Targets(R7_ALL_SCENES);
    expect(targets).toHaveLength(93);
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
    expect(targets.map((t) => t.refFile)).toContain('phone-390-200-zoom-unpinned.png');
  });

  it('compares 30 scenes as targets and Baseline for footprint only', () => {
    expect(R7_TARGET_SCENES).toHaveLength(30);
    expect(R7_TARGET_SCENES).not.toContain(R7_FOOTPRINT_SCENE);
    expect(R7_ALL_SCENES).toContain(R7_FOOTPRINT_SCENE);
  });

  it('holds a tolerance for exactly the 90 compared scenes at their sizes, each with its causes', () => {
    const keys = buildR7Targets(R7_TARGET_SCENES).map((t) => t.size + '-' + t.scene);
    expect(Object.keys(R7_RATIOS).sort()).toEqual([...keys].sort());
    for (const ratio of Object.values(R7_RATIOS)) expect(ratio).toBeGreaterThan(0);
    const tablet = r7ToleranceFor({ size: 'tablet', scene: 'grid' });
    expect(tablet.notes.length).toBeGreaterThan(0);
    // The same notes that hold at every size are on the mobile and desktop scenes too, the footer band note is on desktop and tablet only.
    expect(r7ToleranceFor({ size: 'mobile', scene: 'grid' }).notes.length).toBeGreaterThan(0);
    expect(r7ToleranceFor({ size: 'mobile', scene: 'grid' }).notes.length).toBeLessThan(tablet.notes.length);
    // A scene nobody listed is held to anti-aliasing noise.
    expect(r7ToleranceFor({ size: 'desktop', scene: 'not-a-scene' })).toEqual({ ratio: 0.001, notes: [] });
    for (const cause of R7_CAUSES) expect(cause.source).not.toBe('');
  });

  it('compares the 12 scenes issue 520 changed with the 520 pictures in the repo, at the strict ratio, and every other scene with the stamped capture', () => {
    const targets = buildR7Targets(R7_ALL_SCENES);
    const moved = targets.filter(hasR7520Reference);
    expect(moved.map((t) => t.refFile).sort()).toEqual(
      ['attach-link', 'duration', 'highlight', 'long-content', 'text-colour', 'text-editor'].flatMap((scene) => ['phone-390-' + scene + '.png', 'tablet-820-' + scene + '.png']).sort(),
    );
    expect(readdirSync(R7_520_REFERENCE_DIR).filter((name) => name.endsWith('.png')).sort()).toEqual(moved.map((t) => t.refFile).sort());
    for (const target of targets) {
      expect(r7ReferencePath(target)).toBe(join(hasR7520Reference(target) ? R7_520_REFERENCE_DIR : R7_REFERENCE_DIR, target.refFile));
      expect(r7ReferencePath(target, '/elsewhere')).toBe(join('/elsewhere', target.refFile));
    }
    for (const target of moved) expect(r7ToleranceFor(target)).toEqual({ ratio: 0.001, notes: [] });
  });

  it('states a measured cause, with a source and a defect, for every scene that differs beyond the Grid scene at its size (no unexplained difference, A20)', () => {
    const ids = R7_CAUSES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The Fit row drift was fixed by matching the design's song line height (#396).
    expect(R7_CAUSES.flatMap((c) => (c.defect ? [c.defect] : []))).toEqual([]);
    // The scene causes of the first R7 run were fixed by T6 R16 (201562-201572) and the song row height by T6 R19 (201713): none is stated any more.
    for (const defect of ['201562', '201563', '201564', '201565', '201566', '201567', '201568', '201569', '201570', '201571', '201572', '201713', '201714', '201804']) expect(R7_CAUSES.map((c) => c.defect)).not.toContain(defect);
    expect(R7_CAUSES.map((c) => c.id)).not.toContain('song-row-fraction');
    expect(R7_CAUSES.map((c) => c.id)).not.toContain('song-row-link-chip');
    for (const cause of R7_CAUSES) {
      expect(cause.reason.length).toBeGreaterThan(20);
      expect(cause.source).not.toBe('');
      // A cause that names scenes names scenes the gallery has, and a defect is a plain id.
      for (const scene of cause.scenes ?? []) expect(R7_TARGET_SCENES).toContain(scene);
      if (cause.scenes) expect(cause.defect).toMatch(/^\d{6}$/);
    }
    // The scenes above the Grid scene by the margin the report lists as "differences the shared causes do not account for".
    for (const [key, ratio] of Object.entries(R7_RATIOS)) {
      const [size, ...rest] = key.split('-');
      const scene = rest.join('-');
      if (ratio - R7_RATIOS[size + '-grid'] <= R7_OWN_DIFFERENCE) continue;
      expect(r7SceneCauses({ size: size as 'mobile', scene }).length).toBeGreaterThan(0);
    }
  });

  it('removes the fixed Fit row drift and holds both scenes to their measured ratios', () => {
    expect(R7_CAUSES.map((cause) => cause.id)).not.toContain('fit-row-drift');
    for (const size of ['desktop', 'tablet'] as const) {
      expect(r7SceneCauses({ size, scene: 'fit-whole-table' })).toEqual([]);
      expect(R7_RATIOS[size + '-fit-whole-table']).toBe(0.003);
    }
  });
});

describe('maskFor', () => {
  const target = (width: number, height = 900) => ({ viewport: { width, height, deviceScaleFactor: 1, hasTouch: false } }) as Parameters<typeof maskFor>[0];
  const dom = { wrap: { x: 240, y: 117, width: 1200, height: 518 }, footTop: 600, rows: [], columns: [] };

  it('leaves out the footer band across the table frame from 900px up, to the bottom of the viewport', () => {
    expect(maskFor(target(1440), dom)).toEqual({ x: 240, y: 600, width: 1200, height: 300 });
  });

  it('starts at the design bar where the build bar sits lower (issue 502: the bar at the window bottom)', () => {
    expect(maskFor(target(1440), { ...dom, footTop: 831 })).toEqual({ x: 240, y: 762, width: 1200, height: 138 });
  });

  it('still covers the design bar when the build viewport is shorter than the design capture', () => {
    expect(maskFor(target(1440, 800), { ...dom, footTop: 731 })).toEqual({ x: 240, y: 731, width: 1200, height: 169 });
  });

  it('masks nothing on a phone or tablet, or when the scene has no footer', () => {
    expect(maskFor(target(820), dom)).toBeNull();
    expect(maskFor(target(1440), { ...dom, footTop: null })).toBeNull();
    expect(maskFor(target(1440), { ...dom, wrap: null })).toBeNull();
  });
});

/** A table screenshot as the footprint reader sees it: header fill, the ink line under it, row rules and one column rule. */
async function tablePng(rowRules: number[], width = 200, height = 240): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 3, 255);
  const paint = (x: number, y: number, rgb: readonly number[]) => data.set(rgb, (y * width + x) * 3);
  for (let y = 10; y < 54; y++) for (let x = 20; x < width; x++) paint(x, y, HEADER_RGB);
  for (let x = 0; x < width; x++) paint(x, 54, EDGE_RGB);
  for (const y of rowRules) for (let x = 20; x < width; x++) paint(x, y, RULE_RGB);
  for (let y = 55; y < rowRules[rowRules.length - 1]; y++) paint(100, y, RULE_RGB);
  return sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe('measureFootprint', () => {
  it('reads the header, the row rules and the column rules', async () => {
    const fp = await measureFootprint(await tablePng([100, 150, 200]));
    expect(fp.tableLeft).toBe(20);
    expect(fp.headerHeight).toBe(45);
    expect(fp.rowEdges).toEqual([100, 150, 200]);
    expect(fp.rowHeights).toEqual([46, 50, 50]);
    expect(fp.columnEdges).toEqual([100]);
  });

  it('stops at the footer line: a row it cuts off has no rule to measure', async () => {
    const fp = await measureFootprint(await tablePng([100, 150, 200]), 170);
    expect(fp.rowEdges).toEqual([100, 150]);
  });

  it('throws on a screenshot with no table', async () => {
    const blank = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(measureFootprint(blank)).rejects.toThrow('No Bulk edit header');
  });
});

describe('compareFootprint (DESIGN W1)', () => {
  const reference: Footprint = {
    tableLeft: 231,
    headerTop: 136,
    headerHeight: BASELINE_HEADER_PX,
    columnEdges: [367, 607],
    rowEdges: [316, 391, 485, 540],
    rowHeights: [75, 75, 94, 55],
  };
  const build = (patch: Partial<Footprint> = {}): Footprint => ({ ...reference, headerHeight: BUILD_HEADER_PX, ...patch });

  it('matches when columns and rows are the same and the header is 44px against 47px', () => {
    expect(compareFootprint(build(), reference, { songRows: [] })).toMatchObject({ ok: true, problems: [] });
  });

  it('lets a song row be as much as the song line taller, and no more', () => {
    for (const height of [55, 66, 55 + SONG_LINE_PX]) {
      expect(compareFootprint(build({ rowHeights: [75, 75, 94, height] }), reference, { songRows: [3] }).ok).toBe(true);
    }
    // 55 + 23 = 78: 80 is two pixels too tall; a row that is shorter than the design's is wrong too.
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 80] }), reference, { songRows: [3] }).problems[0]).toContain('Row 4 is 80px');
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 50] }), reference, { songRows: [3] }).ok).toBe(false);
  });

  it('lets a song row that wraps be the second line taller, only where the size allows it, and only on a song row', () => {
    const wrapped = build({ rowHeights: [75, 75, 94, 96] });
    expect(compareFootprint(wrapped, reference, { songRows: [3], songWrapPx: SONG_WRAP_LINE_PX }).ok).toBe(true);
    expect(compareFootprint(wrapped, reference, { songRows: [3] }).problems[0]).toContain('Row 4 is 96px');
    // 55 + 23 + 18 = 96: one pixel of slack, no more.
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 97] }), reference, { songRows: [3], songWrapPx: SONG_WRAP_LINE_PX }).ok).toBe(true);
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 98] }), reference, { songRows: [3], songWrapPx: SONG_WRAP_LINE_PX }).ok).toBe(false);
    expect(compareFootprint(wrapped, reference, { songRows: [], songWrapPx: SONG_WRAP_LINE_PX }).ok).toBe(false);
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 99] }), reference, { songRows: [3], songWrapPx: SONG_WRAP_LINE_PX }).ok).toBe(false);
    expect(R7_SONG_WRAP_PX).toEqual({ mobile: 0, tablet: SONG_WRAP_LINE_PX, desktop: 0 });
    expect(55 + SONG_LINE_PX + SONG_WRAP_LINE_PX).toBe(96);
  });

  it('holds a row without a song line to the design\'s height', () => {
    const result = compareFootprint(build({ rowHeights: [75, 78, 94, 55] }), reference, { songRows: [] });
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['Row 2 is 78px, the design 75px']);
  });

  it('lists a known row difference and allows only that much', () => {
    const known = { 1: { delta: 3, reason: 'a list margin' } };
    const result = compareFootprint(build({ rowHeights: [75, 78, 94, 55] }), reference, { songRows: [], knownRowDeltas: known });
    expect(result.ok).toBe(true);
    expect(result.rowHeights[1].known).toBe('a list margin');
    expect(compareFootprint(build({ rowHeights: [75, 82, 94, 55] }), reference, { songRows: [], knownRowDeltas: known }).ok).toBe(false);
  });

  it('flags a column rule that moved, a missing one and a header that is not 44px', () => {
    expect(compareFootprint(build({ columnEdges: [367, 612] }), reference, { songRows: [] }).problems).toEqual(['Column rule at x=612, the design at x=607']);
    expect(compareFootprint(build({ columnEdges: [367] }), reference, { songRows: [] }).problems.join()).toContain('Column rules: 1 in the build, 2 in the design');
    expect(compareFootprint(build({ headerHeight: 47 }), reference, { songRows: [] }).problems).toEqual(['Header row is 47px, not 44px']);
  });

  it('records no known row difference at any size, now that the list margin is fixed', () => {
    expect(R7_KNOWN_ROW_DELTAS).toEqual({ mobile: {}, tablet: {}, desktop: {} });
  });
});

describe('compareR7Capture', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'r7-compare-'));
  const target = buildR7Targets(['grid']).find((t) => t.size === 'mobile')!;
  const baseline = buildR7Targets([R7_FOOTPRINT_SCENE]).find((t) => t.size === 'mobile')!;
  const dom = { wrap: null, footTop: null, rows: [], columns: [] };
  const capture = (png: Buffer, patch: Partial<R7Capture> = {}): R7Capture => ({ png, httpStatus: 200, pageErrors: [], overflowX: 0, dom, ...patch });
  const solid = (rgb: string, width = 390, height = 844) => sharp({ create: { width, height, channels: 3, background: rgb } }).png().toBuffer();

  it('passes an identical capture and fails one that moved more than the tolerance', async () => {
    const referenceDir = dir();
    writeFileSync(join(referenceDir, target.refFile), await solid('#ffffff'));
    const same = await compareR7Capture(target, capture(await solid('#ffffff')), { referenceDir });
    expect(same.record).toMatchObject({ status: 'ok', kind: 'compared', diffRatio: 0, withinTolerance: true });
    expect(r7ScenePasses(same.record)).toBe(true);
    const different = await compareR7Capture(target, capture(await solid('#000000')), { referenceDir });
    expect(different.record.diffRatio).toBe(1);
    expect(different.record.withinTolerance).toBe(false);
    expect(different.diffPng).not.toBeNull();
    rmSync(referenceDir, { recursive: true });
  });

  it('uses the tolerance the scene is given, and says what it is made of', async () => {
    const referenceDir = dir();
    writeFileSync(join(referenceDir, target.refFile), await solid('#ffffff'));
    const half = await sharp({ create: { width: 390, height: 844, channels: 3, background: '#ffffff' } })
      .composite([{ input: await solid('#000000', 390, 422), left: 0, top: 0 }])
      .png()
      .toBuffer();
    const note = { reason: 'because', source: 'here' };
    const lenient = await compareR7Capture(target, capture(half), { referenceDir, toleranceFor: () => ({ ratio: 0.6, notes: [note] }) });
    expect(lenient.record.withinTolerance).toBe(true);
    expect(lenient.record.tolerance).toEqual({ ratio: 0.6, notes: [note] });
    const strict = await compareR7Capture(target, capture(half), { referenceDir, toleranceFor: () => ({ ratio: 0.4, notes: [] }) });
    expect(strict.record.withinTolerance).toBe(false);
    rmSync(referenceDir, { recursive: true });
  });

  it('fails a capture whose size is not the design\'s, and reports a missing reference', async () => {
    const referenceDir = dir();
    writeFileSync(join(referenceDir, target.refFile), await solid('#ffffff'));
    const wrong = await compareR7Capture(target, capture(await solid('#ffffff', 390, 900)), { referenceDir });
    expect(wrong.record.sizeMismatch).toBe(true);
    expect(wrong.record.withinTolerance).toBe(false);
    expect(wrong.record.error).toContain('does not match reference');
    expect(r7ScenePasses(wrong.record)).toBe(false);
    const missing = await compareR7Capture(target, capture(await solid('#ffffff')), { referenceDir: join(referenceDir, 'none') });
    expect(missing.record.status).toBe('missing-reference');
    expect(r7ScenePasses(missing.record)).toBe(false);
    rmSync(referenceDir, { recursive: true });
  });

  it('does not pass a scene that threw, scrolled sideways or had a page error', async () => {
    const referenceDir = dir();
    writeFileSync(join(referenceDir, target.refFile), await solid('#ffffff'));
    const png = await solid('#ffffff');
    expect(r7ScenePasses((await compareR7Capture(target, capture(png, { pageErrors: ['boom'] }), { referenceDir })).record)).toBe(false);
    expect(r7ScenePasses((await compareR7Capture(target, capture(png, { overflowX: 12 }), { referenceDir })).record)).toBe(false);
    rmSync(referenceDir, { recursive: true });
  });

  it('reads Baseline for footprint, never as a pixel target', async () => {
    const referenceDir = dir();
    const png = await tablePng([100, 150, 200]);
    writeFileSync(join(referenceDir, baseline.refFile), png);
    const result = await compareR7Capture(baseline, capture(png, { dom: { ...dom, rows: [{ title: 'a', height: 46, song: false }] } }), { referenceDir });
    expect(result.record.kind).toBe('footprint');
    expect(result.record.diffRatio).toBeNull();
    expect(result.diffPng).toBeNull();
    // The header of both images is 45px here, not the 44 the build must have against the design's 47.
    expect(result.record.footprint?.ok).toBe(false);
    expect(result.record.footprint?.problems.join()).toContain('Header row is 45px');
    rmSync(referenceDir, { recursive: true });
  });
});

describe('R7 report', () => {
  const record = (size: R7SceneRecord['size'], scene: string, diffRatio: number | null, extra: Partial<R7SceneRecord> = {}): R7SceneRecord => ({
    id: 'R7-' + scene,
    scene,
    size,
    viewport: '1x1@1x',
    routeId: 'R7-' + scene,
    refFile: scene + '.png',
    kind: scene === 'baseline' ? 'footprint' : 'compared',
    status: 'ok',
    httpStatus: 200,
    pageErrors: [],
    overflowX: 0,
    diffRatio,
    meanAbsDiff: 0,
    maxChannelDiff: 0,
    sizeMismatch: false,
    tolerance: diffRatio === null ? null : { ratio: diffRatio + 0.01, notes: [] },
    maskedShare: 0,
    withinTolerance: true,
    footprint: null,
    rows: [],
    columns: [],
    ...extra,
  });

  it('lists a scene as its own difference only when it is well above that floor', () => {
    const records = [
      record('desktop', 'grid', 0.002),
      record('desktop', 'cell-menu', 0.0049),
      record('desktop', 'drag-reorder', 0.021),
      record('mobile', 'grid', 0.0127),
      record('mobile', 'selected-cell', 0.0101),
      record('mobile', 'text-editor', 0.0132),
      record('mobile', 'long-content', 0.0624),
      record('tablet', 'link-chip', 0.0681),
    ];
    const own = ownDifferences(records);
    expect(own.map((o) => o.record.size + '-' + o.record.scene)).toEqual(['mobile-long-content', 'desktop-drag-reorder']);
    // A phone scene that scrolls a Detail cell into view is measured against Grid like the rest: the reveal margin is fixed (201057).
    expect(own[0].floor).toBe(0.0127);
    expect(own[0].over).toBeCloseTo(0.0497);
    // No Grid scene captured at tablet: there is nothing to measure link-chip against.
    expect(own.find((o) => o.record.size === 'tablet')).toBeUndefined();
  });

  it('reads the design manifest and checks the captures against it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'r7-design-'));
    mkdirSync(join(dir, 'evidence'));
    writeFileSync(join(dir, 'evidence', 'a.png'), 'one');
    writeFileSync(join(dir, 'evidence', 'b.png'), 'two');
    const sha = (text: string) => require('crypto').createHash('sha256').update(text).digest('hex');
    writeFileSync(join(dir, 'MANIFEST.sha256'), sha('one') + '  ./evidence/a.png\n' + sha('not two') + '  ./evidence/b.png\n');
    expect(parseManifest(require('fs').readFileSync(join(dir, 'MANIFEST.sha256'), 'utf8')).get('evidence/a.png')).toBe(sha('one'));
    const facts = designFacts(dir, ['a.png', 'b.png', 'c.png']);
    expect(facts.manifestMatchesStamp).toBe(false);
    expect(facts.referencesChecked).toBe(2);
    expect(facts.referencesMismatched).toEqual(['b.png', 'c.png (not in the manifest)']);
    expect(designFacts(join(dir, 'missing'), []).manifestHash).toBeNull();
    rmSync(dir, { recursive: true });
  });

  it('writes the numbers a reviewer needs and says the tolerances are not an approval', () => {
    const records: R7SceneRecord[] = [
      record('desktop', 'grid', 0.002),
      record('desktop', 'drag-reorder', 0.021, { withinTolerance: false }),
      record('desktop', 'conflict', 0.03),
      record('desktop', 'baseline', null, { withinTolerance: true }),
    ];
    const input: ReportInput = {
      records,
      checks: [
        { section: 'viewer', label: 'one', pass: true },
        { section: 'viewer', label: 'two', pass: false },
      ],
      facts: { commit: 'abc123', branch: 'office/x', dirty: false, manifestHash: 'e4e7', manifestMatchesStamp: true, referencesChecked: 3, referencesMismatched: [], generatedAt: 'now' },
      expectedChecks: { viewer: ['one', 'two'] },
    };
    const md = buildReportMarkdown(input);
    expect(md).toContain('`abc123`');
    expect(md).toContain('the stamped revision');
    expect(md).toContain('Scenes captured: 4 of 93');
    expect(md).toContain('| drag-reorder | 2.10% | 3.10% | **no** |');
    expect(md).toContain('| baseline (footprint) | n/a | n/a | yes |');
    expect(md).toContain('1 of 2 results pass; 2 expected');
    expect(md).toContain('Failed: two');
    expect(md).toContain('None of the tolerances below is an approval');
    // Each scene of its own difference names its cause and defect, and one with none says so.
    expect(md).toContain('| drag-reorder | desktop | 2.10% | 0.20% | 1.90% | **none stated** |');
    expect(md).toContain('| conflict | desktop | 3.00% | 0.20% | 2.80% | **none stated** |');
    expect(md).not.toContain('fit-row-drift');
    expect(md).not.toContain('defect:201804');
    expect(buildReportMarkdown({ ...input, facts: { ...input.facts, manifestMatchesStamp: false, referencesMismatched: ['a.png'] } })).toContain('**not the stamped revision');
  });
});

describe('footprint row and column counts', () => {
  const reference: Footprint = { tableLeft: 231, headerTop: 136, headerHeight: BASELINE_HEADER_PX, columnEdges: [367, 607], rowEdges: [316, 391, 485, 540, 595, 670], rowHeights: [75, 75, 94, 55, 55, 75] };
  const build = (patch: Partial<Footprint>): Footprint => ({ ...reference, headerHeight: BUILD_HEADER_PX, ...patch });

  it('flags a column rule the design does not have', () => {
    expect(compareFootprint(build({ columnEdges: [367, 607, 700] }), reference, { songRows: [] }).problems).toEqual(['Column rules: 3 in the build, 2 in the design']);
  });

  it('allows one row more or less at the bottom and flags a table that lost or gained more', () => {
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 55, 55, 75, 55] }), reference, { songRows: [] }).ok).toBe(true);
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 55, 55] }), reference, { songRows: [] }).ok).toBe(true);
    expect(compareFootprint(build({ rowHeights: [75, 75, 94] }), reference, { songRows: [] }).problems).toEqual(['Row rules: 3 in the build, 6 in the design']);
    expect(compareFootprint(build({ rowHeights: [75, 75, 94, 55, 55, 75, 55, 55] }), reference, { songRows: [] }).problems).toEqual(['Row rules: 8 in the build, 6 in the design']);
  });
});

describe('R7 results folders', () => {
  it('clears the results of an earlier run and nothing else', () => {
    const out = mkdtempSync(join(tmpdir(), 'r7-out-'));
    for (const dir of ['scenes', 'checks']) {
      mkdirSync(join(out, dir));
      writeFileSync(join(out, dir, 'old.json'), '[]');
    }
    writeFileSync(join(out, 'report.md'), 'old');
    writeFileSync(join(out, 'keep.txt'), 'mine');
    clearR7Results(out);
    expect(readdirSync(out)).toEqual(['keep.txt']);
    rmSync(out, { recursive: true });
  });

  it('refuses to clear a folder that holds the results, the repo or the working directory', () => {
    const out = '/tmp/work/.scratch/bulk-r7';
    expect(() => assertSafeArtifactsDir(out, out, '/tmp/work')).toThrow('Refusing to clear');
    expect(() => assertSafeArtifactsDir('/tmp/work/.scratch', out, '/tmp/work')).toThrow('holds');
    expect(() => assertSafeArtifactsDir('/tmp/work', out, '/tmp/work')).toThrow('holds');
    expect(() => assertSafeArtifactsDir(join(out, 'scenes'), out, '/tmp/work')).toThrow('inside the results folder');
    expect(() => assertSafeArtifactsDir(process.cwd(), out, '/tmp/work')).toThrow('holds');
    expect(() => assertSafeArtifactsDir('/tmp/work/OFFICE_ARTIFACTS', out, '/tmp/work')).not.toThrow();
  });

  it('packArtifacts does not delete the results it reads when it is pointed at them', async () => {
    const out = mkdtempSync(join(tmpdir(), 'r7-pack-'));
    mkdirSync(join(out, 'scenes'));
    writeFileSync(join(out, 'scenes', 'desktop-grid.actual.png'), 'x');
    await expect(packArtifacts(out, out, [], '', {}, [])).rejects.toThrow('Refusing to clear');
    expect(existsSync(join(out, 'scenes', 'desktop-grid.actual.png'))).toBe(true);
    rmSync(out, { recursive: true });
  });

  it('packs a scene that has no image at all as a labelled tile instead of failing the run', async () => {
    const out = mkdtempSync(join(tmpdir(), 'r7-pack-'));
    const artifacts = mkdtempSync(join(tmpdir(), 'r7-art-'));
    const empty: R7SceneRecord = {
      id: 'R7-grid', scene: 'grid', size: 'desktop', viewport: '1x1@1x', routeId: 'R7-grid', refFile: 'none.png', kind: 'compared', status: 'error', httpStatus: null, pageErrors: [], overflowX: null,
      diffRatio: null, meanAbsDiff: null, maxChannelDiff: null, sizeMismatch: false, tolerance: null, maskedShare: 0, withinTolerance: null, footprint: null, rows: [], columns: [], error: 'boom',
    };
    const packed = await packArtifacts(out, join(artifacts, 'pack'), [empty], 'report', {}, [], join(out, 'no-references'));
    expect(packed.files.map((f) => f.name)).toEqual(expect.arrayContaining(['report.md', 'summary.json', 'checks.json', 'desktop-grid-to-grid.png']));
    rmSync(out, { recursive: true });
    rmSync(artifacts, { recursive: true });
  });

  it('needs a directory after a flag', () => {
    expect(arg('--out', ['--out', 'here'])).toBe('here');
    expect(arg('--out', [])).toBeUndefined();
    expect(() => arg('--out', ['--out'])).toThrow('needs a directory');
    expect(() => arg('--out', ['--out', '--artifacts', 'x'])).toThrow('needs a directory');
  });
});

describe('R7 dev server', () => {
  it('serves on 8000 when it is free and on the port the probe finds when it is not', () => {
    expect(choosePort({}, (preferred) => preferred)).toBe(8000);
    expect(choosePort({}, () => 51234)).toBe(51234);
  });

  it('takes R7_PORT first, and reuses 8000 when told to reuse a server without a port', () => {
    const never = () => {
      throw new Error('probed');
    };
    expect(choosePort({ R7_PORT: '8123' }, never)).toBe(8123);
    expect(choosePort({ R7_REUSE_SERVER: '1' }, never)).toBe(8000);
    expect(choosePort({ R7_REUSE_SERVER: '1', R7_PORT: '9001' }, never)).toBe(9001);
  });

  it('rejects a port that is not one', () => {
    for (const bad of ['abc', '', '0', '70000', '80.5', '-1']) expect(() => parsePort(bad)).toThrow('R7_PORT');
    expect(parsePort('8000')).toBe(8000);
  });

  it('runs pnpm dev on 8000 and never clears .next for another port', () => {
    expect(devServerCommand(8000)).toBe('pnpm dev');
    expect(devServerCommand(51234)).toBe('pnpm exec next dev --turbopack -p 51234');
    expect(devServerCommand(51234)).not.toContain('rm ');
  });
});

describe('compareR7Capture masks', () => {
  it('reports a reference of another shape as a size mismatch, not a crash, when the footer band reaches past it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'r7-mask-'));
    const target = buildR7Targets(['grid']).find((t) => t.size === 'desktop')!;
    writeFileSync(join(dir, target.refFile), await sharp({ create: { width: 1440, height: 500, channels: 3, background: '#fff' } }).png().toBuffer());
    const png = await sharp({ create: { width: 1440, height: 900, channels: 3, background: '#fff' } }).png().toBuffer();
    const dom = { wrap: { x: 240, y: 117, width: 1200, height: 700 }, footTop: 600, rows: [], columns: [] };
    const { record } = await compareR7Capture(target, { png, httpStatus: 200, pageErrors: [], overflowX: 0, dom }, { referenceDir: dir });
    expect(record.status).toBe('ok');
    expect(record.sizeMismatch).toBe(true);
    expect(record.withinTolerance).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it('carries no cause for the song space, the phone reveal margin or the list margin T6 fixed', () => {
    const ids = R7_CAUSES.map((c) => c.id);
    const defects = R7_CAUSES.map((c) => c.defect);
    for (const id of ['song-line', 'reveal-margin', 'list-margin']) expect(ids).not.toContain(id);
    for (const defect of ['201055', '201057', '201058']) expect(defects).not.toContain(defect);
    const notes = (size: 'mobile' | 'tablet' | 'desktop') => r7ToleranceFor({ size, scene: 'grid' }).notes.map((n) => n.reason).join(' ');
    for (const size of ['mobile', 'tablet', 'desktop'] as const) {
      expect(notes(size)).not.toContain('margin 0.15em');
      expect(notes(size)).not.toContain('scroll-margin');
    }
  });

  it('carries no cause for the song wrap T6 fixed (201388), and holds the tablet scenes to ratios measured without it', () => {
    expect(R7_CAUSES.map((c) => c.id)).not.toContain('song-wrap');
    expect(R7_CAUSES.map((c) => c.defect)).not.toContain('201388');
    for (const size of ['mobile', 'tablet', 'desktop'] as const) {
      expect(r7ToleranceFor({ size, scene: 'grid' }).notes.map((n) => n.reason).join(' ')).not.toContain('Steadfast / Key D');
    }
    // Before the fix every tablet scene carried the wrap's 5% of the frame. With the song line height matching the design (#396) no tablet scene has a
    // difference of its own, so none goes past 1% (the report lists any that does under "Differences the shared causes do not account for").
    for (const [key, ratio] of Object.entries(R7_RATIOS)) if (key.startsWith('tablet-')) expect(ratio).toBeLessThan(0.01);
    expect(R7_RATIOS['tablet-grid']).toBeLessThan(0.005);
    // main's empty marker (#362, a dash where the design writes "None") adds about 0.1% to the phone Grid scene.
    expect(R7_RATIOS['mobile-grid']).toBeLessThan(0.01);
  });
});
