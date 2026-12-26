/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Screen, world } from '@/v3/workspace/__fixtures__/cardsDraft';
import { Harness, clearMedia, ok } from '../__fixtures__/harness';

/*
 * Issue 542: a text cell is open before its editor has focus, and a key can come in between. After Tab out of
 * an open text cell that key reaches the page; on a cell opened from its selection, the cell.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const box = (name: string) => within(grid()).getByRole('textbox', { name });
const cellOf = (el: HTMLElement) => el.closest('td, th') as HTMLElement;
const openCells = () => [...grid().querySelectorAll('[data-editing]')];
const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key: k, ...init });
const settle = () => act(() => new Promise((r) => setTimeout(r, 100)));
const editorUp = async (name: string) => {
  await waitFor(() => expect(box(name)).toHaveFocus());
  return box(name) as HTMLElement & { editor: { commands: { insertContent: (text: string) => void } } };
};

/** A cell by name, taken while it is closed: it stays the same element when it opens. */
const at = (name: string) => cellOf(box(name));

/** Opens Detail of a row, types in it and leaves it by Tab: the next cell is open and nothing has focus. */
async function tabOn(row: string) {
  const next = at('Main instrument, ' + row);
  act(() => cellOf(box('Detail, ' + row)).focus());
  key(cellOf(box('Detail, ' + row)), 'F2');
  const first = await editorUp('Detail, ' + row);
  // Tiptap leaves its editor on the element it draws.
  act(() => void first.editor.commands.insertContent(' Kept.'));
  key(first, 'Tab');
  expect(openCells()).toEqual([next]);
  expect(document.activeElement).toBe(document.body);
  return next;
}

beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  cleanup();
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
  await act(() => new Promise((r) => setTimeout(r, 30)));
});

describe('keys before the editor has focus', () => {
  it('Escape closes the cell, drops what was typed there and keeps the cell before it', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} />);
    const next = await tabOn('MC1');
    key(document.body, 'Z');
    key(document.body, 'Escape');
    expect(openCells()).toEqual([]);
    expect(next).toHaveAttribute('data-selected');
    expect(next).toHaveFocus();
    await settle();
    expect(openCells()).toEqual([]);
    expect(grid().querySelector('[contenteditable="true"]')).toBeNull();
    expect(next).toHaveFocus();
    expect(box('Main instrument, MC1')).not.toHaveTextContent('Z');
    expect(box('Detail, MC1')).toHaveTextContent('Kept.');
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls.filter(([request]) => !request.value.includes('Kept.'))).toEqual([]);
  });

  it('Escape on a cell opened by typing takes back what already went into the draft', async () => {
    const w = world();
    render(<Screen world={w} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const cell = cellOf(box('Main instrument, MC2'));
    const before = box('Main instrument, MC2').textContent;
    act(() => cell.focus());
    key(cell, 'Z');
    expect(cell).toHaveFocus();
    expect(document.querySelector('.v3-dbar-msg')).toHaveTextContent('1 change');
    key(cell, 'Escape');
    expect(openCells()).toEqual([]);
    await settle();
    expect(box('Main instrument, MC2').textContent).toBe(before);
    expect(document.querySelector('.v3-dbar-msg')?.textContent ?? '').toBe('');
    expect(w.requests()).toBe(0);
  });

  it('Tab and Shift+Tab move on, and leave the keys of other controls alone', async () => {
    render(<Harness />);
    const after = at('LED / Live screens, MC1');
    const next = await tabOn('MC1');
    key(screen.getByRole('button', { name: 'Cards' }), 'Escape');
    expect(openCells()).toEqual([next]);
    key(document.body, 'Tab');
    expect(openCells()).toEqual([after]);
    key(document.body, 'Tab', { shiftKey: true });
    expect(openCells()).toEqual([next]);
  });

  it('typing, Backspace and Shift+Enter go in, in order, once the editor has focus', async () => {
    render(<Harness />);
    await tabOn('MC1');
    key(document.body, 'q');
    key(document.body, 'Enter', { shiftKey: true });
    key(document.body, 'x');
    key(document.body, 'Backspace');
    key(document.body, 'z');
    const editor = await editorUp('Main instrument, MC1');
    await waitFor(() => expect(editor.innerHTML).toMatch(/q<br>z/));
    expect(openCells()).toEqual([cellOf(editor)]);
    // From here on the keys are the editor's own.
    expect(fireEvent.keyDown(editor, { key: 'a' })).toBe(true);
  });

  it('Tab keeps what was typed in the cell it leaves', async () => {
    render(<Harness />);
    const after = at('LED / Live screens, MC1');
    const next = await tabOn('MC1');
    key(document.body, 'q');
    key(document.body, 'Tab');
    expect(openCells()).toEqual([after]);
    await waitFor(() => expect(next).toHaveTextContent('q'));
  });

  it('Enter keeps what was typed, closes the cell and selects the one below', async () => {
    render(<Harness />);
    const below = at('Main instrument, Slow Songs');
    const next = await tabOn('MC1');
    key(document.body, 'q');
    key(document.body, 'Enter');
    expect(openCells()).toEqual([]);
    expect(grid().querySelector('[data-selected]')).toBe(below);
    await waitFor(() => expect(next).toHaveTextContent('q'));
  });

  it('Backspace, Delete and the arrows leave a cell that is opening as it is', async () => {
    render(<Harness />);
    const cell = at('Main instrument, MC1');
    const before = box('Main instrument, MC1').textContent!;
    act(() => cell.focus());
    key(cell, 'F2');
    key(cell, 'Backspace');
    key(cell, 'Delete');
    key(cell, 'ArrowRight');
    expect(openCells()).toEqual([cell]);
    expect(await editorUp('Main instrument, MC1')).toHaveTextContent(before);
  });

  it('takes the keys that still reach the title just left', async () => {
    render(<Harness />);
    const next = at('Main instrument, MC1');
    const title = box('Activity title, row 7') as HTMLTextAreaElement;
    const name = title.value;
    act(() => cellOf(title).focus());
    key(cellOf(title), 'F2');
    fireEvent.click(next);
    expect(title).toHaveFocus();
    key(title, 'q');
    const editor = await editorUp('Main instrument, MC1');
    await waitFor(() => expect(editor).toHaveTextContent('q'));
    expect(title).toHaveValue(name);
  });
});
