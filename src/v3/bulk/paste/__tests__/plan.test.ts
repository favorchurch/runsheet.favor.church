import type { PlanActivity } from '@/lib/v3/plan/types';
import type { ClipBlock, ClipCell, ClipRow } from '../../block/format';
import type { TableColumn } from '../../layout';
import { pasteNote, planPaste, type PasteTarget } from '../plan';

/* Issue 671 D: which cell gets what from a block, and what is left out and why. */

const column = (key: string, kind: TableColumn['kind'], label: string = key): TableColumn => ({ key, kind, label, width: 'team' });
const TITLE = column('ACTIVITYTITLE', 'title', 'Activity');
const MIN = column('DURATION', 'minutes', 'Duration');
const PEOPLE = column('PEOPLE', 'people', 'People');
const DETAIL = column('DESCRIPTION', 'rich', 'Detail');
const BAND = column('MAININSTRUMENT', 'rich', 'Main instrument');
const LED = column('LED WALL', 'rich', 'LED / Live screens');
const TABLE = [TITLE, MIN, PEOPLE, DETAIL, BAND, LED];

const activity = (id: number, over: Partial<PlanActivity> = {}): PlanActivity =>
  ({ id, titleText: 'Activity ' + id, durationMinutes: 5, songItemId: null, people: [{ key: 'ANCHOR', label: 'Anchor', names: [] }], ...over }) as PlanActivity;
const ROWS = [activity(1), activity(2), activity(3)];

const title = (name: string, song?: { id?: number; title: string; key?: string }): ClipCell => ({ kind: 'title', title: name, ...(song ? { song } : {}) });
const minutes = (text: string): ClipCell => ({ kind: 'minutes', text });
const people = (...values: Array<[string, string]>): ClipCell => ({ kind: 'people', values: values.map(([key, value]) => ({ key, value })) });
const rich = (html: string): ClipCell => ({ kind: 'rich', html });

/** A block of the given columns, a row per list of cells. */
const block = (columns: readonly TableColumn[], ...rows: Array<ClipCell[] | ClipRow>): ClipBlock => ({
  v: 1,
  columns: columns.map(({ key, label, kind }) => ({ key, label, kind: kind as ClipCell['kind'] })),
  rows: rows.map((row) => (Array.isArray(row) ? { cells: row } : row)),
});

const paste = (from: ClipBlock, over: Partial<PasteTarget> = {}) =>
  planPaste(from, {
    rows: ROWS,
    table: TABLE,
    at: { row: 0, col: 0 },
    value: () => '',
    deleted: () => false,
    unsaved: () => false,
    songKeys: true,
    holdsKey: () => false,
    ...over,
  });
const nothing = { columns: [], narrow: 0, rows: 0, times: 0, cells: 0 };

describe('where the columns land', () => {
  it('lands each column by key when the paste starts in the column it was copied from, and names one that is missing', () => {
    const table = [TITLE, MIN, PEOPLE, LED, DETAIL];
    const planned = paste(block([DETAIL, BAND, LED], [rich('<p>d</p>'), rich('<p>b</p>'), rich('<p>l</p>')]), { table, at: { row: 1, col: 4 } });
    expect(planned.writes).toEqual([
      [2, 'DESCRIPTION', '<p>d</p>'],
      [2, 'LED WALL', '<p>l</p>'],
    ]);
    expect(planned.leftOut).toEqual({ ...nothing, columns: ['Main instrument'] });
    // LED sits left of Detail here: the pasted area runs from it.
    expect(planned.area).toEqual({ r0: 1, r1: 1, c0: 3, c1: 4 });
  });

  it('goes by position when started in another column, and counts the columns past the edge', () => {
    const planned = paste(block([DETAIL, BAND, LED], [rich('<p>d</p>'), rich('<p>b</p>'), rich('<p>l</p>')]), { at: { row: 0, col: 4 } });
    expect(planned.writes).toEqual([
      [1, 'MAININSTRUMENT', '<p>d</p>'],
      [1, 'LED WALL', '<p>b</p>'],
    ]);
    expect(planned.leftOut).toEqual({ ...nothing, narrow: 1 });
    expect(planned.area).toEqual({ r0: 0, r1: 0, c0: 4, c1: 5 });
  });

  it('counts the rows below the last activity, and makes none', () => {
    const planned = paste(block([DETAIL], [rich('a')], [rich('b')], [rich('c')]), { at: { row: 2, col: 3 } });
    expect(planned.writes).toEqual([[3, 'DESCRIPTION', 'a']]);
    expect(planned.leftOut).toEqual({ ...nothing, rows: 2 });
    expect(planned.area).toEqual({ r0: 2, r1: 2, c0: 3, c1: 3 });
  });
});

