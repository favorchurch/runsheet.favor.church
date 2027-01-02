import { DURATION_HINT } from '../cells';
import type { TableColumn } from '../layout';
import { PEOPLE_PASTE_HINT, TITLE_PASTE_HINT, clipboardShortcut, pasteInto, textToRich } from '../menu/clipboard';

/* Issue 351 M5 (C16): what each kind of cell takes from words copied in another app, and the shortcuts. */

const TITLE: TableColumn = { key: 'TITLE', label: 'Activity', kind: 'title', width: 'act' };
const MIN: TableColumn = { key: 'DURATION', label: 'Duration', kind: 'minutes', width: 'min' };
const PEOPLE: TableColumn = { key: 'PEOPLE', label: 'People', kind: 'people', width: 'ppl' };
const DETAIL: TableColumn = { key: 'DESCRIPTION', label: 'Detail', kind: 'rich', width: 'detail' };

describe('pasteInto', () => {
  it('makes plain text into paragraphs, escaped', () => {
    expect(pasteInto(DETAIL, 'a < b\n\nnext')).toEqual({ writes: [['DESCRIPTION', '<p>a &lt; b</p><p>next</p>']] });
    expect(textToRich('')).toBe('');
  });
  it('takes a duration in Duration and refuses anything else', () => {
    expect(pasteInto(MIN, '1:02:30')).toEqual({ writes: [['DURATION', '62.500000']] });
    expect(pasteInto(MIN, '7')).toEqual({ writes: [['DURATION', '7']] });
    expect(pasteInto(MIN, 'Doors Open')).toEqual({ problem: DURATION_HINT });
  });
  it('takes no People from words', () => {
    expect(pasteInto(PEOPLE, 'Ana Lopez')).toEqual({ problem: PEOPLE_PASTE_HINT });
  });
  it('refuses an empty title', () => {
    expect(pasteInto(TITLE, '  \n ')).toEqual({ problem: TITLE_PASTE_HINT });
  });
  it('makes a title one line, stored escaped', () => {
    expect(pasteInto(TITLE, ' Pray\nfor <all> ')).toEqual({ writes: [['TITLE', 'Pray for &lt;all&gt;']] });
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
