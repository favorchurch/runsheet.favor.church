import { extractCellUrl, htmlToPlainText, legacyValueToHtml } from '@/lib/richText';
import { sanitizeRichText } from '@/lib/sanitizeRichText';
import { durationInputText } from '@/lib/v3/plan/duration';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { currentServiceKeys } from '@/v3/songs/key/model';
import { peopleNames } from '@/v3/workspace/model';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { safeLinkHref } from '../links/linkModel';
import type { TableColumn } from '../layout';
import { peopleCellText } from '../people/peopleModel';
import { shownActivitySongs } from '../songs/SongLine';
import type { BlockRect } from './model';

/**
 * A block of cells on the clipboard (issue 671 E): plain text with tabs for any app, and a table for Sheets and
 * Excel whose `data-runsheet` attribute holds the block itself, so Runsheet gets people, formatting, links and
 * songs back. `readBlock` is its reader.
 */

export type ClipKind = 'title' | 'minutes' | 'people' | 'rich';

export interface ClipColumn {
  key: string;
  label: string;
  kind: ClipKind;
}

/**
 * `key` is the key the song is played in, never the library's. `original` is the library's own, carried for its label
 * alone: never written, and never in the words or the table other apps read. No `id`: the grid knows none.
 */
export interface ClipSong {
  id?: number;
  title: string;
  key?: string;
  original?: string;
}

export type ClipCell =
  | { kind: 'title'; title: string; song?: ClipSong }
  | { kind: 'minutes'; text: string }
  | { kind: 'people'; values: Array<{ key: string; value: string }> }
  | { kind: 'rich'; html: string };

export interface ClipRow {
  /** A section heading: its title and set time are no activity's. */
  section?: true;
  cells: ClipCell[];
}

export interface ClipBlock {
  v: 1;
  columns: ClipColumn[];
  rows: ClipRow[];
}

/** The attribute of the table that carries the block. */
export const BLOCK_ATTR = 'data-runsheet';

export interface BlockSources {
  rows: readonly PlanActivity[];
  columns: readonly TableColumn[];
  /** What a field holds, as the grid shows it. */
  value: (activity: PlanActivity, key: string) => string;
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  /** Someone who may only read sees people as the plan names them. */
  readOnly: boolean;
}

/** The song under an activity name, with the key it is played in. */
function songOf(activity: PlanActivity, songs: BlockSources['songs']): ClipSong | undefined {
  const [shown] = shownActivitySongs(songs?.[activity.id], activity.songItemId);
  if (!shown) return undefined;
  const id = activity.songItemId ?? Number(shown.id);
  // The key stored for this service (issue 251), else the key typed in the title. Never the library's.
  // Only a key in the form a title types: the reader takes no other, and one odd value in Rock must not lose the block.
  const key = titleKeys('x (' + currentServiceKeys(activity).text + ')')?.text;
  return { ...(Number.isSafeInteger(id) && id > 0 ? { id } : {}), title: shown.title, ...(key ? { key } : {}), ...(shown.key ? { original: shown.key } : {}) };
}

function cellOf(column: TableColumn, activity: PlanActivity, { value, songs, readOnly }: BlockSources): ClipCell {
  switch (column.kind) {
    case 'title': {
      const song = songOf(activity, songs);
      return { kind: 'title', title: activity.titleText, ...(song ? { song } : {}) };
    }
    case 'minutes':
      // A heading's set time is no duration.
      return { kind: 'minutes', text: activity.section ? '' : durationInputText(activity.durationMinutes) };
    case 'people':
      return {
        kind: 'people',
        values: activity.people.map((cell) => ({ key: cell.key, value: readOnly ? peopleNames({ people: [cell] }).join(', ') : value(activity, cell.key) })),
      };
    default:
      return { kind: 'rich', html: value(activity, column.key) };
  }
}

export function takeBlock(rect: BlockRect, sources: BlockSources): ClipBlock {
  const columns = sources.columns.slice(rect.c0, rect.c1 + 1);
  return {
    v: 1,
    columns: columns.map(({ key, label, kind }) => ({ key, label, kind: kind as ClipKind })),
    rows: sources.rows.slice(rect.r0, rect.r1 + 1).map((activity) => ({
      ...(activity.section ? { section: true as const } : {}),
      cells: columns.map((column) => cellOf(column, activity, sources)),
    })),
  };
}

