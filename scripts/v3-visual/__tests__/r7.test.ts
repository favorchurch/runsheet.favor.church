import { describe, expect, it, jest } from '@jest/globals';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { R7_ALL_SCENES, R7_FOOTPRINT_SCENE, R7_TARGET_SCENES, buildR7Targets } from '../renders';
import { compareR7Capture, maskFor, r7ScenePasses, type R7Capture, type R7SceneRecord } from '../r7';
import {
  BASELINE_HEADER_PX,
  BUILD_HEADER_PX,
  EDGE_RGB,
  HEADER_RGB,
  RULE_RGB,
  SONG_LINE_PX,
  compareFootprint,
  measureFootprint,
  type Footprint,
} from '../r7Footprint';
import { buildReportMarkdown, designFacts, floorScene, ownDifferences, parseManifest, type ReportInput } from '../r7Report';
import { R7_CAUSES, R7_KNOWN_ROW_DELTAS, R7_MOBILE_DETAIL_SCENES, R7_RATIOS, r7ToleranceFor } from '../r7Tolerances';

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
    expect(tablet.notes.map((n) => n.reason).join(' ')).not.toContain('reveal margin');
    expect(r7ToleranceFor({ size: 'mobile', scene: 'grid' }).notes.map((n) => n.reason).join(' ')).toContain('12px');
    // A scene nobody listed is held to anti-aliasing noise.
    expect(r7ToleranceFor({ size: 'desktop', scene: 'not-a-scene' })).toEqual({ ratio: 0.001, notes: [] });
    for (const cause of R7_CAUSES) expect(cause.source).not.toBe('');
  });
});

describe('maskFor', () => {
  const target = (width: number) => ({ viewport: { width, height: 900, deviceScaleFactor: 1, hasTouch: false } }) as Parameters<typeof maskFor>[0];
  const dom = { wrap: { x: 240, y: 117, width: 1200, height: 518 }, footTop: 600, rows: [], columns: [] };

  it('leaves out the footer band across the table frame from 900px up', () => {
    expect(maskFor(target(1440), dom)).toEqual({ x: 240, y: 600, width: 1200, height: 35 });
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

  it('records the known row differences of the tablet baseline', () => {
    expect(R7_KNOWN_ROW_DELTAS.tablet[8].delta).toBe(3);
    expect(R7_KNOWN_ROW_DELTAS.desktop).toEqual({});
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

  it('measures a scene against the scene that holds the shared causes at its size', () => {
    expect(floorScene({ size: 'desktop', scene: 'cell-menu' })).toBe('grid');
    expect(floorScene({ size: 'mobile', scene: 'cell-menu' })).toBe('grid');
    for (const scene of R7_MOBILE_DETAIL_SCENES) expect(floorScene({ size: 'mobile', scene })).toBe('selected-cell');
    expect(floorScene({ size: 'tablet', scene: 'text-editor' })).toBe('grid');
  });

  it('lists a scene as its own difference only when it is well above that floor', () => {
    const records = [
      record('desktop', 'grid', 0.002),
      record('desktop', 'cell-menu', 0.0049),
      record('desktop', 'drag-reorder', 0.021),
      record('mobile', 'grid', 0.0127),
      record('mobile', 'selected-cell', 0.0528),
      record('mobile', 'text-editor', 0.0573),
      record('mobile', 'long-content', 0.1244),
      record('tablet', 'link-chip', 0.0681),
    ];
    const own = ownDifferences(records);
    expect(own.map((o) => o.record.size + '-' + o.record.scene)).toEqual(['mobile-long-content', 'desktop-drag-reorder']);
    expect(own[0].floorScene).toBe('selected-cell');
    expect(own[0].over).toBeCloseTo(0.0716);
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
    expect(md).toContain('Scenes captured: 3 of 93');
    expect(md).toContain('| drag-reorder | 2.10% | 3.10% | **no** |');
    expect(md).toContain('| baseline (footprint) | n/a | n/a | yes |');
    expect(md).toContain('1 of 2 results pass; 2 expected');
    expect(md).toContain('Failed: two');
    expect(md).toContain('None of the tolerances below is an approval');
    expect(md).toContain('| drag-reorder | desktop | 2.10% | 0.20% (grid) | 1.90% |');
    expect(buildReportMarkdown({ ...input, facts: { ...input.facts, manifestMatchesStamp: false, referencesMismatched: ['a.png'] } })).toContain('**not the stamped revision');
  });
});
