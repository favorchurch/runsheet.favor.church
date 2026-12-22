import type { PlanActivity } from '@/lib/v3/plan/types';
import { DURATION_HINT } from '../cells';
import type { TableColumn } from '../layout';
import { PEOPLE_PASTE_HINT, TITLE_PASTE_HINT, clipboardShortcut, copyCell, pasteInto, textToRich, type CellClip } from '../menu/clipboard';

/* Issue 351 M5 (C16): what Cut, Copy and Paste carry between cells, and what each kind of cell takes. */

const TITLE: TableColumn = { key: 'TITLE', label: 'Activity', kind: 'title', width: 'act' };
const MIN: TableColumn = { key: 'DURATION', label: 'Duration', kind: 'minutes', width: 'min' };
const PEOPLE: TableColumn = { key: 'PEOPLE', label: 'People', kind: 'people', width: 'ppl' };
const DETAIL: TableColumn = { key: 'DESCRIPTION', label: 'Detail', kind: 'rich', width: 'detail' };

const activity = (over: Partial<PlanActivity> = {}): PlanActivity =>
  ({
    id: 1,
    titleText: 'MC1',
    durationMinutes: 2.5,
    people: [
      { key: 'ANCHOR', label: 'Anchor / Preacher', names: [] },
      { key: 'HOST', label: 'Host', names: [] },
    ],
    ...over,
  }) as PlanActivity;
const VALUES: Record<string, string> = { DESCRIPTION: '<p><strong>Welcome</strong> &amp; invite</p>', ANCHOR: 'Ana Lopez', HOST: 'Sam Tan (guest)' };
const valueOf = (_: PlanActivity, key: string) => VALUES[key] ?? '';

describe('copyCell', () => {
  it('copies a text cell with its formatting and its plain text', () => {
    expect(copyCell(DETAIL, activity(), valueOf)).toEqual({ kind: 'rich', html: VALUES.DESCRIPTION, text: 'Welcome & invite' });
  });
  it('copies a title, and a duration as it is typed', () => {
    expect(copyCell(TITLE, activity(), valueOf)).toEqual({ kind: 'text', text: 'MC1' });
    expect(copyCell(MIN, activity(), valueOf)).toEqual({ kind: 'text', text: '2:30' });
  });
  it('copies People as each person column holds it', () => {
    expect(copyCell(PEOPLE, activity(), valueOf)).toEqual({
      kind: 'people',
      values: [
        { key: 'ANCHOR', value: 'Ana Lopez' },
        { key: 'HOST', value: 'Sam Tan (guest)' },
      ],
      text: 'Ana Lopez, Sam Tan (guest)',
    });
  });
});

describe('pasteInto', () => {
  const rich: CellClip = { kind: 'rich', html: VALUES.DESCRIPTION, text: 'Welcome & invite' };
  it('keeps formatting from text cell to text cell', () => {
    expect(pasteInto(DETAIL, activity(), rich)).toEqual({ writes: [['DESCRIPTION', VALUES.DESCRIPTION]] });
  });
  it('makes plain text into paragraphs, escaped', () => {
    expect(pasteInto(DETAIL, activity(), { kind: 'text', text: 'a < b\n\nnext' })).toEqual({ writes: [['DESCRIPTION', '<p>a &lt; b</p><p>next</p>']] });
    expect(textToRich('')).toBe('');
  });
  it('takes a duration in Duration and refuses anything else', () => {
    expect(pasteInto(MIN, activity(), { kind: 'text', text: '1:02:30' })).toEqual({ writes: [['DURATION', '62.500000']] });
    expect(pasteInto(MIN, activity(), { kind: 'text', text: '7' })).toEqual({ writes: [['DURATION', '7']] });
    expect(pasteInto(MIN, activity(), { kind: 'text', text: 'Doors Open' })).toEqual({ problem: DURATION_HINT });
    expect(pasteInto(MIN, activity(), rich)).toEqual({ problem: DURATION_HINT });
  });
  it('takes People only from a People cell, column by column', () => {
    expect(pasteInto(PEOPLE, activity(), rich)).toEqual({ problem: PEOPLE_PASTE_HINT });
    expect(pasteInto(PEOPLE, activity(), { kind: 'text', text: 'Ana Lopez' })).toEqual({ problem: PEOPLE_PASTE_HINT });
    const people = copyCell(PEOPLE, activity(), valueOf)!;
    expect(pasteInto(PEOPLE, activity({ id: 2 }), people)).toEqual({
      writes: [
        ['ANCHOR', 'Ana Lopez'],
        ['HOST', 'Sam Tan (guest)'],
      ],
    });
    // An activity with other person columns takes them in order.
    const other = activity({ id: 3, people: [{ key: 'WORSHIP', label: 'Worship', names: [] }] });
    expect(pasteInto(PEOPLE, other, people)).toEqual({ writes: [['WORSHIP', 'Ana Lopez']] });
  });
  it('fills columns without a match from the values no column matched, never one value twice', () => {
    const people = copyCell(PEOPLE, activity(), valueOf)!;
    const other = activity({ id: 4, people: [{ key: 'HOST', label: 'Host', names: [] }, { key: 'WORSHIP', label: 'Worship', names: [] }] });
    expect(pasteInto(PEOPLE, other, people)).toEqual({
      writes: [
        ['HOST', 'Sam Tan (guest)'],
        ['WORSHIP', 'Ana Lopez'],
      ],
    });
  });
  it('refuses an empty title', () => {
    expect(pasteInto(TITLE, activity(), { kind: 'rich', html: '', text: '' })).toEqual({ problem: TITLE_PASTE_HINT });
    expect(pasteInto(TITLE, activity(), { kind: 'text', text: '  \n ' })).toEqual({ problem: TITLE_PASTE_HINT });
  });
  it('makes a title one line, stored escaped', () => {
    expect(pasteInto(TITLE, activity(), { kind: 'text', text: ' Pray\nfor <all> ' })).toEqual({ writes: [['TITLE', 'Pray for &lt;all&gt;']] });
  });
});

describe('clipboardShortcut', () => {
  const press = (key: string, more: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; code: string }> = {}) =>
    clipboardShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...more });
  it('reads Ctrl or Cmd with X, C and V', () => {
    expect(press('x', { ctrlKey: true })).toBe('cut');
    expect(press('c', { metaKey: true })).toBe('copy');
    expect(press('V', { ctrlKey: true })).toBe('paste');
    expect(press('с', { ctrlKey: true, code: 'KeyC' })).toBe('copy');
  });
  it('leaves other keys alone', () => {
    expect(press('c')).toBeNull();
    expect(press('c', { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(press('c', { ctrlKey: true, altKey: true })).toBeNull();
    expect(press('z', { ctrlKey: true })).toBeNull();
  });
});
