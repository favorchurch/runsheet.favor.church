import sharp from 'sharp';

/**
 * The Bulk edit table's footprint, read from a screenshot (R7 design W1): where its column rules and row rules
 * sit, and how tall the header is. The baseline scene is compared this way and not pixel by pixel, because the
 * design's baseline is today's Bulk edit (a format strip above the table, a "View only" note in the People header,
 * no song lines) and the build is not meant to look like it, only to keep its footprint.
 *
 * Both sides are read from pixels so the same reader sees both. It looks for the grid's 1px rule colour and for the
 * header's bottom edge, which is a 1px line of the ink colour (both are tokens.css values, see RULE_RGB and EDGE_RGB).
 */
export type Rgb = readonly [number, number, number];

/** --rule: the hairline between cells. */
export const RULE_RGB: Rgb = [198, 209, 193];
/** --ink: the 1px line under the header row. */
export const EDGE_RGB: Rgb = [18, 20, 17];
/** The header row's fill (--bg tinted), which also marks where the table starts on the left. */
export const HEADER_RGB: Rgb = [216, 226, 212];

/** A line counts when this share of the row or column it runs along is the rule colour. */
const COVERAGE = 0.9;
const CHANNEL_SLACK = 3;

export interface Footprint {
  /** First x of the header row: where the table starts (the Activity column is pinned there). */
  tableLeft: number;
  /** First y of the header row. */
  headerTop: number;
  /** The header row's height, its bottom edge line included. */
  headerHeight: number;
  /** x of each column's right rule, left to right (Activity's right edge is a shadow, not a rule, so it is not here). */
  columnEdges: number[];
  /** y of each row's bottom rule, top to bottom. */
  rowEdges: number[];
  /** Height of each row: from the header's edge to the first rule, then rule to rule. */
  rowHeights: number[];
}

interface Raster {
  width: number;
  height: number;
  data: Buffer;
}

async function raster(png: Buffer): Promise<Raster> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

function near(img: Raster, x: number, y: number, rgb: Rgb): boolean {
  const o = (y * img.width + x) * 3;
  return (
    Math.abs(img.data[o] - rgb[0]) <= CHANNEL_SLACK &&
    Math.abs(img.data[o + 1] - rgb[1]) <= CHANNEL_SLACK &&
    Math.abs(img.data[o + 2] - rgb[2]) <= CHANNEL_SLACK
  );
}

/** Share of a horizontal run [x0, x1) on row y that is this colour. */
function rowShare(img: Raster, y: number, x0: number, x1: number, rgb: Rgb): number {
  let n = 0;
  for (let x = x0; x < x1; x++) if (near(img, x, y, rgb)) n++;
  return n / Math.max(1, x1 - x0);
}

function columnShare(img: Raster, x: number, y0: number, y1: number, rgb: Rgb): number {
  let n = 0;
  for (let y = y0; y < y1; y++) if (near(img, x, y, rgb)) n++;
  return n / Math.max(1, y1 - y0);
}

/** Runs of adjacent hits collapse to the first one (a rule is 1px, but resampling can smear it). */
function collapse(hits: number[]): number[] {
  return hits.filter((hit, i) => i === 0 || hit !== hits[i - 1] + 1);
}

/**
 * Reads the footprint of a Bulk edit screenshot, or throws when there is no table in it. Rows are read down to `bottom` (the
 * footer's top at the widths that show the footer band, issue 360): a row the footer cuts off has no bottom rule to measure.
 */
export async function measureFootprint(png: Buffer, bottom?: number): Promise<Footprint> {
  const img = await raster(png);
  const { width } = img;
  const height = Math.min(img.height, Math.max(0, Math.round(bottom ?? img.height)));

  // The header's bottom edge is the first row of the screen that is mostly the ink colour beside a header fill.
  let edgeY = -1;
  let edgeStart = 0;
  for (let y = 0; y < height && edgeY < 0; y++) {
    // Ink lines also run under the app's own header: require the table's header fill just above the line.
    if (y === 0 || rowShare(img, y, 0, width, EDGE_RGB) < 0.3) continue;
    let fill = 0;
    let first = -1;
    for (let x = 0; x < width; x++) {
      if (near(img, x, y - 1, HEADER_RGB)) {
        fill++;
        if (first < 0) first = x;
      }
    }
    if (fill / Math.max(1, width - first) > 0.8 && first >= 0) {
      edgeY = y;
      edgeStart = first;
    }
  }
  if (edgeY < 0) throw new Error('No Bulk edit header found in the screenshot');

  // The header starts under the position bar's hairline: walk up through the header fill.
  let headerTop = edgeY;
  while (headerTop > 0 && near(img, edgeStart + 2, headerTop - 1, HEADER_RGB)) headerTop--;
  const tableLeft = edgeStart;

  // Row rules run the width of the table below the header.
  const rowHits: number[] = [];
  for (let y = edgeY + 1; y < height; y++) if (rowShare(img, y, tableLeft, width, RULE_RGB) >= COVERAGE) rowHits.push(y);
  const rowEdges = collapse(rowHits);
  const lastEdge = rowEdges.at(-1) ?? edgeY + 1;

  // Column rules run the height of the rows.
  const colHits: number[] = [];
  for (let x = tableLeft; x < width; x++) if (columnShare(img, x, edgeY + 1, lastEdge, RULE_RGB) >= COVERAGE) colHits.push(x);
  const columnEdges = collapse(colHits);

  const rowHeights = rowEdges.map((edge, i) => edge - (i === 0 ? edgeY : rowEdges[i - 1]));
  return { tableLeft, headerTop, headerHeight: edgeY - headerTop + 1, columnEdges, rowEdges, rowHeights };
}

