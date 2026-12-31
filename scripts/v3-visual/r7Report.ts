/**
 * Turns what the R7 specs left under <out> (tests/bulk-r7: scenes/*.json and PNGs, checks/*.json) into the acceptance report
 * for issue 351 and the files Office hands to the reviewers.
 *
 *   TS_NODE_ESM=false pnpm exec ts-node --transpile-only --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-visual/r7Report.ts [--out <dir>] [--artifacts <dir>]
 *
 * It writes <out>/report.md and <out>/summary.json, and packs report.md, summary.json, checks.json and contact sheets of the
 * scenes (the design, the build and the difference, side by side) into <artifacts> (OFFICE_ARTIFACTS by default, at most 24 files).
 */
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { join, resolve, sep } from 'path';
import sharp from 'sharp';
import { R7_ALL_SCENES, R7_SIZES, R7_TARGET_SCENES, buildR7Targets, hasR7520Reference, r7ReferencePath } from './renders';
import {
  R7_DESIGN_DIR,
  R7_OUT_DIR,
  R7_STAMPED_MANIFEST_HASH,
  R7_STRICT_RATIO,
  r7SceneDir,
  r7SceneKey,
  sha256File,
  type R7SceneRecord,
} from './r7';
import { R7_CAUSES, R7_KNOWN_ROW_DELTAS, r7SceneCauses } from './r7Tolerances';

export const OFFICE_MAX_FILES = 24;
export const OFFICE_MAX_BYTES = 10 * 1024 * 1024;

/** A scene beyond this much over the size's Grid scene has a difference of its own, one the shared causes do not account for. */
export const R7_OWN_DIFFERENCE = 0.005;

const SIZE_ORDER = ['desktop', 'tablet', 'mobile'] as const;
type Size = (typeof SIZE_ORDER)[number];

export interface CheckResult {
  section: string;
  label: string;
  pass: boolean;
  note?: unknown;
}

export interface RunFacts {
  commit: string;
  branch: string;
  dirty: boolean;
  manifestHash: string | null;
  manifestMatchesStamp: boolean;
  /** Evidence files the manifest lists, how many of the ones this run used match their hash. */
  referencesChecked: number;
  referencesMismatched: string[];
  generatedAt: string;
}

/** The scene records under <out>/scenes. */
export function readSceneRecords(outDir: string = R7_OUT_DIR): R7SceneRecord[] {
  const dir = r7SceneDir(outDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as R7SceneRecord);
}

/** The check results under <out>/checks, by section. */
export function readCheckResults(outDir: string = R7_OUT_DIR): CheckResult[] {
  const dir = join(outDir, 'checks');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as CheckResult[]);
}

/** "<sha256>  ./path" lines of the design's MANIFEST.sha256, by path. */
export function parseManifest(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = /^([0-9a-f]{64})\s+\.?\/?(.+)$/.exec(line.trim());
    if (match) entries.set(match[2], match[1]);
  }
  return entries;
}

/** The design's revision hash, and whether the references this run compared against are the files the stamp listed. */
export function designFacts(designDir: string = R7_DESIGN_DIR, files: readonly string[] = []): Pick<RunFacts, 'manifestHash' | 'manifestMatchesStamp' | 'referencesChecked' | 'referencesMismatched'> {
  const manifestPath = join(designDir, 'MANIFEST.sha256');
  const manifestHash = sha256File(manifestPath);
  const entries = existsSync(manifestPath) ? parseManifest(readFileSync(manifestPath, 'utf8')) : new Map<string, string>();
  const mismatched: string[] = [];
  let checked = 0;
  for (const file of files) {
    const expected = entries.get('evidence/' + file);
    if (!expected) {
      mismatched.push(file + ' (not in the manifest)');
      continue;
    }
    checked++;
    if (sha256File(join(designDir, 'evidence', file)) !== expected) mismatched.push(file);
  }
  return { manifestHash, manifestMatchesStamp: manifestHash === R7_STAMPED_MANIFEST_HASH, referencesChecked: checked, referencesMismatched: mismatched };
}