describe('songs', () => {
  const song = { id: 911, title: 'Morning Mercies' };

  it('writes the song and then its key, also an empty key, for every row, also with the song the row holds', () => {
    const rows = [activity(1, { songItemId: 911 }), activity(2)];
    const planned = paste(block([TITLE], [title('Activity 1', song)], [title('Activity 2', { ...song, id: 912, key: 'Bb-B' })]), { rows, holdsKey: (row) => row.id === 1 });
    // The order matters: a changed song drops the key the row had (issue 251), so the key comes after.
    expect(planned.writes).toEqual([
      [1, 'SONGITEMID', '911'],
      [1, 'SONGKEYS', ''],
      [2, 'SONGITEMID', '912'],
      [2, 'SONGKEYS', 'Bb-B'],
    ]);
    expect(planned.songs).toEqual([
      { id: 911, title: 'Morning Mercies' },
      { id: 912, title: 'Morning Mercies' },
    ]);
  });

  it('writes no empty key for a row that has none to empty: nothing there would change', () => {
    expect(paste(block([TITLE], [title('Activity 1', song)])).writes).toEqual([[1, 'SONGITEMID', '911']]);
  });

  it('stores a key typed in a title as the same pitch of the list Rock takes', () => {
    const planned = paste(block([TITLE], [title('Activity 1', { ...song, key: 'A#-Cb-Bb' })]));
    expect(planned.writes).toContainEqual([1, 'SONGKEYS', 'Bb-B-Bb']);
  });

  it('leaves a key typed in the activity name where it is', () => {
    const rows = [activity(1, { titleText: 'Fast Songs (D)', songItemId: 5 })];
    // A song picked over this one would take "(D)" out of the name. A paste takes the name as the block has it.
    for (const name of ['Fast Songs (D)', '']) {
      expect(paste(block([TITLE], [title(name, { ...song, key: 'G' })]), { rows }).writes).toEqual([
        [1, 'SONGITEMID', '911'],
        [1, 'SONGKEYS', 'G'],
      ]);
    }
  });

  it('writes the song alone where the runsheet holds no key', () => {
    const planned = paste(block([TITLE], [title('New', { ...song, key: 'G' })]), { songKeys: false });
    expect(planned.writes).toEqual([
      [1, 'ACTIVITYTITLE', 'New'],
      [1, 'SONGITEMID', '911'],
    ]);
  });

  it('writes no key without its song: a cell without a song, or with one that has no id, leaves both', () => {
    const planned = paste(block([TITLE], [title('Activity 1')], [title('Activity 2', { title: 'Unknown', key: 'G' })]));
    expect(planned.writes).toEqual([]);
    expect(planned.songs).toEqual([]);
  });
});

describe('what a cell takes', () => {
  it('leaves a name as it is for an empty one, and makes a title one line, escaped', () => {
    expect(paste(block([TITLE], [title('  ')])).writes).toEqual([]);
    expect(paste(block([DETAIL], [rich('<p>Pray <strong>for</strong></p><p>&lt;all&gt;</p>')]), { at: { row: 0, col: 0 } }).writes).toEqual([
      [1, 'ACTIVITYTITLE', 'Pray for &lt;all&gt;'],
    ]);
  });

  it('counts a duration that is no time, and leaves an empty one alone', () => {
    const planned = paste(block([MIN], [minutes('soon')], [minutes('')], [minutes('2:30')]), { at: { row: 0, col: 1 } });
    expect(planned.writes).toEqual([[3, 'DURATION', '2.500000']]);
    expect(planned.leftOut).toEqual({ ...nothing, times: 1 });
  });

  it('keeps rich text with its link, and makes paragraphs of anything else', () => {
    expect(paste(block([DETAIL], [rich('<p><strong>a</strong></p>')]), { at: { row: 0, col: 3 } }).writes).toEqual([[1, 'DESCRIPTION', '<p><strong>a</strong></p>']]);
    expect(paste(block([PEOPLE], [people(['ANCHOR', 'Ana Lopez'])]), { at: { row: 0, col: 3 } }).writes).toEqual([[1, 'DESCRIPTION', '<p>Ana Lopez</p>']]);
    expect(paste(block([TITLE], [title('Fast', { id: 1, title: 'Mercies', key: 'G' })]), { at: { row: 0, col: 3 } }).writes).toEqual([
      [1, 'DESCRIPTION', '<p>Fast</p><p>Mercies (G)</p>'],
    ]);
  });

  it("keeps a cell's link on a text cell, and takes its words alone into another kind", () => {
    const link = '<a href="https://example.org/x" data-cell-url="https://example.org/x" class="runsheet-cell-link">https://example.org/x</a>';
    const linked = rich('<p>Run sheet</p>' + link);
    expect(paste(block([DETAIL], [linked]), { at: { row: 0, col: 3 } }).writes).toEqual([[1, 'DESCRIPTION', '<p>Run sheet</p>' + link]]);
    expect(paste(block([DETAIL], [linked]), { at: { row: 0, col: 0 } }).writes).toEqual([[1, 'ACTIVITYTITLE', 'Run sheet']]);
  });

  it('gives each person column its own names, and the others in order', () => {
    const rows = [activity(1, { people: [{ key: 'HOST', label: 'Host', names: [] }, { key: 'WORSHIP', label: 'Worship', names: [] }] })];
    const planned = paste(block([PEOPLE], [people(['ANCHOR', 'Ana'], ['HOST', 'Sam'])]), { rows, at: { row: 0, col: 2 } });
    expect(planned.writes).toEqual([
      [1, 'HOST', 'Sam'],
      [1, 'WORSHIP', 'Ana'],
    ]);
  });

  it('leaves a People cell that would lose a name, and one given words of another kind', () => {
    const tooMany = paste(block([PEOPLE], [people(['ANCHOR', 'Ana'], ['HOST', 'Sam'])]), { at: { row: 0, col: 2 } });
    expect(tooMany.writes).toEqual([]);
    expect(tooMany.leftOut.cells).toBe(1);
    const words = paste(block([DETAIL], [rich('<p>Ana Lopez</p>')]), { at: { row: 0, col: 2 } });
    expect(words.writes).toEqual([]);
    expect(words.leftOut.cells).toBe(1);
    const none = paste(block([PEOPLE], [people(['ANCHOR', 'Ana'])]), { rows: [activity(1, { people: [] })], at: { row: 0, col: 2 } });
    expect(none.leftOut.cells).toBe(1);
  });

  it('empties the people for an empty cell', () => {
    expect(paste(block([DETAIL], [rich('')]), { at: { row: 0, col: 2 } }).writes).toEqual([[1, 'ANCHOR', '']]);
    expect(paste(block([PEOPLE], [people(['ANCHOR', ''])]), { at: { row: 0, col: 2 } }).writes).toEqual([[1, 'ANCHOR', '']]);
  });

  it('takes nothing on a deleted row, and counts its cells', () => {
    const planned = paste(block([TITLE, MIN], [title('a'), minutes('1')], [title('b'), minutes('2')]), { deleted: (row) => row.id === 1 });
    expect(planned.writes.map(([id]) => id)).toEqual([2, 2]);
    expect(planned.leftOut).toEqual({ ...nothing, cells: 2 });
  });
});

