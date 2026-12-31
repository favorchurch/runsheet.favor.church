/** Issue 671 mock: a block of cells as the clipboard holds it, and how a pasted block is read. Mock only. */
import { extractCellUrl, htmlToPlainText } from '@/lib/richText';
import { durationInputText } from '@/lib/v3/plan/duration';
import { peopleCellText } from '@/v3/bulk/people/peopleModel';
import { DIRECTORY, SONG_LIBRARY } from './data';

export interface BlockCell {
  kind: 'title' | 'minutes' | 'people' | 'rich' | 'text';
  text: string;
  html?: string;
  people?: Array<{ key: string; value: string }>;
  song?: { id: string | number; title: string; key?: string } | null;
}
export interface Block {
  /** Set when the block was copied in Runsheet. */
  cols?: Array<{ key: string; label: string; kind: string }>;
  service?: string;
  cells: BlockCell[][];
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tsvCell = (text: string) => (/[\t\n"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text);

/** A song as text: "Morning Mercies (G)", the form a title already uses for a key. */
export const songText = (song: { title: string; key?: string }) => song.title + (song.key ? ' (' + song.key + ')' : '');

export function takeCell(column: any, activity: any, valueOf: (a: any, key: string) => string, songs: any): BlockCell {
  if (column.kind === 'title') {
    const shown = songs?.[activity.id]?.[0] ?? null;
    // The made-up songs of the fixtures have no Rock id: the library's own is used.
    const song = shown ? { id: SONG_LIBRARY.find((s) => s.title === shown.title)?.id ?? shown.id, title: shown.title, key: shown.key } : null;
    return { kind: 'title', text: activity.titleText + (song ? '\n' + songText(song) : ''), song };
  }
  if (column.kind === 'minutes') return { kind: 'minutes', text: activity.section ? '' : durationInputText(activity.durationMinutes) };
  if (column.kind === 'people') {
    const people = activity.people.map((cell: any) => ({ key: cell.key, value: valueOf(activity, cell.key) }));
    return { kind: 'people', people, text: peopleCellText(people.map((p: any) => p.value)) };
  }
  const html = valueOf(activity, column.key);
  const { contentHtml, url } = extractCellUrl(html);
  return { kind: 'rich', html, text: [htmlToPlainText(contentHtml), url].filter(Boolean).join('\n') };
}

/** Rows and columns for a spreadsheet: tabs between cells, a line a row, a cell with a line break quoted. */
export const blockTsv = (block: Block) => block.cells.map((row) => row.map((cell) => tsvCell(cell.text)).join('\t')).join('\n');

/** The same block as a table, which Sheets and Excel read with its bold and lists. It carries the block for Runsheet itself. */
export function blockHtml(block: Block): string {
  const body = block.cells
    .map((row) => '<tr>' + row.map((cell) => '<td>' + (cell.kind === 'rich' && cell.html ? extractCellUrl(cell.html).contentHtml : esc(cell.text).replace(/\n/g, '<br>')) + '</td>').join('') + '</tr>')
    .join('');
  return '<meta charset="utf-8"><table data-runsheet="' + encodeURIComponent(JSON.stringify(block)) + '"><tbody>' + body + '</tbody></table>';
}

function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

/** What the clipboard holds: Runsheet's own block when it is there, else the plain rows and columns. */
export function readClip(html: string, text: string): Block | null {
  const own = /data-runsheet="([^"]+)"/.exec(html || '');
  if (own) {
    try { return JSON.parse(decodeURIComponent(own[1])) as Block; } catch { /* fall through to the text */ }
  }
  const rows = parseTsv(text || '');
  if (rows.length === 0) return null;
  const width = Math.max(...rows.map((row) => row.length));
  return { cells: rows.map((row) => Array.from({ length: width }, (_, i) => ({ kind: 'text' as const, text: row[i] ?? '' }))) };
}

const words = (text: string) => text.toLowerCase().replace(/[.]/g, ' ').split(/\s+/).filter(Boolean);

/** A typed name against the people of Rock: one exact match is that person, anything else is asked. */
export function matchPerson(typed: string): { person?: string; candidates: string[] } {
  const name = typed.trim();
  const exact = DIRECTORY.filter((p) => p.name.toLowerCase() === name.toLowerCase());
  if (exact.length === 1) return { person: exact[0].name, candidates: [] };
  const want = words(name);
  const candidates = DIRECTORY.filter((p) => {
    const have = words(p.name);
    return want.length > 0 && want.every((w) => have.some((h) => h.startsWith(w)));
  }).map((p) => p.name);
  return { candidates };
}

/** A typed song line, "Even Here (C)": one song of that name is that song, in the key typed or its own. */
export function matchSong(typed: string): { song?: { id: string | number; title: string; key?: string }; candidates: Array<{ id: string | number; title: string; key?: string }> } {
  const m = /^(.*?)(?:\s*\(([A-G][#b]?m?(?:-[A-G][#b]?m?)*)\))?$/.exec(typed.trim());
  const title = (m?.[1] ?? typed).trim();
  const key = m?.[2];
  const exact = SONG_LIBRARY.filter((s) => s.title.toLowerCase() === title.toLowerCase());
  if (exact.length === 1) return { song: { id: exact[0].id, title: exact[0].title, key: key ?? exact[0].key }, candidates: [] };
  const want = words(title);
  return { candidates: SONG_LIBRARY.filter((s) => want.some((w) => s.title.toLowerCase().includes(w))).slice(0, 4) };
}
