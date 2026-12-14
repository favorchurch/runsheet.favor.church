/**
 * Packs captured side-by-side PNGs, summary JSON, and a disposition index into
 * `OFFICE_ARTIFACTS/` (<= 24 regular files, <= 10 MB each) so reviewers can inspect
 * every render in `executor-artifacts/` without relying on git-ignored `.scratch/`.
 *
 * Usage:
 *   TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/v3-visual/artifacts.ts
 */
import { existsSync } from 'fs';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import { isCaptureFailure, type RenderCaptureRecord, type VisualRunSummary } from './capture';
import { isMaterialCapture, noteForCapture } from './report';

export const OFFICE_MAX_ARTIFACT_FILES = 24;
export const OFFICE_MAX_ARTIFACT_BYTES = 10 * 1024 * 1024;
const DEFAULT_TARGET_SHEET_BYTES = 9 * 1024 * 1024;
const HEADER_HEIGHT = 28;
const TILE_GAP = 12;
const SHEET_PADDING = 12;

export interface PackArtifactsOptions {
  visualDir: string;
  outDir: string;
  summaryPath: string;
  maxFiles: number;
  maxBytes: number;
  targetSheetBytes: number;
}

export interface PackedSheetRecord {
  filename: string;
  bytes: number;
  kind: 'material' | 'parity';
  renderIds: string[];
}

export interface PackArtifactsResult {
  files: Array<{ filename: string; bytes: number }>;
  sheets: PackedSheetRecord[];
  renderToSheet: Record<string, string>;
  totalBytes: number;
}

interface SheetGroupSpec {
  kind: 'material' | 'parity';
  slug: string;
  columns: number;
  maxPerSheet: number;
  records: RenderCaptureRecord[];
}

export function parseArtifactArgs(
  argv: string[],
  cwd: string = process.cwd(),
): PackArtifactsOptions {
  const visualDir = join(cwd, '.scratch', 'f781f495', 'visual');
  const opts: PackArtifactsOptions = {
    visualDir,
    outDir: join(cwd, 'OFFICE_ARTIFACTS'),
    summaryPath: join(visualDir, 'summary.json'),
    maxFiles: OFFICE_MAX_ARTIFACT_FILES,
    maxBytes: OFFICE_MAX_ARTIFACT_BYTES,
    targetSheetBytes: DEFAULT_TARGET_SHEET_BYTES,
  };
  let summaryOverride: string | null = null;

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
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
      const next = argv[++i];
      if (!next.trim() || next.startsWith('--')) throw new Error(`${flag} requires a value`);
      return next;
    };

    switch (flag) {
      case '--visual-dir':
        opts.visualDir = takeValue();
        break;
      case '--summary':
        summaryOverride = takeValue();
        break;
      case '--out-dir':
        opts.outDir = takeValue();
        break;
      default:
        throw new Error(`Unknown argument: ${raw}`);
    }
  }

  opts.summaryPath = summaryOverride ?? join(opts.visualDir, 'summary.json');
  return opts;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export { isMaterialCapture as isMaterialRecord };

function formatPct(ratio: number | null): string {
  return ratio === null ? 'n/a' : `${(ratio * 100).toFixed(2)}%`;
}

function makeLabelBannerSvg(width: number, record: RenderCaptureRecord, note: string): Buffer {
  const rev6Part = record.rev6DiffRatio === null ? '' : ` | rev6: ${formatPct(record.rev6DiffRatio)}`;
  const routePart = record.routeId ? `/dev/v3/${record.routeId}` : 'missing';
  const maxChars = Math.max(40, Math.floor((width - 24) / 7.2));
  const rawText = `${record.id} | ${routePart} | ${record.viewport} | diff: ${formatPct(record.diffRatio)}${rev6Part} | ${note}`;
  const clipped = rawText.length > maxChars ? `${rawText.slice(0, maxChars - 3)}...` : rawText;

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEADER_HEIGHT}">`,
    `<rect width="${width}" height="${HEADER_HEIGHT}" fill="#1c2419"/>`,
    `<text x="10" y="19" font-family="ui-monospace, Menlo, Monaco, monospace" font-size="13" font-weight="700" fill="#f3f6f1">${escapeXml(clipped)}</text>`,
    '</svg>',
  ].join('');
  return Buffer.from(svg, 'utf8');
}

