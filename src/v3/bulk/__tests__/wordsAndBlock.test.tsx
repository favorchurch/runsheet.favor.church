/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { Harness, clearMedia, mockMedia } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/bulk/words/styles', () => ({}), { virtual: true });

const box = (top: number, left: number, width: number, height: number) => ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => '' }) as DOMRect;
beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  // jsdom lays nothing out: the table has a room and the words stand in it, so the small bar has somewhere to show.
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.classList.contains('v3-bk-wrap') ? box(0, 0, 1000, 700) : box(0, 0, 0, 0);
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Range.prototype.getBoundingClientRect = () => box(300, 300, 80, 18);
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(async () => {
  // An open cell holds a history entry: unmounting goes back, and that must land before the next test opens a cell.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 50));
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
  delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
  delete (Range.prototype as unknown as Record<string, unknown>).getClientRects;
  jest.restoreAllMocks();
});

// Two Detail cells with words, one above the other.
const UPPER = '6:4';
const LOWER = '7:4';
const cell = (at: string) => document.querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const marked = () => Array.from(document.querySelectorAll('[data-rg]'), (el) => el.getAttribute('data-cell'));
const tools = () => screen.queryByRole('toolbar', { name: 'Format the selected words' });
const dot = () => screen.queryByRole('button', { name: 'Drag to change where the selection ends', hidden: true });

function selectBlock() {
  fireEvent.mouseDown(cell(UPPER), { button: 0 });
  fireEvent.click(cell(UPPER));
  fireEvent.keyDown(cell(UPPER), { key: 'ArrowDown', shiftKey: true });
  expect(marked()).toEqual([UPPER, LOWER]);
}
/** Opens a cell as a person does, and answers with its editor once the editor holds the focus. */
async function openCell(at: string): Promise<Editor> {
  fireEvent.doubleClick(cell(at));
  await waitFor(() => expect(cell(at).querySelector('.ProseMirror')).toHaveFocus());
  return (cell(at).querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
}
const selectWords = (editor: Editor) => act(() => void editor.commands.setTextSelection({ from: 1, to: 5 }));
const escape = (editor: Editor) => act(async () => void fireEvent.keyDown(editor.view.dom, { key: 'Escape' }));

describe('words selected in an open cell beside a block of cells (issue 671)', () => {
  it.each([
    ['the cell the block started from', UPPER, LOWER],
    ['another cell of the block', LOWER, UPPER],
  ])('Ctrl+B and the bar format those words only in %s', async (_name, at, other) => {
    render(<Harness />);
    selectBlock();
    const before = cell(other).innerHTML;
    const editor = await openCell(at);
    // Opening the cell ends the block.
    expect(marked()).toEqual([]);
    await selectWords(editor);
    await act(async () => void fireEvent.keyDown(editor.view.dom, { key: 'b', ctrlKey: true }));
    const bold = () => cell(at).querySelector('.ProseMirror strong')?.textContent;
    expect(bold()).toBe(editor.state.doc.textBetween(1, 5));

    await waitFor(() => expect(tools()).toBeInTheDocument());
    await act(async () => void fireEvent.click(within(tools()!).getByRole('button', { name: 'Bold' })));
    expect(bold()).toBeUndefined();
    await act(async () => void fireEvent.click(within(tools()!).getByRole('button', { name: 'Bold' })));
    expect(bold()).toBe(editor.state.doc.textBetween(1, 5));
    // The other cell of the former block was left as it was.
    expect(cell(other).innerHTML).toBe(before);

    await escape(editor);
    await waitFor(() => expect(cell(at).querySelector('.ProseMirror')).toBeNull());
    expect(marked()).toEqual([]);
  });

  it('shows the phone tools only with words selected, and no corner dots while the cell is open', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    selectBlock();
    expect(dot()).toBeInTheDocument();
    const editor = await openCell(LOWER);
    expect(marked()).toEqual([]);
    expect(dot()).toBeNull();
    expect(tools()).toBeNull();
    await selectWords(editor);
    await waitFor(() => expect(tools()).toBeInTheDocument());
    expect(dot()).toBeNull();
    await act(async () => void fireEvent.click(within(tools()!).getByRole('button', { name: 'Bold' })));
    expect(cell(LOWER).querySelector('.ProseMirror strong')?.textContent).toBe(editor.state.doc.textBetween(1, 5));
    expect(cell(UPPER).querySelector('strong')).toBeNull();
  });
});