function git(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

export function runFacts(cwd: string = resolve(__dirname, '../..'), files: readonly string[] = []): RunFacts {
  return {
    commit: git(['rev-parse', 'HEAD'], cwd) || 'unknown',
    branch: git(['branch', '--show-current'], cwd) || 'unknown',
    dirty: git(['status', '--porcelain', '--', 'src', 'scripts', 'tests'], cwd) !== '',
    ...designFacts(R7_DESIGN_DIR, files),
    generatedAt: new Date().toISOString(),
  };
}

const pct = (ratio: number | null, digits = 2) => (ratio === null ? 'n/a' : (ratio * 100).toFixed(digits) + '%');

/** The scene that holds the shared causes at each size: every other scene is measured against it. */
export const R7_FLOOR_SCENE = 'grid';

/** The scenes whose difference is more than the Grid scene's at their size (the shared causes) by R7_OWN_DIFFERENCE. */
export function ownDifferences(records: readonly R7SceneRecord[]): Array<{ record: R7SceneRecord; floor: number; over: number }> {
  const diff = new Map(records.filter((r) => r.diffRatio !== null).map((r) => [r.size + '-' + r.scene, r.diffRatio as number]));
  return records
    .filter((r) => r.kind === 'compared' && r.diffRatio !== null)
    .map((record) => {
      const floor = diff.get(record.size + '-' + R7_FLOOR_SCENE);
      return floor === undefined ? null : { record, floor, over: (record.diffRatio as number) - floor };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && x.over > R7_OWN_DIFFERENCE)
    .sort((a, b) => b.over - a.over);
}

export interface ReportInput {
  records: R7SceneRecord[];
  checks: CheckResult[];
  facts: RunFacts;
  /** The 102 results of the design's script, by section: what the port has to record. */
  expectedChecks: Record<string, readonly string[]>;
}

export function buildReportMarkdown(input: ReportInput): string {
  const { records, checks, facts } = input;
  const byKey = new Map(records.map((r) => [r.size + '-' + r.scene, r]));
  const compared = records.filter((r) => r.kind === 'compared');
  const within = compared.filter((r) => r.withinTolerance);
  const footprint = records.filter((r) => r.kind === 'footprint');
  const errors = records.filter((r) => r.status !== 'ok');
  const pageErrors = records.filter((r) => r.pageErrors.length > 0);
  const overflow = records.filter((r) => (r.overflowX ?? 0) > 0);
  const out: string[] = [];

  out.push('# Bulk edit R7 acceptance (issue 351, T7)', '');
  out.push('| | |', '|---|---|');
  out.push('| Commit | `' + facts.commit + '`' + (facts.dirty ? ' (working tree had uncommitted changes under src, scripts or tests)' : '') + ' on `' + facts.branch + '` |');
  out.push('| Design revision | sha256 of R7/MANIFEST.sha256 = `' + (facts.manifestHash ?? 'not found') + '` (' + (facts.manifestMatchesStamp ? 'the stamped revision' : '**not the stamped revision `' + R7_STAMPED_MANIFEST_HASH + '`**') + ') |');
  out.push(
    '| Design captures | ' + facts.referencesChecked + ' evidence PNGs used, each checked against its line in the manifest' + (facts.referencesMismatched.length ? '; **not matching: ' + facts.referencesMismatched.join(', ') + '**' : '; all match') + ' |',
  );
  out.push('| Captured from | the fixture gallery, /dev/v3/R7-<scene>, with V3_FIXTURE_GALLERY=1 on a local dev server. The gallery is off on Vercel and in a production build (guard.ts), so none of this ran against a deployment. |');
  const fixtureRows = byKey.get('desktop-grid')?.rows ?? [];
  out.push(
    '| Fixture data | The build renders its own fixture plan (src/v3/live-edit/fixtures), the design its synthetic one. Layout, sizes and wording are compared, not names or counts. The Grid scene at 1440 holds ' + fixtureRows.length + ' activity rows' + (fixtureRows.length ? ': ' + fixtureRows.map((r) => r.title).join(', ') : '') + '. |',
  );
  out.push('| Sizes | ' + SIZE_ORDER.map((s) => R7_SIZES[s].viewport.width + 'x' + R7_SIZES[s].viewport.height).join(', ') + ' |', '');

  out.push('## Result', '');
  out.push('- Scenes captured: ' + records.length + ' of ' + R7_ALL_SCENES.length * SIZE_ORDER.length + ' (' + R7_ALL_SCENES.length + ' scenes at ' + SIZE_ORDER.length + ' sizes). Errors: ' + errors.length + '. Page errors: ' + pageErrors.length + '. Sideways overflow: ' + overflow.length + '.');
  out.push('- The ' + R7_TARGET_SCENES.length + ' designed scenes, compared as targets: ' + within.length + ' of ' + compared.length + ' within the tolerance recorded for them. A pixel counts as different when a colour channel is off by more than 16.');
  out.push('- Baseline, footprint only (DESIGN W1): ' + footprint.filter((r) => r.withinTolerance).length + ' of ' + footprint.length + ' sizes match.');
  const checkPass = checks.filter((c) => c.pass).length;
  out.push('- Browser checks (port of R7/tools/checks.mjs): ' + checkPass + ' of ' + checks.length + ' results pass; ' + Object.values(input.expectedChecks).reduce((n, labels) => n + labels.length, 0) + ' expected.');
  out.push('', '**None of the tolerances below is an approval.** Each lists a difference between the build and the stamped design. Each is a defect to fix or, for Rico, a difference to accept with a new stamp.', '');

  out.push('## Where the differences come from', '');
  for (const cause of R7_CAUSES) {
    const where = cause.scenes ? cause.scenes.join(', ') + ' at ' : 'every listed scene at ';
    out.push('- **' + cause.id + '** (' + where + cause.sizes.join(', ') + '). ' + cause.reason + ' Source: ' + cause.source + '.' + (cause.defect ? ' Raised as defect:' + cause.defect + '.' : ''));
  }
  out.push('');

  out.push('## Scenes, by size', '', 'Difference is the share of the frame, outside the masked footer band, with a colour channel off by more than 16. A scene not listed in r7Tolerances.ts is held to ' + pct(R7_STRICT_RATIO, 1) + '.', '');
  for (const size of SIZE_ORDER) {
    const viewport = R7_SIZES[size].viewport;
    out.push('### ' + size + ' ' + viewport.width + 'x' + viewport.height, '', '| Scene | Difference | Tolerance | Within | Masked |', '|---|---|---|---|---|');
    for (const scene of R7_ALL_SCENES) {
      const r = byKey.get(size + '-' + scene);
      if (!r) out.push('| ' + scene + ' | not captured | | no | |');
      else if (r.kind === 'footprint') out.push('| ' + scene + ' (footprint) | n/a | n/a | ' + (r.withinTolerance ? 'yes' : '**no**') + ' | |');
      else out.push('| ' + scene + ' | ' + pct(r.diffRatio) + ' | ' + pct(r.tolerance?.ratio ?? null) + ' | ' + (r.withinTolerance ? 'yes' : '**no**') + ' | ' + pct(r.maskedShare, 1) + ' |');
    }
    out.push('');
  }

  const own = ownDifferences(records);
  out.push('## Differences the shared causes do not account for', '');
  if (own.length === 0) out.push('None: every scene is within ' + pct(R7_OWN_DIFFERENCE, 1) + ' of the Grid scene at its size, which holds the shared causes.');
  else {
    out.push(
      'These scenes differ from the design by more than ' + pct(R7_OWN_DIFFERENCE, 1) + ' above the Grid scene at their size, which carries the shared causes. Each has a cause of its own, measured in the browser, and the defect raised for it. Each is an open item: fix it, or it goes back to Rico for a new stamp.',
      '',
      '| Scene | Size | Difference | Grid scene | Over | Cause (defect) |',
      '|---|---|---|---|---|---|',
    );
    for (const { record, floor, over } of own) {
      const causes = r7SceneCauses(record).map((c) => c.id + (c.defect ? ' (defect:' + c.defect + ')' : ''));
      out.push('| ' + record.scene + ' | ' + record.size + ' | ' + pct(record.diffRatio) + ' | ' + pct(floor) + ' | ' + pct(over) + ' | ' + (causes.length ? causes.join(', ') : '**none stated**') + ' |');
    }
  }
  out.push('');

  out.push('## Baseline footprint (DESIGN W1)', '', 'Column rules equal the design baseline\'s, row heights equal them except rows with a song line (up to 23px taller, 41px where the song wraps as the design does at tablet width), and the header is 44px against the baseline\'s 47px (the "View only" note is gone). Rows are read above the footer band.', '');
  for (const r of footprint) {
    const f = r.footprint;
    if (!f) continue;
    out.push(
      '- **' + r.size + '**: ' + (f.ok ? 'matches' : 'does not match') + '. Header ' + f.header.actual + 'px (design ' + f.header.reference + 'px). ' + f.columnEdges.length + ' column rules compared. ' + f.rowHeights.length + ' rows compared, ' + f.rowHeights.filter((x) => x.allowed).length + ' with a song line.' + (f.problems.length ? ' Problems: ' + f.problems.join('; ') : ''),
    );
    for (const row of f.rowHeights.filter((x) => x.known)) out.push('  - Row ' + (row.row + 1) + ' is ' + row.actual + 'px, the design ' + row.reference + 'px. Known: ' + row.known);
  }
  const known = SIZE_ORDER.flatMap((size) => Object.entries(R7_KNOWN_ROW_DELTAS[size]).map(([row, d]) => ({ size, row: Number(row), ...d })));
  if (known.length) out.push('', 'Known row differences recorded in r7Tolerances.ts: ' + known.map((k) => k.size + ' row ' + (k.row + 1) + ' +' + k.delta + 'px').join(', ') + '.');
  out.push('');

  out.push('## Browser checks', '', 'The design\'s checks.mjs has 100 ok(...) call sites and its evidence/checks.json holds 102 results. One call site is the catch-all "RUN ABORTED" record, which only runs when the script itself throws, so a passing run has 99 call sites. One call site (\'Menu stays off cell ...\') sits in a loop over four cells and records four results: 99 - 1 + 4 = 102. The port records the same 102 labels, by section, and asserts each section recorded exactly its labels.', '', '| Section | Pass | Results | Expected |', '|---|---|---|---|');
  for (const [section, labels] of Object.entries(input.expectedChecks)) {
    const results = checks.filter((c) => c.section === section);
    out.push('| ' + section + ' | ' + results.filter((c) => c.pass).length + ' | ' + results.length + ' | ' + labels.length + ' |');
  }
  const failed = checks.filter((c) => !c.pass);
  if (failed.length) out.push('', 'Failed: ' + failed.map((c) => c.label).join('; '));
  out.push('');
  return out.join('\n');
}

// ---- Office artifacts

const HEADER = 22;
const MIN_TILE_WIDTH = 240;
const TILE_HEIGHT = 380;
const GAP = 10;
const PER_SHEET: Record<Size, { cols: number; rows: number }> = { mobile: { cols: 4, rows: 4 }, tablet: { cols: 3, rows: 4 }, desktop: { cols: 1, rows: 4 } };

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function label(text: string, width: number): Promise<Buffer> {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + HEADER + '"><rect width="100%" height="100%" fill="#111"/><text x="6" y="16" font-family="Arial, sans-serif" font-size="13" fill="#fff">' + escapeXml(text) + '</text></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** One tile: the design, the build and the difference (or the build alone for Baseline) at a common height, under a label. */
async function tile(record: R7SceneRecord, dir: string, refDir?: string): Promise<{ png: Buffer; width: number }> {
  const key = r7SceneKey(record);
  const target = buildR7Targets([record.scene]).find((t) => t.size === record.size)!;
  const panels = [r7ReferencePath(target, refDir), join(dir, key + '.actual.png'), join(dir, key + '.diff.png')].filter((p) => existsSync(p));
  const images = await Promise.all(panels.map((p) => sharp(p).resize({ height: TILE_HEIGHT }).png().toBuffer({ resolveWithObject: true })));
  // A scene with no image at all (it errored, and the design's capture is missing) still gets a tile with its label.
  const width = Math.max(MIN_TILE_WIDTH, images.reduce((n, i) => n + i.info.width, 0) + GAP * Math.max(0, images.length - 1));
  const text = record.scene + ' · ' + record.size + ' · ' + (record.kind === 'footprint' ? 'footprint ' + (record.withinTolerance ? 'matches' : 'DIFFERS') : pct(record.diffRatio) + ' of ' + pct(record.tolerance?.ratio ?? null) + (record.withinTolerance ? '' : ' OVER'));
  let left = 0;
  const composites = images.map((i) => {
    const c = { input: i.data, left, top: HEADER };
    left += i.info.width + GAP;
    return c;
  });
  const png = await sharp({ create: { width, height: HEADER + TILE_HEIGHT, channels: 3, background: '#f0f' } })
    .composite([{ input: await label(text, width), left: 0, top: 0 }, ...composites])
    .png()
    .toBuffer();
  return { png, width };
}

export interface PackResult {
  files: Array<{ name: string; bytes: number }>;
}

/** Contact sheets (design | build | difference) of every scene, then report.md, summary.json and checks.json: at most OFFICE_MAX_FILES files. */
export async function packArtifacts(outDir: string, artifactsDir: string, records: R7SceneRecord[], reportMd: string, summary: unknown, checks: CheckResult[], refDir?: string): Promise<PackResult> {
  assertSafeArtifactsDir(artifactsDir, outDir);
  rmSync(artifactsDir, { recursive: true, force: true });
  mkdirSync(artifactsDir, { recursive: true });
  const dir = r7SceneDir(outDir);
  const files: PackResult['files'] = [];
  const write = (name: string, data: Buffer | string) => {
    writeFileSync(join(artifactsDir, name), data);
    files.push({ name, bytes: Buffer.byteLength(data) });
  };
  write('report.md', reportMd);
  write('summary.json', JSON.stringify(summary, null, 1));
  write('checks.json', JSON.stringify(checks, null, 1));

  for (const size of SIZE_ORDER) {
    const scenes = R7_ALL_SCENES.map((scene) => records.find((r) => r.size === size && r.scene === scene)).filter((r): r is R7SceneRecord => Boolean(r));
    const { cols, rows } = PER_SHEET[size];
    const perSheet = cols * rows;
    for (let start = 0, n = 1; start < scenes.length; start += perSheet, n++) {
      const tiles = await Promise.all(scenes.slice(start, start + perSheet).map((r) => tile(r, dir, refDir)));
      const colWidth = Math.max(...tiles.map((t) => t.width));
      const width = cols * colWidth + GAP * (cols - 1);
      const rowCount = Math.ceil(tiles.length / cols);
      const height = rowCount * (HEADER + TILE_HEIGHT) + GAP * (rowCount - 1);
      const sheet = await sharp({ create: { width, height, channels: 3, background: '#f0f' } })
        .composite(tiles.map((t, i) => ({ input: t.png, left: (i % cols) * (colWidth + GAP), top: Math.floor(i / cols) * (HEADER + TILE_HEIGHT + GAP) })))
        .png({ compressionLevel: 9 })
        .toBuffer();
      write(size + '-' + scenes[start].scene + '-to-' + scenes[Math.min(start + perSheet, scenes.length) - 1].scene + '.png', sheet);
      void n;
    }
  }
  if (files.length > OFFICE_MAX_FILES) throw new Error('Packed ' + files.length + ' files, Office takes ' + OFFICE_MAX_FILES);
  const big = files.find((f) => f.bytes > OFFICE_MAX_BYTES);
  if (big) throw new Error(big.name + ' is ' + big.bytes + ' bytes, Office takes ' + OFFICE_MAX_BYTES);
  return { files };
}

export function arg(name: string, argv: string[]): string | undefined {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) throw new Error(name + ' needs a directory');
  return value;
}

/** The folder packArtifacts clears must be a place of its own: never the results it reads, the repo, the working directory or a parent of any. */
export function assertSafeArtifactsDir(artifactsDir: string, outDir: string, repoRoot: string = resolve(__dirname, '../..')): void {
  const target = resolve(artifactsDir);
  const contains = (parent: string, child: string) => child === parent || child.startsWith(parent + sep);
  for (const protectedDir of [resolve(outDir), resolve(repoRoot), resolve(process.cwd())]) {
    if (contains(target, protectedDir)) throw new Error('Refusing to clear ' + target + ': it holds ' + protectedDir);
  }
  if (contains(resolve(outDir), target)) throw new Error('Refusing to clear ' + target + ': it is inside the results folder ' + resolve(outDir));
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const outDir = resolve(arg('--out', argv) ?? R7_OUT_DIR);
  const artifactsDir = resolve(arg('--artifacts', argv) ?? join(resolve(__dirname, '../..'), 'OFFICE_ARTIFACTS'));
  const records = readSceneRecords(outDir);
  if (records.length === 0) throw new Error('No scene records under ' + r7SceneDir(outDir) + ': run the scenes spec first');
  const checks = readCheckResults(outDir);
  const labels = (await import('../../tests/bulk-r7/labels')).R7_CHECK_SECTIONS as Record<string, readonly string[]>;
  // The stamp lists the original captures only: the 520 pictures are the repo's own (renders.ts).
  const facts = runFacts(undefined, [...new Set(records.filter((r) => !hasR7520Reference(r)).map((r) => r.refFile))]);
  const markdown = buildReportMarkdown({ records, checks, facts, expectedChecks: labels });
  writeFileSync(join(outDir, 'report.md'), markdown);
  const summary = { facts, scenes: records.map(({ rows, columns, ...rest }) => rest), checks: { total: checks.length, passed: checks.filter((c) => c.pass).length } };
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
  const packed = await packArtifacts(outDir, artifactsDir, records, markdown, summary, checks);
  console.log('Report: ' + join(outDir, 'report.md'));
  console.log('Artifacts (' + packed.files.length + ' files): ' + artifactsDir);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