async function renderContactSheet(
  records: RenderCaptureRecord[],
  sideBySideDir: string,
  columns: number,
  maxBytes: number,
  allowPalette: boolean,
): Promise<Buffer> {
  const loaded = await Promise.all(
    records.map(async (record) => {
      const imgPath = join(sideBySideDir, `${record.id}.png`);
      if (!existsSync(imgPath)) {
        throw new Error(`Missing side-by-side PNG for ${record.id}: ${imgPath}`);
      }
      const buffer = await readFile(imgPath);
      const meta = await sharp(buffer).metadata();
      const width = meta.width ?? 0;
      const height = meta.height ?? 0;
      if (!width || !height) {
        throw new Error(`Invalid PNG dimensions for ${record.id}: ${imgPath}`);
      }
      return { record, buffer, width, height, note: noteForCapture(record) };
    }),
  );

  const colCount = Math.max(1, Math.min(columns, loaded.length));
  const rows: Array<typeof loaded> = [];
  for (let i = 0; i < loaded.length; i += colCount) {
    rows.push(loaded.slice(i, i + colCount));
  }

  const colWidths = new Array<number>(colCount).fill(0);
  const rowHeights = rows.map((row) => {
    let maxH = 0;
    row.forEach((tile, colIdx) => {
      colWidths[colIdx] = Math.max(colWidths[colIdx], tile.width);
      maxH = Math.max(maxH, tile.height + HEADER_HEIGHT);
    });
    return maxH;
  });

  const canvasWidth =
    SHEET_PADDING * 2 +
    colWidths.reduce((sum, w) => sum + w, 0) +
    TILE_GAP * Math.max(0, colCount - 1);
  const canvasHeight =
    SHEET_PADDING * 2 +
    rowHeights.reduce((sum, h) => sum + h, 0) +
    TILE_GAP * Math.max(0, rows.length - 1);

  const composites: sharp.OverlayOptions[] = [];
  let y = SHEET_PADDING;
  rows.forEach((row, rowIdx) => {
    let x = SHEET_PADDING;
    row.forEach((tile, colIdx) => {
      composites.push({
        input: makeLabelBannerSvg(tile.width, tile.record, tile.note),
        left: x,
        top: y,
      });
      composites.push({
        input: tile.buffer,
        left: x,
        top: y + HEADER_HEIGHT,
      });
      x += colWidths[colIdx] + TILE_GAP;
    });
    y += rowHeights[rowIdx] + TILE_GAP;
  });

  const buildBase = () =>
    sharp({
      create: {
        width: canvasWidth,
        height: canvasHeight,
        channels: 4,
        background: { r: 237, g: 240, b: 235, alpha: 255 },
      },
    }).composite(composites);

  const fastBuf = await buildBase().png({ compressionLevel: 6 }).toBuffer();
  if (fastBuf.length <= maxBytes || !allowPalette) return fastBuf;

  const compressedBuf = await buildBase().png({ compressionLevel: 9, palette: true }).toBuffer();
  return compressedBuf;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function renderGroupWithBudget(
  spec: SheetGroupSpec,
  sideBySideDir: string,
  targetBytes: number,
  maxBytes: number,
): Promise<Array<{ records: RenderCaptureRecord[]; buffer: Buffer }>> {
  const initialBatches = chunkArray(spec.records, spec.maxPerSheet);
  const queue = [...initialBatches];
  const outputs: Array<{ records: RenderCaptureRecord[]; buffer: Buffer }> = [];

  while (queue.length > 0) {
    const batch = queue.shift()!;
    const buffer = await renderContactSheet(
      batch,
      sideBySideDir,
      spec.columns,
      maxBytes,
      batch.length === 1,
    );
    if (buffer.length > targetBytes && batch.length > 1) {
      // Keep as many renders as the target allows (with headroom) so sheets fill up and the file count stays small.
      const keep = Math.min(batch.length - 1, Math.max(1, Math.floor((batch.length * targetBytes * 0.9) / buffer.length)));
      queue.unshift(batch.slice(keep));
      queue.unshift(batch.slice(0, keep));
      continue;
    }
    if (buffer.length > maxBytes) {
      throw new Error(
        `Artifact sheet ${spec.kind}-${spec.slug} (${batch.map((r) => r.id).join(',')}) exceeds maxBytes (${buffer.length} > ${maxBytes})`,
      );
    }
    outputs.push({ records: batch, buffer });
  }

  return outputs;
}

function buildGroupSpecs(captures: RenderCaptureRecord[]): SheetGroupSpec[] {
  const okCaptures = captures.filter((c) => c.status === 'ok');
  const specs: SheetGroupSpec[] = [];

  const pushBucket = (kind: 'material' | 'parity', bucket: RenderCaptureRecord[]) => {
    const mobile = bucket.filter((c) => c.viewport === '390x844@2x');
    const desktop = bucket.filter((c) => c.viewport === '1440x900@1x');
    const other = bucket.filter((c) => c.viewport !== '390x844@2x' && c.viewport !== '1440x900@1x');

    if (mobile.length > 0) specs.push({ kind, slug: 'mobile', columns: 2, maxPerSheet: 15, records: mobile });
    if (desktop.length > 0) specs.push({ kind, slug: 'desktop', columns: 1, maxPerSheet: 9, records: desktop });
    if (other.length > 0) specs.push({ kind, slug: 'other', columns: 1, maxPerSheet: 14, records: other });
  };

  pushBucket('material', okCaptures.filter((c) => isMaterialCapture(c)));
  pushBucket('parity', okCaptures.filter((c) => !isMaterialCapture(c)));
  return specs;
}

function buildCaptureIndexText(
  summary: VisualRunSummary,
  sheets: PackedSheetRecord[],
  renderToSheet: Record<string, string>,
  hasStandaloneT02: boolean,
): string {
  const okCount = summary.captures.filter((c) => c.status === 'ok' && !c.sizeMismatch).length;
  const missing = summary.captures.filter((c) => c.status === 'missing-route');
  const material = summary.captures.filter((c) => isMaterialCapture(c));
  const failures = summary.captures.filter(isCaptureFailure);

  const lines: string[] = [
    'V3 Visual Parity Artifact Index',
    `generatedAt: ${summary.generatedAt}`,
    `baseUrl: ${summary.baseUrl}`,
    `threshold: ${summary.threshold}/255`,
    `totalTargets: ${summary.captures.length}`,
    `capturedOk: ${okCount}`,
    `missingRoutes: ${missing.length} (${missing.map((m) => m.id).join(', ')})`,
    `failures: ${failures.length}`,
    `materialOrMissingDispositions: ${material.length}`,
    ...(hasStandaloneT02 ? ['standaloneDefect: 01-defect-T02-side-by-side.png'] : []),
    '',
    'Contact Sheets ([reference | actual | diff] at 100% native resolution):',
    ...sheets.map(
      (s) => `  ${s.filename} (${s.kind}, ${(s.bytes / 1024 / 1024).toFixed(2)} MB): ${s.renderIds.join(', ')}`,
    ),
    '',
    'Missing Routes (not in fixtureRegistry):',
    ...missing.map((m) => `  ${m.id} (${m.viewport}): ${noteForCapture(m)}`),
    '',
    'All Captured Targets:',
    ...summary.captures
      .filter((c) => c.status === 'ok')
      .map((c) => {
        const sheet = renderToSheet[c.id] ?? 'unmapped';
        const kind = isMaterialCapture(c) ? 'MATERIAL' : 'PARITY  ';
        const rev6 = c.rev6DiffRatio === null ? '-' : formatPct(c.rev6DiffRatio);
        return `  ${kind} ${c.id.padEnd(6)} ${c.viewport.padEnd(13)} diff=${formatPct(c.diffRatio).padStart(6)} rev6=${rev6.padStart(6)} sheet=${sheet} | ${noteForCapture(c)}`;
      }),
    '',
  ];

  return lines.join('\n');
}

export async function packOfficeArtifacts(opts: PackArtifactsOptions): Promise<PackArtifactsResult> {
  const rawSummary = await readFile(opts.summaryPath, 'utf8');
  const summary = JSON.parse(rawSummary) as VisualRunSummary;
  const sideBySideDir = join(opts.visualDir, 'side-by-side');

  await rm(opts.outDir, { recursive: true, force: true });
  await mkdir(opts.outDir, { recursive: true });

  const specs = buildGroupSpecs(summary.captures);
  const sheets: PackedSheetRecord[] = [];
  const renderToSheet: Record<string, string> = {};
  const writtenFiles: Array<{ filename: string; bytes: number }> = [];

  const summaryOut = Buffer.from(rawSummary, 'utf8');
  if (summaryOut.length > opts.maxBytes) {
    throw new Error(`Summary JSON exceeds maxBytes (${summaryOut.length} > ${opts.maxBytes})`);
  }
  await writeFile(join(opts.outDir, '00-visual-summary.json'), summaryOut);
  writtenFiles.push({ filename: '00-visual-summary.json', bytes: summaryOut.length });

  const t02Path = join(sideBySideDir, 'T02.png');
  const hasMaterialT02 = summary.captures.some(
    (c) => c.id === 'T02' && c.status === 'ok' && isMaterialCapture(c),
  );
  const hasStandaloneT02 = hasMaterialT02 && existsSync(t02Path);
  if (hasStandaloneT02) {
    const t02Buf = await readFile(t02Path);
    if (t02Buf.length > opts.maxBytes) {
      throw new Error(`T02 side-by-side exceeds maxBytes (${t02Buf.length} > ${opts.maxBytes})`);
    }
    await writeFile(join(opts.outDir, '01-defect-T02-side-by-side.png'), t02Buf);
    writtenFiles.push({ filename: '01-defect-T02-side-by-side.png', bytes: t02Buf.length });
  }

  let sheetIndex = 2;
  for (const spec of specs) {
    const rendered = await renderGroupWithBudget(
      spec,
      sideBySideDir,
      opts.targetSheetBytes,
      opts.maxBytes,
    );
    for (let i = 0; i < rendered.length; i++) {
      const part = rendered[i];
      const prefix = String(sheetIndex++).padStart(2, '0');
      const filename = `${prefix}-${spec.kind}-${spec.slug}-${i + 1}.png`;
      await writeFile(join(opts.outDir, filename), part.buffer);
      const ids = part.records.map((r) => r.id);
      for (const id of ids) renderToSheet[id] = filename;
      sheets.push({ filename, bytes: part.buffer.length, kind: spec.kind, renderIds: ids });
      writtenFiles.push({ filename, bytes: part.buffer.length });
    }
  }

  const indexBuf = Buffer.from(
    buildCaptureIndexText(summary, sheets, renderToSheet, hasStandaloneT02),
    'utf8',
  );
  if (indexBuf.length > opts.maxBytes) {
    throw new Error(`Capture index exceeds maxBytes (${indexBuf.length} > ${opts.maxBytes})`);
  }
  await writeFile(join(opts.outDir, '00-capture-index.txt'), indexBuf);
  writtenFiles.push({ filename: '00-capture-index.txt', bytes: indexBuf.length });

  if (writtenFiles.length > opts.maxFiles) {
    throw new Error(
      `Packed artifact count ${writtenFiles.length} exceeds Office limit of ${opts.maxFiles} files`,
    );
  }

  const totalBytes = writtenFiles.reduce((sum, f) => sum + f.bytes, 0);
  return { files: writtenFiles, sheets, renderToSheet, totalBytes };
}

async function main(): Promise<void> {
  const opts = parseArtifactArgs(process.argv.slice(2));
  const result = await packOfficeArtifacts(opts);
  console.log(
    `Packed ${result.files.length} files (${(result.totalBytes / 1024 / 1024).toFixed(2)} MB total) into ${opts.outDir}`,
  );
  for (const file of result.files) {
    console.log(`  ${file.filename}: ${(file.bytes / 1024 / 1024).toFixed(2)} MB`);
  }
}

const invokedAsCli = /(?:^|[\\/])artifacts(?:\.(?:ts|js))?$/.test(process.argv[1] || '');
if (invokedAsCli) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
