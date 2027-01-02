import { embedCellUrl, extractCellUrl, legacyValueToHtml } from '@/lib/richText';
import { sanitizeRichText } from '@/lib/sanitizeRichText';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { safeLinkHref } from '../links/linkModel';
import { BLOCK_ATTR, type ClipBlock, type ClipCell, type ClipColumn, type ClipKind, type ClipRow, type ClipSong } from './format';

/**
 * The strict reader of a block on the clipboard. Any web page can put HTML there, so nothing of it is trusted:
 * shape, sizes, column keys and song ids are checked, rich text goes through the app's sanitiser and a cell link
 * through the link field's rule. Anything off makes the whole block no block, and the paste reads the plain text.
 */

const LIMITS = { html: 4_000_000, columns: 40, rows: 500, cells: 8_000, text: 100_000, name: 500, key: 100, people: 40 };
const KINDS: readonly ClipKind[] = ['title', 'minutes', 'people', 'rich'];
/** Names an object answers to by itself, which must never be read as a column. */
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

class NotABlock extends Error {}

const refuse = (): never => {
  throw new NotABlock();
};

type Fields = Record<string, unknown>;
const object = (value: unknown): Fields => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : refuse());
const list = (value: unknown, most: number, least = 0): unknown[] => (Array.isArray(value) && value.length >= least && value.length <= most ? value : refuse());
const text = (value: unknown, most = LIMITS.text): string => (typeof value === 'string' && value.length <= most ? value : refuse());

function columnKey(value: unknown): string {
  const key = text(value, LIMITS.key);
  return key && !RESERVED.has(key) && !/[\x00-\x1f<>"'`]/.test(key) ? key : refuse();
}

function column(value: unknown): ClipColumn {
  const from = object(value);
  const kind = KINDS.find((known) => known === from.kind) ?? refuse();
  const key = columnKey(from.key);
  if ((kind === 'title') !== (key === TITLE_FIELD_KEY) || (kind === 'minutes') !== (key === DURATION_FIELD_KEY)) refuse();
  return { key, kind, label: text(from.label, LIMITS.name) };
}

function song(value: unknown): ClipSong {
  const from = object(value);
  const read: ClipSong = { title: text(from.title, LIMITS.name) };
  if (from.id !== undefined) read.id = typeof from.id === 'number' && Number.isSafeInteger(from.id) && from.id > 0 ? from.id : refuse();
  if (from.key !== undefined) {
    const key = text(from.key, LIMITS.key);
    // The same keys a title can type, and nothing else.
    read.key = titleKeys('x (' + key + ')')?.text === key ? key : refuse();
  }
  // A label and no more: an odd one is left out, and the block is still read.
  const { original } = from;
  if (typeof original === 'string' && original.trim() && original.length <= LIMITS.key && !/[\x00-\x1f\x7f-\x9f]/.test(original)) read.original = original;
  return read;
}

function richText(value: unknown): string {
  const { contentHtml, url } = extractCellUrl(text(value));
  // Words from before the editor hold no whole tag, as the grid itself tells them apart. Sanitised as they are, a "<"
  // among them would be escaped twice, and an unclosed one such as "<band" would be dropped with all that follows.
  const clean = sanitizeRichText(/<\/?[a-z][^>]*>/i.test(contentHtml) ? contentHtml : legacyValueToHtml(contentHtml)) ?? refuse();
  // The link is checked as the link field checks it, and written back into an attribute: no quote may end it. An
  // apostrophe is a part of many addresses, and is kept encoded.
  const href = url ? safeLinkHref(url)?.replace(/'/g, '%27') : null;
  return embedCellUrl(clean, href && !/["'<>]/.test(href) ? href : null);
}

function cell(value: unknown, kind: ClipKind): ClipCell {
  const from = object(value);
  if (from.kind !== kind) refuse();
  switch (kind) {
    case 'title':
      return { kind, title: text(from.title), ...(from.song === undefined ? {} : { song: song(from.song) }) };
    case 'minutes':
      return { kind, text: text(from.text, LIMITS.key) };
    case 'people':
      return {
        kind,
        values: list(from.values, LIMITS.people).map((entry) => {
          const person = object(entry);
          return { key: columnKey(person.key), value: text(person.value) };
        }),
      };
    case 'rich':
      return { kind, html: richText(from.html) };
  }
}

function block(value: unknown): ClipBlock {
  const from = object(value);
  if (from.v !== 1) refuse();
  const columns = list(from.columns, LIMITS.columns, 1).map(column);
  if (new Set(columns.map((one) => one.key)).size !== columns.length) refuse();
  const lines = list(from.rows, LIMITS.rows, 1);
  if (lines.length * columns.length > LIMITS.cells) refuse();
  const rows = lines.map((line): ClipRow => {
    const row = object(line);
    // Present but not true is no heading and no activity: a plain row must not be made of it.
    if (row.section !== undefined && row.section !== true) refuse();
    const cells = list(row.cells, columns.length, columns.length).map((one, i) => cell(one, columns[i].kind));
    return { ...(row.section ? { section: true as const } : {}), cells };
  });
  return { v: 1, columns, rows };
}

/** The block Runsheet put on the clipboard, or null: then what is there is plain text. */
export function readBlock(html: string): ClipBlock | null {
  if (!html || html.length > LIMITS.html || !html.includes(BLOCK_ATTR)) return null;
  // Parsed, never put in the page: nothing in it runs or loads.
  const held = new DOMParser().parseFromString(html, 'text/html').querySelector('table[' + BLOCK_ATTR + ']')?.getAttribute(BLOCK_ATTR);
  if (!held) return null;
  try {
    return block(JSON.parse(decodeURIComponent(held)));
  } catch {
    // Not encoded, not JSON, or not a block.
    return null;
  }
}