export interface FootprintOptions {
  /** Rows of the build's table that carry a song line, which the design makes taller by SONG_LINE_PX. */
  songRows: readonly number[];
  /** What a song line that wraps to a second line adds beyond one line (R7 DESIGN W1 gives one line). Where the design wraps it, at tablet width. */
  songWrapPx?: number;
  /** How far a measured edge or height may differ from the target and still be the same footprint. */
  slackPx?: number;
  /** Rows known to differ from the baseline, by row index: how much, and why. Listed in the comparison, not counted as a problem. */
  knownRowDeltas?: Readonly<Record<number, { delta: number; reason: string }>>;
}

/** What a song line adds to a row (R7 DESIGN W1). */
export const SONG_LINE_PX = 23;
/** What the second line of a wrapped song adds: the design's tablet Grid scene has its Slow Songs row at 96px, the baseline's 55px row plus 23 plus this. */
export const SONG_WRAP_LINE_PX = 18;
/** The design's baseline header is 47px (a "View only" note under People), the build's is 44px (W1). */
export const BASELINE_HEADER_PX = 47;
export const BUILD_HEADER_PX = 44;

export interface FootprintComparison {
  ok: boolean;
  /** Each way the footprints disagree, in words. */
  problems: string[];
  /** Per compared column rule: the build's x, the reference's x. */
  columnEdges: Array<{ actual: number; reference: number }>;
  /** Per compared row: the build's height, the reference's, and the most a song line may add (23). */
  rowHeights: Array<{ row: number; actual: number; reference: number; allowed: number; known?: string }>;
  header: { actual: number; reference: number };
}

/** Compares the build's footprint with the design baseline's: same column rules, same rows (plus a song line), 44px header. */
export function compareFootprint(actual: Footprint, reference: Footprint, options: FootprintOptions): FootprintComparison {
  const slack = options.slackPx ?? 1;
  const problems: string[] = [];

  if (actual.tableLeft !== reference.tableLeft) problems.push('Table starts at x=' + actual.tableLeft + ', the design at x=' + reference.tableLeft);

  const columnEdges = reference.columnEdges.map((edge, i) => ({ actual: actual.columnEdges[i] ?? Number.NaN, reference: edge }));
  if (actual.columnEdges.length < reference.columnEdges.length) problems.push('Column rules: ' + actual.columnEdges.length + ' in the build, ' + reference.columnEdges.length + ' in the design');
  for (const edge of columnEdges) {
    if (!(Math.abs(edge.actual - edge.reference) <= slack)) problems.push('Column rule at x=' + edge.actual + ', the design at x=' + edge.reference);
  }

  // Rows are read above the same line in both images, but a song line pushes the build's rows down and the 3px of header it saves
  // pulls them up: one row more or less at the bottom is the same table. Two is a table that lost or gained rows.
  if (actual.columnEdges.length > reference.columnEdges.length) problems.push('Column rules: ' + actual.columnEdges.length + ' in the build, ' + reference.columnEdges.length + ' in the design');
  if (Math.abs(actual.rowHeights.length - reference.rowHeights.length) > 1) problems.push('Row rules: ' + actual.rowHeights.length + ' in the build, ' + reference.rowHeights.length + ' in the design');
  const rows = Math.min(actual.rowHeights.length, reference.rowHeights.length);
  const rowHeights = Array.from({ length: rows }, (_, row) => ({
    row,
    actual: actual.rowHeights[row],
    reference: reference.rowHeights[row],
    allowed: options.songRows.includes(row) ? SONG_LINE_PX + (options.songWrapPx ?? 0) : 0,
    ...(options.knownRowDeltas?.[row] ? { known: options.knownRowDeltas[row].reason } : {}),
  }));
  if (rows < 3) problems.push('Only ' + rows + ' row rule(s) to compare');
  // A song line adds at most its own height: the row is as tall as its tallest cell, so a taller cell elsewhere takes part of it.
  for (const r of rowHeights) {
    const delta = r.actual - r.reference - (options.knownRowDeltas?.[r.row]?.delta ?? 0);
    if (delta < -slack || delta > r.allowed + slack) {
      problems.push('Row ' + (r.row + 1) + ' is ' + r.actual + 'px, the design ' + r.reference + 'px' + (r.allowed ? ' plus up to the song line ' + r.allowed + 'px' : ''));
    }
  }

  const header = { actual: actual.headerHeight, reference: reference.headerHeight };
  if (header.actual !== BUILD_HEADER_PX) problems.push('Header row is ' + header.actual + 'px, not ' + BUILD_HEADER_PX + 'px');
  if (header.reference !== BASELINE_HEADER_PX) problems.push('The design baseline header reads ' + header.reference + 'px, not ' + BASELINE_HEADER_PX + 'px');

  return { ok: problems.length === 0, problems, columnEdges, rowHeights, header };
}
