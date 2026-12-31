/**
 * @jest-environment jsdom
 */
import { blockHtml, type ClipBlock } from '../../block/format';
import { forgetCopy, keepCopy, pasteSource, readClipboard } from '../source';

/* Issue 671 D: what a paste puts in, from the clipboard or from the last copy here. */

const block = (html: string): ClipBlock => ({ v: 1, columns: [{ key: 'DESCRIPTION', label: 'Detail', kind: 'rich' }], rows: [{ cells: [{ kind: 'rich', html }] }] });
const MINE = block('<p>mine</p>');
const THEIRS = block('<p>theirs</p>');

const clipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });

beforeEach(() => forgetCopy());
afterEach(() => {
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe('pasteSource', () => {
  it('takes the block the clipboard carries, also over the last copy here', () => {
    keepCopy(MINE, 'mine');
    expect(pasteSource({ html: blockHtml(THEIRS), text: 'mine' })).toEqual({ block: THEIRS });
  });

  it('takes words copied elsewhere since the last copy here', () => {
    keepCopy(MINE, 'mine');
    expect(pasteSource({ html: '<p>from a page</p>', text: 'from a page' })).toEqual({ text: 'from a page' });
  });

  it('takes the last copy here when the clipboard still has its words, with the line breaks of any system', () => {
    keepCopy(MINE, 'a\nb');
    expect(pasteSource({ html: '', text: 'a\r\nb' })).toEqual({ block: MINE });
  });

  it('takes the last copy here when the browser gives nothing, and nothing with no copy', () => {
    expect(pasteSource(null)).toBeNull();
    expect(pasteSource({ html: '', text: '' })).toBeNull();
    keepCopy(MINE, 'mine');
    expect(pasteSource(null)).toEqual({ block: MINE });
  });
});

describe('readClipboard', () => {
  const item = (forms: Record<string, string>) => ({ types: Object.keys(forms), getType: async (type: string) => ({ text: async () => forms[type] }) });

  it('reads both forms', async () => {
    clipboard({ read: async () => [item({ 'text/plain': 'a', 'text/html': '<b>a</b>' })] });
    await expect(readClipboard()).resolves.toEqual({ html: '<b>a</b>', text: 'a' });
  });

  it('reads the words alone where both forms are refused', async () => {
    clipboard({ read: async () => Promise.reject(new Error('refused')), readText: async () => 'words' });
    await expect(readClipboard()).resolves.toEqual({ html: '', text: 'words' });
  });

  it('gives null where the browser refuses both, or has no clipboard', async () => {
    clipboard({ read: async () => Promise.reject(new Error('refused')), readText: async () => Promise.reject(new Error('refused')) });
    await expect(readClipboard()).resolves.toBeNull();
    delete (navigator as { clipboard?: unknown }).clipboard;
    await expect(readClipboard()).resolves.toBeNull();
  });
});