/** "Morning Mercies (G)", the form a title already types a key in. */
export const songText = (song: ClipSong) => song.title + (song.key ? ' (' + song.key + ')' : '');

export function cellText(cell: ClipCell): string {
  switch (cell.kind) {
    case 'title':
      return cell.title + (cell.song ? '\n' + songText(cell.song) : '');
    case 'minutes':
      return cell.text;
    case 'people':
      return peopleCellText(cell.values.map((entry) => entry.value));
    case 'rich': {
      const { contentHtml, url } = extractCellUrl(cell.html);
      // A value from before the editor (**bold**, raw line breaks) copies as the cell shows it.
      return [htmlToPlainText(legacyValueToHtml(contentHtml)), url].filter(Boolean).join('\n');
    }
  }
}

/** A tab, line break or quote inside a cell is quoted, so a spreadsheet keeps it one cell. */
const quoted = (text: string) => (/[\t\n\r"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text);

/** Tabs between cells and a line a row. One cell alone is its own text, as a copied cell always was. */
export function blockText(block: ClipBlock): string {
  if (block.rows.length === 1 && block.columns.length === 1) return cellText(block.rows[0].cells[0]);
  return block.rows.map((row) => row.cells.map((cell) => quoted(cellText(cell))).join('\t')).join('\n');
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A line break that stays inside its cell: Excel starts a new row at any other, and at a paragraph or list. */
const BREAK = '<br style="mso-data-placement:same-cell">';

const isList = (node: Node) => node.nodeName === 'UL' || node.nodeName === 'OL';

/** Stored rich text as one cell's worth of inline HTML: paragraphs and list items become lines, bold stays bold. */
function inlineHtml(node: Node, depth: number): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '');
  if (!(node instanceof Element)) return '';
  if (node.nodeName === 'BR') return BREAK;
  if (isList(node)) {
    return Array.from(node.children)
      .map((item, i) => {
        const marker = '\xa0\xa0'.repeat(depth) + (node.nodeName === 'OL' ? i + 1 + '. ' : '• ');
        return marker + linesOf(item, depth + 1);
      })
      .join(BREAK);
  }
  if (node.nodeName === 'P' || node.nodeName === 'DIV') return linesOf(node, depth);
  const inner = Array.from(node.childNodes, (child) => inlineHtml(child, depth)).join('');
  const tag = node.nodeName.toLowerCase();
  const attrs = ['style', 'href'].map((name) => (node.hasAttribute(name) ? ' ' + name + '="' + escapeHtml(node.getAttribute(name) ?? '') + '"' : '')).join('');
  return '<' + tag + attrs + '>' + inner + '</' + tag + '>';
}

/** The children of a cell, paragraph or list item: each paragraph and list on a line of its own. */
function linesOf(parent: Element, depth: number): string {
  const lines: string[] = [];
  let open = false;
  for (const child of Array.from(parent.childNodes)) {
    const block = child.nodeName === 'P' || child.nodeName === 'DIV' || isList(child);
    const html = inlineHtml(child, depth);
    if (block || !open) lines.push(html);
    else lines[lines.length - 1] += html;
    open = !block;
  }
  return lines.join(BREAK);
}

function cellHtml(cell: ClipCell): string {
  const plain = () => escapeHtml(cellText(cell)).replace(/\n/g, BREAK);
  if (cell.kind !== 'rich') return plain();
  const { contentHtml, url } = extractCellUrl(cell.html);
  const clean = sanitizeRichText(legacyValueToHtml(contentHtml));
  if (clean === null) return plain();
  const body = linesOf(new DOMParser().parseFromString(clean, 'text/html').body, 0);
  const href = url ? safeLinkHref(url) : null;
  const link = href ? '<a href="' + escapeHtml(href) + '">' + escapeHtml(href) + '</a>' : '';
  return [body, link].filter(Boolean).join(BREAK);
}

export function blockHtml(block: ClipBlock): string {
  const body = block.rows.map((row) => '<tr>' + row.cells.map((cell) => '<td>' + cellHtml(cell) + '</td>').join('') + '</tr>').join('');
  return '<meta charset="utf-8"><table ' + BLOCK_ATTR + '="' + encodeURIComponent(JSON.stringify(block)) + '"><tbody>' + body + '</tbody></table>';
}

/** Both forms of a copy. */
export const clipData = (block: ClipBlock) => ({ text: blockText(block), html: blockHtml(block) });
