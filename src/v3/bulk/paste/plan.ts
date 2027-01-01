import { htmlToPlainText, legacyValueToHtml } from '@/lib/richText';
import { durationToStored } from '@/lib/v3/plan/duration';
import { SONG_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { joinSongKeys, normalizeSongKeys, splitSongKeys } from '@/v3/songs/key/model';
import { titleToStored } from '@/v3/sync/values';
import type { CellWrite } from '../block/actions';
import { cellText, type ClipBlock, type ClipCell, type ClipRow } from '../block/format';
import type { BlockRect } from '../block/model';
import { parseDuration, type CellAt } from '../cells';
import type { TableColumn } from '../layout';
import { textToRich } from '../menu/clipboard';

/**
 * The paste plan (issue 671 D): which cell of the table gets what from a block, and what is left out and why.
 * It only reads: the caller writes the plan's writes into the draft as one step.
 *
 * A block that starts in the column it was copied from lands column by column, by key. Any other goes by
 * position, so a block made of outside text, whose columns have no key, always does.
 */

export interface PasteTarget {
  rows: readonly PlanActivity[];
  table: readonly TableColumn[];
  /** The selected cell: the paste starts here. */
  at: CellAt;
  /** What a field holds, as the grid shows it. */
  value: (activity: PlanActivity, key: string) => string;
  /** A deleted row takes nothing. */
  deleted: (activity: PlanActivity) => boolean;
  /** A heading only the draft holds: it takes its title and nothing else yet. */
  unsaved: (activity: PlanActivity) => boolean;
  /** The runsheet holds a key per service (issue 251). Without it a song is written alone. */
  songKeys: boolean;
  /** The row has a key to empty, shown or stored. Without one an empty key is no change. */
  holdsKey: (activity: PlanActivity) => boolean;
}

export interface LeftOut {
  /** Names of the block's columns this service does not have. */
  columns: string[];
  /** Columns past the table's right edge. */
  narrow: number;
  /** Rows below the last activity. No activity is ever made. */
  rows: number;
  /** Cells of Duration given something that is no time. */
  times: number;
  /** Cells that take no paste of this kind. */
  cells: number;
}

export interface PastePlan {
  /** In the order they are to be made: a song before its key. */
  writes: CellWrite[];
  /** The songs written, so that they read before the runsheet does. `key` is the library's own: no write carries it. */
  songs: Array<{ id: number; title: string; key?: string }>;
  /** The pasted area: the block's first column is always in the table, so there is one. */
  area: BlockRect;
  leftOut: LeftOut;
}

/** What a cell reads as when it goes into a column of another kind: its words, which leave out a link's address. */
const words = (cell: ClipCell) => (cell.kind === 'rich' ? htmlToPlainText(legacyValueToHtml(cell.html)) : cell.kind === 'title' ? cell.title : cellText(cell));

/** Each person column takes its own; the others take, in order, the names no column matched. Null when a name has no column. */
function peopleWrites(activity: PlanActivity, values: ReadonlyArray<{ key: string; value: string }>): Array<[string, string]> | null {
  const keys = new Set(activity.people.map((cell) => cell.key));
  const spare = values.filter((entry) => entry.value && !keys.has(entry.key));
  const writes = activity.people.map((cell): [string, string] => [cell.key, (values.find((entry) => entry.key === cell.key) ?? spare.shift())?.value ?? '']);
  return spare.length > 0 ? null : writes;
}

/** Pastes one cell of the block onto one cell of the table, into `plan`. */
function pasteCell(plan: PastePlan, target: PasteTarget, activity: PlanActivity, column: TableColumn, cell: ClipCell, line: ClipRow) {
  const set = (field: string, value: string) => plan.writes.push([activity.id, field, value]);
  const refuse = () => {
    plan.leftOut.cells += 1;
  };
  const heading = activity.section !== undefined;
  // A section's title and set time take only another section's.
  if (heading && (column.kind === 'title' || column.kind === 'minutes') && !line.section) return refuse();
  // Its set time is left to the case below: a section's copy carries none, so there is nothing to refuse.
  if (column.kind !== 'title' && column.kind !== 'minutes' && heading && target.unsaved(activity)) return refuse();

  switch (column.kind) {
    case 'title': {
      const name = words(cell).replace(/\s+/g, ' ').trim();
      // An empty name leaves the name as it is.
      if (name && name !== activity.titleText) set(column.key, titleToStored(name));
      const song = cell.kind === 'title' ? cell.song : undefined;
      if (song?.id === undefined) return;
      plan.songs.push({ id: song.id, title: song.title, ...(song.original ? { key: song.original } : {}) });
      // Both are written, also when nothing differs: a changed song takes its key with it (issue 251), so the
      // key follows its song, and an empty one empties what was there.
      set(SONG_FIELD_KEY, String(song.id));
      // Rock takes only the keys of its list: one typed in a title, such as A#, is stored as the same pitch there.
      const key = joinSongKeys(normalizeSongKeys(splitSongKeys(song.key)));
      if (target.songKeys && (key || target.holdsKey(activity))) set(SONG_KEYS_FIELD_KEY, key);
      return;
    }
    case 'minutes': {
      // A set time is no duration, and a section copies none.
      const text = line.section ? '' : words(cell).trim();
      if (!text) return;
      const minutes = parseDuration(text);
      if (minutes === null) plan.leftOut.times += 1;
      else set(column.key, durationToStored(minutes));
      return;
    }
    case 'people': {
      if (cell.kind !== 'people') {
        // Names are never guessed from other words; an empty cell empties the people.
        if (words(cell).trim()) refuse();
        else for (const person of activity.people) set(person.key, '');
        return;
      }
      const writes = peopleWrites(activity, cell.values);
      if (!writes) return refuse();
      for (const [key, value] of writes) set(key, value);
      return;
    }
    case 'rich':
      set(column.key, cell.kind === 'rich' ? cell.html : textToRich(cellText(cell)));
  }
}

export function planPaste(block: ClipBlock, target: PasteTarget): PastePlan {
  const { rows, table, at } = target;
  const byKey = block.columns[0]?.key === table[at.col]?.key;
  /** Where each column of the block lands, -1 when it is left out. */
  const cols = block.columns.map((column, i) => (byKey ? table.findIndex((one) => one.key === column.key) : at.col + i < table.length ? at.col + i : -1));
  const landing = cols.filter((col) => col >= 0);
  const plan: PastePlan = {
    writes: [],
    songs: [],
    area: { r0: at.row, r1: Math.min(rows.length, at.row + block.rows.length) - 1, c0: Math.min(...landing), c1: Math.max(...landing) },
    leftOut: {
      columns: byKey ? block.columns.filter((_, i) => cols[i] < 0).map((column) => column.label) : [],
      narrow: byKey ? 0 : cols.length - landing.length,
      rows: Math.max(0, at.row + block.rows.length - rows.length),
      times: 0,
      cells: 0,
    },
  };
  block.rows.forEach((line, i) => {
    const activity = rows[at.row + i];
    if (!activity) return;
    line.cells.forEach((cell, j) => {
      if (cols[j] < 0) return;
      if (target.deleted(activity)) plan.leftOut.cells += 1;
      else pasteCell(plan, target, activity, table[cols[j]], cell, line);
    });
  });
  return plan;
}

const counted = (count: number, one: string, many: string) => count + ' ' + (count === 1 ? one : many);
const asItWas = (count: number) => (count === 1 ? 'Left as it was.' : 'Left as they were.');

/** The one note a paste leaves, its sentences in the order of the handoff's table (section 6); '' with nothing to say. */
export function pasteNote({ columns, narrow, rows, times, cells }: LeftOut): string {
  return [
    columns.length === 1 && columns[0] + ' is not in this service. It was left out.',
    columns.length > 1 && columns.join(', ') + ' are not in this service. They were left out.',
    narrow > 0 && counted(narrow, 'column', 'columns') + ' did not fit to the right.',
    rows > 0 && counted(rows, 'row', 'rows') + ' did not fit below the last activity.',
    times > 0 && counted(times, 'duration was not a time.', 'durations were not a time.') + ' ' + asItWas(times),
    cells > 0 && counted(cells, 'cell takes', 'cells take') + ' no paste. ' + asItWas(cells),
  ]
    .filter(Boolean)
    .join(' ');
}