describe('section headings', () => {
  const rows = [activity(1, { section: { kind: 'none' }, titleText: 'Worship' })];

  it("take no activity's title or duration, and take people and words", () => {
    const planned = paste(block([TITLE, MIN, PEOPLE, DETAIL], [title('MC1'), minutes('5'), people(['ANCHOR', 'Ana']), rich('<p>d</p>')]), { rows });
    expect(planned.writes).toEqual([
      [1, 'ANCHOR', 'Ana'],
      [1, 'DESCRIPTION', '<p>d</p>'],
    ]);
    expect(planned.leftOut).toEqual({ ...nothing, cells: 2 });
  });

  it("takes another heading's title, and no set time from it", () => {
    const planned = paste(block([TITLE, MIN], { section: true, cells: [title('Word'), minutes('')] }), { rows });
    expect(planned.writes).toEqual([[1, 'ACTIVITYTITLE', 'Word']]);
    expect(planned.leftOut).toEqual(nothing);
  });

  it('copies no set time onto an activity', () => {
    const planned = paste(block([MIN], { section: true, cells: [minutes('')] }), { at: { row: 0, col: 1 } });
    expect(planned.writes).toEqual([]);
    expect(planned.leftOut).toEqual(nothing);
  });

  it('takes its title alone while only the draft holds it', () => {
    const planned = paste(block([TITLE, MIN, PEOPLE], { section: true, cells: [title('Word'), minutes(''), people(['ANCHOR', 'Ana'])] }), {
      rows,
      unsaved: () => true,
    });
    expect(planned.writes).toEqual([[1, 'ACTIVITYTITLE', 'Word']]);
    expect(planned.leftOut).toEqual({ ...nothing, cells: 1 });
  });
});

describe('the note', () => {
  it('says nothing when everything fitted', () => {
    expect(pasteNote(nothing)).toBe('');
  });

  it('joins its sentences in the order of the handoff, one of each', () => {
    expect(pasteNote({ columns: ['Band notes'], narrow: 1, rows: 1, times: 1, cells: 1 })).toBe(
      'Band notes is not in this service. It was left out. 1 column did not fit to the right. 1 row did not fit below the last activity. ' +
        '1 duration was not a time. Left as it was. 1 cell takes no paste. Left as it was.',
    );
  });

  it('says them for several', () => {
    expect(pasteNote({ columns: ['A', 'B'], narrow: 2, rows: 3, times: 2, cells: 2 })).toBe(
      'A, B are not in this service. They were left out. 2 columns did not fit to the right. 3 rows did not fit below the last activity. ' +
        '2 durations were not a time. Left as they were. 2 cells take no paste. Left as they were.',
    );
  });
});
