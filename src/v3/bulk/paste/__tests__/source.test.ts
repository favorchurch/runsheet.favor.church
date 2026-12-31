/**
 * @jest-environment jsdom
 */
import { blockHtml, type ClipBlock } from '../../block/format';
import { PASTE_EVENT_MS, blockContent, forgetCopy, keepCopy, pasteKeyWait, pasteSource, readClipboard } from '../source';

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

  it('pastes no old copy over a picture, a file or markup without words', () => {
    keepCopy(MINE, 'mine');
    expect(pasteSource({ html: '', text: '', other: true })).toBeNull();
    expect(pasteSource({ html: '<img src="x.png">', text: '' })).toBeNull();
  });

  it('takes the last copy here when the browser gives nothing, and nothing with no copy', () => {
    expect(pasteSource(null)).toBeNull();
    expect(pasteSource({ html: '', text: '' })).toBeNull();
    keepCopy(MINE, 'mine');
    expect(pasteSource(null)).toEqual({ block: MINE });
  });
});

it('tells a copy kept here and the same block read from the clipboard as one content', () => {
  // A value from before the editor: the reader turns it into the editor's own form.
  const kept = block('a <band b');
  const read = pasteSource({ html: blockHtml(kept), text: '' });
  expect(read).not.toEqual({ block: kept });
  expect(blockContent((read as { block: ClipBlock }).block)).toBe(blockContent(kept));
  expect(blockContent(kept)).not.toBe(blockContent(MINE));
});

it('waits for the paste event only after a real key, and longer for Cmd', () => {
  expect(pasteKeyWait({ isTrusted: true, metaKey: true })).toBe(PASTE_EVENT_MS);
  expect(pasteKeyWait({ isTrusted: true, metaKey: false })).toBe(0);
  expect(pasteKeyWait({ isTrusted: false, metaKey: true })).toBeNull();
});

describe('readClipboard', () => {
  const item = (forms: Record<string, string>) => ({ types: Object.keys(forms), getType: async (type: string) => ({ text: async () => forms[type] }) });

  it('reads both forms', async () => {
    clipboard({ read: async () => [item({ 'text/plain': 'a', 'text/html': '<b>a</b>' })] });
    await expect(readClipboard()).resolves.toEqual({ html: '<b>a</b>', text: 'a' });
  });

  it('says when the clipboard also holds something that is no text', async () => {
    clipboard({ read: async () => [item({ 'image/png': '' })] });
    await expect(readClipboard()).resolves.toEqual({ html: '', text: '', other: true });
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
