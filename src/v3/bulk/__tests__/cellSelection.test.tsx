/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { Harness, barText, clearMedia, draftSend, mockMedia, pressSave, sentCells } from '../__fixtures__/harness';

/*
 * Issue 351, cell selection and editing (HANDOFF 4: A1 to A6, S4). A click selects a cell; double-click,
 * double-tap, F2 or typing opens it in place; Back closes it and stays on Bulk edit.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const box = (name: string) => within(grid()).getByRole('textbox', { name });
const minutes = (title: string) => box('Duration, ' + title);
const detail = (title: string) => box('Detail, ' + title);
const band = (title: string) => box('Main instrument, ' + title);
const title = (row: number) => box('Activity title, row ' + row);
const cellOf = (el: HTMLElement) => el.closest('td, th') as HTMLElement;
const select = (el: HTMLElement) => act(() => cellOf(el).focus());
const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key: k, ...init });
const isOpen = (el: HTMLElement) => cellOf(el).hasAttribute('data-editing');
const barOf = () => screen.queryByRole('toolbar', { name: 'Cell navigation' });
const formatBar = () => screen.queryByRole('toolbar', { name: 'Formatting' });
const editorOf = async (name: string) => {
  await waitFor(() => expect(box(name)).toHaveAttribute('contenteditable', 'true'));
  return box(name);
};
const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));

// jsdom has no layout: ProseMirror asks a Range where the caret is when it scrolls to it.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
  // Leaving the grid with a cell open takes its history step back, which lands a moment later:
  // let it land before the next test opens a cell.
  cleanup();
  await waitFor(() => expect(window.history.state?.v3BulkCell).toBeUndefined());
});

describe('A1 one click selects, a second opens', () => {
  it('selects a cell with one click: outlined, focused, nothing opened and no tools', () => {
    render(<Harness />);
    fireEvent.click(cellOf(detail('MC1')));
    expect(cellOf(detail('MC1'))).toHaveAttribute('data-selected');
    expect(cellOf(detail('MC1'))).toHaveFocus();
    expect(isOpen(detail('MC1'))).toBe(false);
    expect(grid().querySelector('[contenteditable="true"]')).toBeNull();
    expect(formatBar()).toBeNull();
    // One cell is selected at a time.
    fireEvent.click(cellOf(minutes('MC1')));
    expect(grid().querySelectorAll('[data-selected]')).toHaveLength(1);
    expect(cellOf(minutes('MC1'))).toHaveAttribute('data-selected');
  });

  it('opens a cell in place on a double-click', async () => {
    render(<Harness />);
    fireEvent.click(cellOf(detail('MC1')));
    fireEvent.doubleClick(cellOf(detail('MC1')));
    expect(isOpen(detail('MC1'))).toBe(true);
    expect(await editorOf('Detail, MC1')).toHaveTextContent('Welcome and invite for prayer.');
  });

  it('opens a cell on a double-tap: two taps on it in quick succession', async () => {
    const now = jest.spyOn(Date, 'now');
    render(<Harness />);
    now.mockReturnValue(1_000);
    fireEvent.click(cellOf(band('MC1')));
    expect(isOpen(band('MC1'))).toBe(false);
    now.mockReturnValue(1_300);
    fireEvent.click(cellOf(band('MC1')));
    expect(isOpen(band('MC1'))).toBe(true);
    now.mockRestore();
    await editorOf('Main instrument, MC1');
  });

  it('does not open a cell on two taps far apart, nor on taps on two cells', () => {
    const now = jest.spyOn(Date, 'now');
    render(<Harness />);
    now.mockReturnValue(1_000);
    fireEvent.click(cellOf(band('MC1')));
    now.mockReturnValue(1_800);
    fireEvent.click(cellOf(band('MC1')));
    expect(isOpen(band('MC1'))).toBe(false);
    now.mockReturnValue(1_900);
    fireEvent.click(cellOf(detail('MC1')));
    expect(isOpen(detail('MC1'))).toBe(false);
    expect(isOpen(band('MC1'))).toBe(false);
    now.mockRestore();
  });

  it('opens with F2 and keeps the text, the caret at the end', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    const editor = await editorOf('Detail, MC1');
    expect(editor).toHaveTextContent('Welcome and invite for prayer.');
    await waitFor(() => expect(editor).toHaveFocus());
    expect(window.getSelection()?.anchorNode?.textContent).toBe('Welcome and invite for prayer.');
    expect(window.getSelection()?.anchorOffset).toBe('Welcome and invite for prayer.'.length);
  });

  it('adds a typed character to the end of a text cell', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'x');
    const editor = await editorOf('Detail, MC1');
    await waitFor(() => expect(editor).toHaveTextContent('Welcome and invite for prayer.x'));
  });

  it('adds a typed character to the end of an Activity title and of a Duration', () => {
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'Z');
    expect(title(7)).toHaveValue('MC1Z');
    expect(isOpen(title(7))).toBe(true);
    expect(title(7)).toHaveFocus();
    expect(title(7)).not.toHaveAttribute('readonly');
    key(title(7), 'Escape');
    // Escape drops what was typed in the open cell (runsheet 542).
    expect(title(7)).toHaveValue('MC1');

    select(minutes('MC1'));
    key(cellOf(minutes('MC1')), '5');
    expect(minutes('MC1')).toHaveValue('35');
    expect(minutes('MC1')).toHaveFocus();
  });

  it('ignores a shortcut, a modifier key and a key with no character', () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'c', { ctrlKey: true });
    key(cellOf(detail('MC1')), 'v', { metaKey: true });
    key(cellOf(detail('MC1')), 'Shift');
    key(cellOf(detail('MC1')), 'Escape');
    expect(isOpen(detail('MC1'))).toBe(false);
  });

  it('holds one tab stop: the selected cell, or the first cell until one is', () => {
    render(<Harness />);
    const stops = () => [...grid().querySelectorAll('[data-cell][tabindex="0"]')].map((el) => el.getAttribute('data-cell'));
    expect(stops()).toEqual(['0:0']);
    fireEvent.click(cellOf(detail('MC1')));
    expect(stops()).toEqual(['6:3']);
    // Inputs and the closed text view are never tab stops of their own.
    expect(grid().querySelectorAll('input[tabindex="0"], textarea[tabindex="0"], [role="textbox"][tabindex="0"]')).toHaveLength(0);
  });

  it('selects the cell focus arrives on, as Tab into the grid does', () => {
    render(<Harness />);
    act(() => (grid().querySelector('[data-cell="0:0"]') as HTMLElement).focus());
    expect(grid().querySelector('[data-cell="0:0"]')).toHaveAttribute('data-selected');
  });
});

describe('A2 selection keys', () => {
  it('moves with the arrow keys and stays in the table at its edges', () => {
    render(<Harness />);
    select(minutes('Runsheet Huddle'));
    const at = () => grid().querySelector('[data-selected]')!.getAttribute('data-cell');
    key(document.activeElement as HTMLElement, 'ArrowDown');
    expect(at()).toBe('1:1');
    key(document.activeElement as HTMLElement, 'ArrowRight');
    expect(at()).toBe('1:2');
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    key(document.activeElement as HTMLElement, 'ArrowUp');
    expect(at()).toBe('0:1');
    key(document.activeElement as HTMLElement, 'ArrowUp');
    expect(at()).toBe('0:1');
    expect(document.activeElement).toBe(grid().querySelector('[data-cell="0:1"]'));
  });

  it('moves with Tab, Shift+Tab, Enter and Shift+Enter, and Tab leaves the grid at its last cell', () => {
    render(<Harness />);
    select(title(1));
    const at = () => grid().querySelector('[data-selected]')!.getAttribute('data-cell');
    key(document.activeElement as HTMLElement, 'Tab');
    expect(at()).toBe('0:1');
    key(document.activeElement as HTMLElement, 'Enter');
    expect(at()).toBe('1:1');
    key(document.activeElement as HTMLElement, 'Enter', { shiftKey: true });
    expect(at()).toBe('0:1');
    key(document.activeElement as HTMLElement, 'Tab', { shiftKey: true });
    expect(at()).toBe('0:0');
    // Shift+Tab at the first cell is left to the browser, which leaves the grid.
    expect(fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Tab', shiftKey: true })).toBe(true);
    // Tab past a row's last column wraps to the next row's Activity.
    select(box('Audio, Runsheet Huddle'));
    key(document.activeElement as HTMLElement, 'Tab');
    expect(at()).toBe('1:0');
  });

  it('clears a selected text cell with Delete and with Backspace, and Save sends it empty', async () => {
    const send = draftSend();
    render(<Harness send={send} />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'Delete');
    expect(isOpen(detail('MC1'))).toBe(false);
    expect(cellOf(detail('MC1')).querySelector('.runsheet-rich-text')?.textContent ?? '').toBe('');
    select(band('MC1'));
    key(cellOf(band('MC1')), 'Backspace');
    expect(barText()).toBe('2 changes not saved');
    expect(send).not.toHaveBeenCalled();
    await pressSave();
    expect(sentCells(send)).toEqual([
      expect.objectContaining({ itemId: 7, field: 'DESCRIPTION', value: '' }),
      expect.objectContaining({ itemId: 7, field: 'MAININSTRUMENT', value: '' }),
    ]);
  });

  it('clears a Duration by opening it empty, and puts the old duration back on Escape', () => {
    render(<Harness />);
    select(minutes('MC1'));
    key(cellOf(minutes('MC1')), 'Delete');
    expect(minutes('MC1')).toHaveValue('');
    expect(isOpen(minutes('MC1'))).toBe(true);
    key(minutes('MC1'), 'Escape');
    expect(minutes('MC1')).toHaveValue('3');
    expect(isOpen(minutes('MC1'))).toBe(false);
  });

  it('opens the People picker on F2, typing or a double-click on a People cell, and says nothing about the timeline', () => {
    render(<Harness />);
    const people = grid().querySelector('[data-cell="6:2"]') as HTMLElement;
    fireEvent.click(people);
    expect(people).toHaveAttribute('data-selected');
    expect(people).not.toHaveAttribute('data-editing');
    key(people, 'F2');
    expect(people).toHaveAttribute('data-editing');
    expect(screen.getByRole('dialog', { name: 'People, MC1' })).toBeInTheDocument();
    key(screen.getByRole('dialog', { name: 'People, MC1' }), 'Escape');
    expect(people).not.toHaveAttribute('data-editing');
    key(people, 'q');
    expect(people).toHaveAttribute('data-editing');
    key(screen.getByRole('dialog', { name: 'People, MC1' }), 'Escape');
    fireEvent.doubleClick(people);
    expect(people).toHaveAttribute('data-editing');
    expect(screen.queryByText('People are edited in the timeline.')).not.toBeInTheDocument();
  });
});

describe('A3 editing keys', () => {
  it('commits with Enter and selects the cell below without opening it; Enter on the last row commits and stays', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    key(await editorOf('Detail, MC1'), 'Enter');
    expect(isOpen(detail('MC1'))).toBe(false);
    expect(grid().querySelectorAll('[data-editing]')).toHaveLength(0);
    expect(grid().querySelector('[data-selected]')).toBe(cellOf(detail('Slow Songs')));
    expect(cellOf(detail('Slow Songs'))).toHaveFocus();

    select(title(13));
    key(cellOf(title(13)), 'F2');
    key(title(13), 'Enter');
    expect(isOpen(title(13))).toBe(false);
    expect(cellOf(title(13))).toHaveAttribute('data-selected');
    expect(cellOf(title(13))).toHaveFocus();
  });

  it('adds a line with Shift+Enter and stays in the cell', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    const editor = await editorOf('Detail, MC1');
    const lineBreaks = () => editor.querySelectorAll('br:not(.ProseMirror-trailingBreak)');
    expect(lineBreaks()).toHaveLength(0);
    key(editor, 'Enter', { shiftKey: true });
    await waitFor(() => expect(lineBreaks()).toHaveLength(1));
    expect(isOpen(detail('MC1'))).toBe(true);
    expect(grid().querySelector('[data-selected]')).toBe(cellOf(detail('MC1')));
  });

  it('moves the editor right with Tab, and back with Shift+Tab', async () => {
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'F2');
    key(title(7), 'Tab');
    expect(isOpen(minutes('MC1'))).toBe(true);
    expect(minutes('MC1')).toHaveFocus();
    key(minutes('MC1'), 'Tab', { shiftKey: true });
    expect(isOpen(title(7))).toBe(true);
    expect(title(7)).toHaveFocus();
    // Tab out of Duration opens the People cell's picker.
    key(title(7), 'Tab');
    key(minutes('MC1'), 'Tab');
    expect(grid().querySelector('[data-cell="6:2"]')).toHaveAttribute('data-selected');
    expect(grid().querySelector('[data-cell="6:2"]')).toHaveAttribute('data-editing');
    expect(screen.getByRole('dialog', { name: 'People, MC1' })).toBeInTheDocument();
  });

  it('closes with Escape, drops what was typed there, keeps the selection and gives focus back to the cell', async () => {
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'Z');
    key(title(7), 'Escape');
    expect(title(7)).toHaveValue('MC1');
    expect(barText()).toBe('');
    expect(isOpen(title(7))).toBe(false);
    expect(title(7)).toHaveAttribute('readonly');
    expect(cellOf(title(7))).toHaveAttribute('data-selected');
    expect(cellOf(title(7))).toHaveFocus();

    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    key(await editorOf('Detail, MC1'), 'Escape');
    expect(isOpen(detail('MC1'))).toBe(false);
    expect(detail('MC1')).toHaveTextContent('Welcome and invite for prayer.');
    expect(cellOf(detail('MC1'))).toHaveFocus();
  });

  it('moves the editor to another cell that is clicked, People included', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    fireEvent.click(cellOf(band('MC1')));
    await editorOf('Main instrument, MC1');
    expect(isOpen(detail('MC1'))).toBe(false);
    fireEvent.click(cellOf(minutes('MC1')));
    expect(isOpen(minutes('MC1'))).toBe(true);
    expect(minutes('MC1')).toHaveFocus();
    fireEvent.click(grid().querySelector('[data-cell="6:2"]')!);
    expect(grid().querySelectorAll('[data-editing]')).toHaveLength(1);
    expect(grid().querySelector('[data-cell="6:2"]')).toHaveAttribute('data-editing');
    expect(isOpen(minutes('MC1'))).toBe(false);
  });

  it('closes when focus leaves the grid for another control, but not for the formatting bar', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    act(() => within(formatBar()!).getByRole('button', { name: 'Bold' }).focus());
    expect(isOpen(detail('MC1'))).toBe(true);
    act(() => screen.getByRole('button', { name: 'Cards' }).focus());
    expect(isOpen(detail('MC1'))).toBe(false);
  });
});

describe('A3 Back closes an open cell and stays on Bulk edit', () => {
  it('adds one history step when a cell opens and closes the cell when Back takes it', async () => {
    render(<Harness />);
    const before = window.location.href;
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    expect(window.history.state).toEqual(expect.objectContaining({ v3BulkCell: true }));
    act(() => window.history.back());
    await waitFor(() => expect(isOpen(detail('MC1'))).toBe(false));
    expect(cellOf(detail('MC1'))).toHaveAttribute('data-selected');
    expect(grid()).toBeInTheDocument();
    expect(window.location.href).toBe(before);
    await waitFor(() => expect(window.history.state?.v3BulkCell).toBeUndefined());
  });

  it('does not stack a step per cell: moving the editor on keeps one, and closing it takes it back', async () => {
    const push = jest.spyOn(window.history, 'pushState');
    const back = jest.spyOn(window.history, 'back');
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'F2');
    key(title(7), 'Tab');
    key(minutes('MC1'), 'Tab', { shiftKey: true });
    expect(isOpen(title(7))).toBe(true);
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
    key(document.activeElement as HTMLElement, 'Escape');
    expect(back).toHaveBeenCalledTimes(1);
    await settle();
    await waitFor(() => expect(window.history.state?.v3BulkCell).toBeUndefined());
    expect(grid()).toBeInTheDocument();
  });
});

describe('leaving Bulk edit with a cell open', () => {
  it('takes the cell\'s history step back when the grid goes away with it still on top', async () => {
    const back = jest.spyOn(window.history, 'back');
    const view = render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    view.unmount();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.history.state?.v3BulkCell).toBeUndefined());
  });

  it('leaves the step for a view that pushed its own entry as the grid went, so a late Back does not pop that view', async () => {
    const back = jest.spyOn(window.history, 'back');
    const view = render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    view.unmount();
    // The workspace's view switch pushes ?view=timeline in an effect of the same commit, after the grid's cleanup.
    window.history.pushState({ ...window.history.state }, '', '/?view=timeline');
    await settle();
    expect(back).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/');
  });

  it('does not pull the page back when it was left by a link, which put its own step on top', async () => {
    const back = jest.spyOn(window.history, 'back');
    const view = render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    window.history.pushState({}, '', '/services');
    view.unmount();
    // The cleanup's step back waits a task: let it run while the page is still on the link's address.
    await settle();
    expect(back).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/');
  });
});

describe('Back after Next replaces the entry state (review of #399)', () => {
  it('still takes the cell step back when a server action dropped its mark', async () => {
    const back = jest.spyOn(window.history, 'back');
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    const editor = await editorOf('Detail, MC1');
    // A field save revalidates the plan: Next's HistoryUpdater replaces the state with only its own keys.
    window.history.replaceState({ __NA: true }, '');
    key(editor, 'Escape');
    expect(back).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(isOpen(detail('MC1'))).toBe(false));
  });
});

describe('S4 Escape and reopening at once', () => {
  it('keeps the cell opened again straight after Escape, and Back still closes it', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    key(await editorOf('Detail, MC1'), 'Escape');
    // The Back of the first step has not landed yet when the cell is opened again.
    key(cellOf(detail('MC1')), 'F2');
    await settle();
    await settle();
    expect(isOpen(detail('MC1'))).toBe(true);
    expect(await editorOf('Detail, MC1')).toBeInTheDocument();
    // It has its own step: one Back closes it.
    expect(window.history.state).toEqual(expect.objectContaining({ v3BulkCell: true }));
    act(() => window.history.back());
    await waitFor(() => expect(isOpen(detail('MC1'))).toBe(false));
    await waitFor(() => expect(window.history.state?.v3BulkCell).toBeUndefined());
  });

  it('keeps a Duration opened again straight after Escape', async () => {
    render(<Harness />);
    select(minutes('MC1'));
    key(cellOf(minutes('MC1')), 'F2');
    key(minutes('MC1'), 'Escape');
    key(cellOf(minutes('MC1')), 'F2');
    await settle();
    await settle();
    expect(isOpen(minutes('MC1'))).toBe(true);
    expect(minutes('MC1')).toHaveFocus();
  });
});

describe('A4 opening or closing a cell moves nothing else', () => {
  it('keeps the Activity and Duration boxes the same elements, only read-only while closed', () => {
    render(<Harness />);
    const name = title(7);
    const min = minutes('MC1');
    expect(name.tagName).toBe('TEXTAREA');
    expect(name).toHaveAttribute('readonly');
    expect(min).toHaveAttribute('readonly');
    select(name);
    key(cellOf(name), 'F2');
    expect(title(7)).toBe(name);
    expect(name).not.toHaveAttribute('readonly');
    key(name, 'Tab');
    expect(minutes('MC1')).toBe(min);
    expect(min).not.toHaveAttribute('readonly');
    key(min, 'Escape');
    expect(minutes('MC1')).toBe(min);
    expect(min).toHaveAttribute('readonly');
  });

  it('changes no other cell of the table when a cell is selected, opened or closed', async () => {
    render(<Harness />);
    // The tab stop moves with the selection; nothing else about another cell may.
    const others = (except: HTMLElement) =>
      [...grid().querySelectorAll('tbody td, tbody th')].filter((c) => c !== except).map((c) => c.outerHTML.replace(/ tabindex="-?\d"/, ''));
    const target = cellOf(detail('MC1'));
    const closed = others(target);
    select(target);
    expect(others(target)).toEqual(closed);
    key(target, 'F2');
    await editorOf('Detail, MC1');
    expect(others(target)).toEqual(closed);
    key(box('Detail, MC1'), 'Escape');
    expect(others(target)).toEqual(closed);
    // Same for a Duration and an Activity title.
    for (const el of [minutes('MC1'), title(7)]) {
      const cell = cellOf(el);
      select(el);
      const rest = others(cell);
      key(cell, 'F2');
      expect(others(cell)).toEqual(rest);
      key(el, 'Escape');
      expect(others(cell)).toEqual(rest);
    }
  });

  it('draws the selection and the open ring inside the cell, with no box change', () => {
    const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]*\[data-(?:selected|editing)\][^{}]*)\{([^}]*)\}/g)].map((m) => m[2]);
    expect(rules.length).toBeGreaterThanOrEqual(2);
    for (const body of rules) expect(body).not.toMatch(/(^|[\s;])(border|padding|margin|width|height|min-height|font-size|line-height)\s*:/);
    expect(css).toMatch(/\[data-selected\][^{}]*\{[^}]*outline: 2px solid var\(--focus\)/);
    expect(css).toMatch(/\[data-editing\][^{}]*\{[^}]*outline-width: var\(--ring\)/);
  });
});

describe('A5 Duration', () => {
  it.each([
    ['2', '2'],
    ['2:30', '2.500000'],
    ['1:02:30', '62.500000'],
  ])('takes %s and Save sends it as %s minutes', async (typed, stored) => {
    const send = draftSend();
    render(<Harness send={send} />);
    select(minutes('Doors Open'));
    key(cellOf(minutes('Doors Open')), 'F2');
    fireEvent.change(minutes('Doors Open'), { target: { value: typed } });
    expect(minutes('Doors Open')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
    // Enter commits and selects the next activity's duration without opening it.
    key(minutes('Doors Open'), 'Enter');
    expect(isOpen(minutes('Doors Open'))).toBe(false);
    expect(isOpen(minutes('Pre-roll Starts'))).toBe(false);
    expect(grid().querySelector('[data-selected]')).toBe(cellOf(minutes('Pre-roll Starts')));
    expect(send).not.toHaveBeenCalled();
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: 4, field: 'DURATION', value: stored })]);
  });

  it.each(['abc', '2:3', '2:75', '1:02:75', '1:2:30', '4.5', '9999', ''])('says "Use 2, 2:30 or 1:02:30." for %p on Enter and keeps the cell open', (typed) => {
    render(<Harness />);
    select(minutes('Doors Open'));
    key(cellOf(minutes('Doors Open')), 'F2');
    fireEvent.change(minutes('Doors Open'), { target: { value: typed } });
    key(minutes('Doors Open'), 'Enter');
    expect(screen.getByRole('alert')).toHaveTextContent('Use 2, 2:30 or 1:02:30.');
    expect(isOpen(minutes('Doors Open'))).toBe(true);
    expect(minutes('Doors Open')).toHaveFocus();
    expect(grid().querySelector('[data-selected]')).toBe(cellOf(minutes('Doors Open')));
    // Tab is held back the same way.
    key(minutes('Doors Open'), 'Tab');
    expect(isOpen(minutes('Doors Open'))).toBe(true);
    // Typing a good value clears the message.
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    expect(screen.queryByRole('alert')).toBeNull();
    key(minutes('Doors Open'), 'Enter');
    expect(isOpen(minutes('Pre-roll Starts'))).toBe(false);
    expect(grid().querySelector('[data-selected]')).toBe(cellOf(minutes('Pre-roll Starts')));
  });

  it('puts the duration the cell opened with back when a bad one is left with Escape', async () => {
    render(<Harness />);
    select(minutes('Doors Open'));
    key(cellOf(minutes('Doors Open')), 'F2');
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    fireEvent.change(minutes('Doors Open'), { target: { value: 'x' } });
    key(minutes('Doors Open'), 'Escape');
    expect(minutes('Doors Open')).toHaveValue('26');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(barText()).toBe('');
  });
});

describe('A5 leaving a Duration that is not a duration', () => {
  const openBad = (mockTouch = false) => {
    mockMedia({ touch: mockTouch });
    render(<Harness />);
    select(minutes('Doors Open'));
    key(cellOf(minutes('Doors Open')), 'F2');
    fireEvent.change(minutes('Doors Open'), { target: { value: '2:99' } });
  };
  const stillOpen = () => {
    expect(screen.getByRole('alert')).toHaveTextContent('Use 2, 2:30 or 1:02:30.');
    expect(isOpen(minutes('Doors Open'))).toBe(true);
    expect(minutes('Doors Open')).toHaveFocus();
    expect(minutes('Doors Open')).toHaveValue('2:99');
  };

  it('holds the cell open on Shift+Tab', () => {
    openBad();
    key(minutes('Doors Open'), 'Tab', { shiftKey: true });
    stillOpen();
  });

  it('holds the cell open when another cell is pressed or clicked', () => {
    openBad();
    const other = cellOf(minutes('Pre-roll Starts'));
    // The press would take focus out of the box, which puts the old duration back: it is held back.
    expect(fireEvent.mouseDown(other)).toBe(false);
    fireEvent.click(other);
    stillOpen();
    expect(other).not.toHaveAttribute('data-selected');
  });

  it('holds the cell open on the cell bar: Previous, Next, Down and Done', () => {
    openBad(true);
    for (const name of ['Previous cell', 'Next cell', 'Same column, next activity', 'Hide keyboard']) {
      fireEvent.click(screen.getByRole('button', { name }));
      stillOpen();
    }
  });

  it('lets Escape leave it, with the old duration back', () => {
    openBad();
    key(minutes('Doors Open'), 'Escape');
    expect(isOpen(minutes('Doors Open'))).toBe(false);
    expect(minutes('Doors Open')).toHaveValue('26');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('typing races and input methods', () => {
  it('puts in every key pressed on a closed text cell before its editor is up, in order', async () => {
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'a');
    key(cellOf(detail('MC1')), 'b');
    const editor = await editorOf('Detail, MC1');
    await waitFor(() => expect(editor).toHaveTextContent('Welcome and invite for prayer.ab'));
  });

  it('keeps an open cell open while another window has focus, and closes it when focus goes to the page', async () => {
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'F2');
    await settle();
    const hasFocus = jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.focusOut(title(7), { relatedTarget: null });
    expect(isOpen(title(7))).toBe(true);
    hasFocus.mockReturnValue(true);
    fireEvent.focusOut(title(7), { relatedTarget: null });
    expect(isOpen(title(7))).toBe(false);
  });

  it('does not take the Enter that commits an input method\'s text for a move, in a title or a text cell', async () => {
    render(<Harness />);
    select(title(7));
    key(cellOf(title(7)), 'F2');
    key(title(7), 'Enter', { isComposing: true });
    key(title(7), 'Enter', { keyCode: 229 });
    expect(isOpen(title(7))).toBe(true);
    expect(isOpen(title(8))).toBe(false);
    key(title(7), 'Escape');

    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    const editor = await editorOf('Detail, MC1');
    key(editor, 'Enter', { keyCode: 229 });
    expect(isOpen(detail('MC1'))).toBe(true);
    expect(isOpen(detail('Slow Songs'))).toBe(false);
  });
});

describe('A6 the cell bar', () => {
  it('keeps Previous, Next, Down and Done above the keyboard on a phone, for an open cell only', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    select(detail('MC1'));
    expect(barOf()).toBeNull();
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    expect(barOf()).toBeInTheDocument();
    for (const name of ['Previous cell', 'Next cell', 'Same column, next activity', 'Hide keyboard']) expect(within(barOf()!).getByRole('button', { name })).toBeInTheDocument();
    expect(barOf()).toHaveTextContent('Done');
  });

  it('Done closes the cell, keeps it selected and takes the bar away', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    select(minutes('MC1'));
    key(cellOf(minutes('MC1')), 'F2');
    fireEvent.click(screen.getByRole('button', { name: 'Hide keyboard' }));
    await waitFor(() => expect(barOf()).toBeNull());
    expect(isOpen(minutes('MC1'))).toBe(false);
    expect(cellOf(minutes('MC1'))).toHaveAttribute('data-selected');
    expect(document.querySelector('.v3-bk')).not.toHaveAttribute('data-kb');
  });

  it('moves between cells that take typing: Next from Duration passes People to Detail', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    select(minutes('MC1'));
    key(cellOf(minutes('MC1')), 'F2');
    fireEvent.click(screen.getByRole('button', { name: 'Next cell' }));
    await editorOf('Detail, MC1');
    expect(barOf()).toHaveTextContent('Detail');
    fireEvent.click(screen.getByRole('button', { name: 'Previous cell' }));
    expect(minutes('MC1')).toHaveFocus();
  });

  it('has no Done button and no cell bar on a desktop', async () => {
    mockMedia({ touch: false });
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    await editorOf('Detail, MC1');
    expect(barOf()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hide keyboard' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Done$/ })).toBeNull();
  });

  it('on a touch keyboard Return adds a line to a text cell instead of moving down', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    select(detail('MC1'));
    key(cellOf(detail('MC1')), 'F2');
    const editor = await editorOf('Detail, MC1');
    expect(editor.querySelectorAll('p')).toHaveLength(1);
    key(editor, 'Enter');
    await waitFor(() => expect(editor.querySelectorAll('p')).toHaveLength(2));
    expect(isOpen(detail('MC1'))).toBe(true);
    expect(grid().querySelectorAll('[data-editing]')).toHaveLength(1);
  });
});
