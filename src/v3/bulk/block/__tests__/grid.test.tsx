/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, barText, clearMedia, mockMedia } from '../../__fixtures__/harness';
import { forgetCopy } from '../../paste/source';

/*
 * Issue 671, a block of cells on the real workspace and grid: selecting it, copying it, and view-only people.
 * Through the screen and the clipboard only: the block's own modules have their tests beside this one.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/** Columns: Activity, Duration, People, Detail, Main instrument, ... Rows: ... 5 Fast Songs, 6 MC1, 7 Slow Songs, 8 MC2. */
const grid = () => screen.getByRole('table', { name: /^(Table grid|Runsheet table)$/ });
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const select = (at: string) => fireEvent.click(cell(at));
const key = (at: string, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(cell(at), { key: k, ...init });
const marked = (attr = 'data-rg') => Array.from(grid().querySelectorAll('[' + attr + ']'), (el) => el.getAttribute('data-cell'));
const status = () => document.querySelector('.v3-bk [aria-live="polite"][aria-atomic="true"]')!.textContent;
const selected = () => grid().querySelector('[data-selected]')?.getAttribute('data-cell');
const menu = (name: RegExp) => screen.queryByRole('group', { name });
/** The block the table form of a copy carries for Runsheet. */
const held = (html: string) =>
  JSON.parse(decodeURIComponent(new DOMParser().parseFromString(html, 'text/html').querySelector('table[data-runsheet]')!.getAttribute('data-runsheet')!)) as {
    columns: Array<{ key: string }>;
    rows: unknown[];
  };

/** What each copy put on the clipboard, through the copy event a browser raises for it. */
let copies: Array<Record<string, string>>;
beforeEach(() => {
  forgetCopy();
  copies = [];
  document.execCommand = jest.fn(() => {
    const data: Record<string, string> = {};
    const event = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    event.clipboardData = { setData: (type: string, value: string) => (data[type] = value) };
    document.dispatchEvent(event);
    copies.push(data);
    return true;
  });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  cleanup();
  clearMedia();
  delete (document as { execCommand?: unknown }).execCommand;
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('selecting a block', () => {
  it('grows and shrinks with Shift and the arrows, says its size, and ends on Escape', () => {
    render(<Harness />);
    select('5:2');
    key('5:2', 'ArrowDown', { shiftKey: true });
    key('5:2', 'ArrowRight', { shiftKey: true });
    expect(marked()).toEqual(['5:2', '5:3', '6:2', '6:3']);
    expect(cell('5:2').getAttribute('data-rg')).toBe('t l');
    expect(status()).toBe('2 rows by 2 columns selected, Fast Songs People to MC1 Detail');
    expect(selected()).toBe('5:2');
    key('5:2', 'ArrowUp', { shiftKey: true });
    expect(marked()).toEqual(['5:2', '5:3']);
    key('5:2', 'Escape');
    expect(marked()).toEqual([]);
    expect(status()).toBe('');
  });

  it('runs to the edge of the table with Ctrl or Cmd, and takes it all with A', () => {
    render(<Harness />);
    const rows = fixturePlan({ canEdit: true }).activities.length;
    select('5:2');
    key('5:2', 'ArrowDown', { shiftKey: true, metaKey: true });
    expect(marked()).toHaveLength(rows - 5);
    key('5:2', 'ArrowLeft', { shiftKey: true, ctrlKey: true });
    expect(marked()).toHaveLength((rows - 5) * 3);
    key('5:2', 'a', { ctrlKey: true });
    expect(marked()).toHaveLength(rows * 9);
    expect(selected()).toBe('0:0');
  });

  it('runs from the selected cell to a Shift+click, and a plain click ends it', () => {
    render(<Harness />);
    select('5:2');
    fireEvent.mouseDown(cell('7:4'), { shiftKey: true, button: 0 });
    fireEvent.click(cell('7:4'), { shiftKey: true });
    expect(marked()).toHaveLength(9);
    expect(selected()).toBe('5:2');
    fireEvent.mouseDown(cell('6:3'), { button: 0 });
    fireEvent.click(cell('6:3'));
    expect(marked()).toEqual([]);
    expect(selected()).toBe('6:3');
  });

  it('follows a mouse drag across cells, and keeps it when the button is let go', () => {
    render(<Harness />);
    fireEvent.mouseDown(cell('5:2'), { button: 0 });
    fireEvent.mouseMove(cell('8:4'), { buttons: 1 });
    expect(marked()).toHaveLength(12);
    expect(document.querySelector('.v3-bk')).toHaveAttribute('data-block-drag');
    fireEvent.mouseMove(cell('6:3'), { buttons: 1 });
    expect(marked()).toEqual(['5:2', '5:3', '6:2', '6:3']);
    fireEvent.mouseUp(cell('6:3'));
    expect(document.querySelector('.v3-bk')).not.toHaveAttribute('data-block-drag');
    fireEvent.mouseMove(cell('8:4'), { buttons: 0 });
    expect(marked()).toHaveLength(4);
  });

  it('is not ended by the click a drag back onto its first cell ends with', () => {
    render(<Harness />);
    fireEvent.mouseDown(cell('5:2'), { button: 0 });
    fireEvent.mouseMove(cell('8:4'), { buttons: 1 });
    fireEvent.mouseMove(cell('5:2'), { buttons: 1 });
    fireEvent.mouseUp(cell('5:2'));
    fireEvent.click(cell('5:2'));
    // Swallowed: the next click is the first tap on the cell, not the second of a double tap that opens it.
    fireEvent.click(cell('5:2'));
    expect(cell('5:2')).not.toHaveAttribute('data-editing');
  });

  it('takes no second finger into a dot drag', () => {
    mockMedia({ touch: true });
    render(<Harness />);
    select('5:3');
    const end = screen.getByRole('button', { name: 'Drag to change where the selection ends', hidden: true });
    fireEvent.pointerDown(end);
    // Another finger does not take the drag over.
    const second = new Event('pointermove', { bubbles: true }) as Event & { pointerId?: number };
    second.pointerId = 2;
    fireEvent(cell('8:4'), second);
    expect(marked()).toEqual([]);
  });

  it('starts no drag from the row grip or with another button', () => {
    render(<Harness />);
    const grip = within(cell('5:0')).getByRole('button', { name: /Drag to reorder/ });
    fireEvent.mouseDown(grip, { button: 0 });
    fireEvent.mouseMove(cell('8:4'), { buttons: 1 });
    expect(marked()).toEqual([]);
    fireEvent.mouseDown(cell('5:2'), { button: 2 });
    fireEvent.mouseMove(cell('8:4'), { buttons: 1 });
    expect(marked()).toEqual([]);
  });

  it('ends on an arrow, which moves from the first cell, and on typing, which opens it', () => {
    render(<Harness />);
    select('5:3');
    key('5:3', 'ArrowDown', { shiftKey: true });
    key('5:3', 'ArrowRight');
    expect(marked()).toEqual([]);
    expect(selected()).toBe('5:4');
    key('5:4', 'ArrowDown', { shiftKey: true });
    key('5:4', 'x');
    expect(marked()).toEqual([]);
    expect(cell('5:4')).toHaveAttribute('data-editing');
  });

  it('ends on F2, which opens the first cell, and on Enter, which moves down from it', async () => {
    render(<Harness />);
    select('5:3');
    key('5:3', 'ArrowRight', { shiftKey: true });
    expect(marked()).toHaveLength(2);
    await act(async () => void key('5:3', 'F2'));
    expect(cell('5:3')).toHaveAttribute('data-editing');
    // A block that was only hidden by the open cell would be back once it closes.
    await act(async () => void fireEvent.keyDown(within(cell('5:3')).getByRole('textbox'), { key: 'Escape' }));
    expect(marked()).toEqual([]);
    await act(async () => void select('8:3'));
    key('8:3', 'ArrowRight', { shiftKey: true });
    expect(marked()).toHaveLength(2);
    key('8:3', 'Enter');
    expect(selected()).toBe('9:3');
    await act(async () => void cell('8:3').focus());
    expect(selected()).toBe('8:3');
    expect(marked()).toEqual([]);
  });

  it('clears every cell of a block on Delete, not its first cell alone', () => {
    render(<Harness />);
    // MC1's Detail, which has words, and the cell under it.
    select('6:4');
    key('6:4', 'ArrowDown', { shiftKey: true });
    expect(cell('7:4').textContent).toContain('Keys lead');
    key('6:4', 'Delete');
    expect(cell('6:4')).not.toHaveTextContent('Keys pad');
    expect(cell('7:4')).not.toHaveTextContent('Keys lead');
  });

  it('pastes from the selected cell of a block, and the pasted cell is all that stays selected', async () => {
    render(<Harness />);
    select('8:3');
    key('8:3', 'c', { ctrlKey: true });
    select('6:3');
    key('6:3', 'ArrowDown', { shiftKey: true });
    const below = cell('7:3').textContent;
    await act(async () => void key('6:3', 'v', { metaKey: true }));
    expect(cell('6:3')).toHaveTextContent('Tithes and offerings');
    expect(cell('7:3').textContent).toBe(below);
    expect(marked()).toEqual([]);
    expect(marked('data-copied')).toEqual([]);
    expect(barText()).toBe('1 change not saved');
  });

  it('gives a copied Activity cell back with its song, also once the grid it was copied in is gone', async () => {
    const songs = { [fixturePlan({ canEdit: true }).activities[5].id]: [{ id: 911, title: 'Morning Mercies' }] };
    const first = render(<Harness songs={songs} />);
    select('5:0');
    key('5:0', 'c', { ctrlKey: true });
    const [copy] = copies;
    expect(copy['text/plain']).toBe('Fast Songs\nMorning Mercies');
    first.unmount();
    // Nothing kept here, as after a reload: the clipboard alone carries it.
    forgetCopy();
    const item = { types: ['text/plain', 'text/html'], getType: async (type: string) => ({ text: async () => copy[type] }) };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [item] } });
    render(<Harness />);
    select('6:0');
    await act(async () => {
      key('6:0', 'v', { ctrlKey: true });
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(within(cell('6:0')).getByRole('textbox')).toHaveValue('Fast Songs');
    expect(cell('6:0')).toHaveTextContent('Morning Mercies');
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('ends on a press elsewhere, and not on one in the table or its menu', () => {
    render(<Harness />);
    select('5:2');
    key('5:2', 'ArrowDown', { shiftKey: true });
    fireEvent.pointerDown(cell('6:2'));
    expect(marked()).toHaveLength(2);
    fireEvent.pointerDown(within(grid()).getAllByRole('columnheader')[3]);
    expect(marked()).toEqual([]);
  });
});

describe('a block that was clicked away from', () => {
  const click = (at: string) => {
    fireEvent.mouseDown(cell(at), { button: 0 });
    fireEvent.mouseUp(cell(at));
    fireEvent.click(cell(at));
  };
  const twoByTwo = () => {
    render(<Harness />);
    click('5:2');
    key('5:2', 'ArrowDown', { shiftKey: true });
    key('5:2', 'ArrowRight', { shiftKey: true });
    expect(marked()).toHaveLength(4);
  };

  it('stays ended when its first cell is clicked again', () => {
    twoByTwo();
    click('8:4');
    expect(marked()).toEqual([]);
    click('5:2');
    expect(marked()).toEqual([]);
  });

  it('stays ended after Enter has moved on and its first cell is clicked again', () => {
    twoByTwo();
    key('5:2', 'Enter');
    click('8:4');
    click('5:2');
    expect(marked()).toEqual([]);
  });

  it('leaves its other cells alone when Delete is pressed on its first cell', () => {
    twoByTwo();
    const before = cell('6:3').textContent;
    click('8:4');
    click('5:2');
    key('5:2', 'Delete');
    expect(cell('6:3').textContent).toBe(before);
  });
});

describe('copying a block', () => {
  it('writes tabbed text and a table at once, and marks the block as copied', () => {
    render(<Harness />);
    select('5:1');
    key('5:1', 'ArrowDown', { shiftKey: true });
    key('5:1', 'ArrowRight', { shiftKey: true });
    key('5:1', 'c', { ctrlKey: true });
    expect(copies).toHaveLength(1);
    const lines = copies[0]['text/plain'].split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0].split('\t')).toHaveLength(2);
    expect(held(copies[0]['text/html']).columns.map((column) => column.key)).toEqual(['DURATION', 'PEOPLE']);
    expect(marked('data-cp')).toEqual(['5:1', '5:2', '6:1', '6:2']);
    // A dashed edge stays when the block ends, until Escape.
    key('5:1', 'ArrowDown');
    expect(marked('data-cp')).toHaveLength(4);
    key('6:1', 'Escape');
    expect(marked('data-cp')).toEqual([]);
  });

  it('writes both forms for one cell too, and keeps its own dashed outline', () => {
    render(<Harness />);
    select('5:1');
    key('5:1', 'c', { metaKey: true });
    expect(copies[0]['text/plain']).toBe('15');
    expect(held(copies[0]['text/html']).rows).toHaveLength(1);
    expect(cell('5:1')).toHaveAttribute('data-copied');
    expect(marked('data-cp')).toEqual([]);
  });

  it('copies a value from before the editor as the cell shows it', () => {
    const plan = fixturePlan({ canEdit: true });
    const old = '**Sermon**\nNotes';
    plan.activities[6] = { ...plan.activities[6], detail: old, fields: { ...plan.activities[6].fields, DESCRIPTION: old } };
    render(<Harness plan={plan} />);
    select('6:3');
    key('6:3', 'c', { ctrlKey: true });
    expect(copies[0]['text/plain']).toBe('Sermon\nNotes');
    expect(copies[0]['text/html']).toContain('<strong>Sermon</strong>');
  });

  it('opens one menu for the whole block and keeps the block', () => {
    render(<Harness />);
    select('5:2');
    fireEvent.mouseDown(cell('8:4'), { shiftKey: true, button: 0 });
    fireEvent.contextMenu(cell('6:3'));
    const panel = menu(/^12 selected cells$/)!;
    expect(panel).toBeInTheDocument();
    expect(marked()).toHaveLength(12);
    fireEvent.pointerDown(panel);
    expect(marked()).toHaveLength(12);
    fireEvent.click(within(panel).getByRole('button', { name: 'Copy' }));
    expect(menu(/selected cells/)).not.toBeInTheDocument();
    expect(copies[0]['text/plain'].split('\n').length).toBeGreaterThanOrEqual(4);
  });

  it('keeps the focus where the block starts on a press that asks for its menu', () => {
    render(<Harness />);
    select('5:2');
    fireEvent.mouseDown(cell('6:3'), { shiftKey: true, button: 0 });
    // Not taken as given: a browser would focus the pressed cell, and the block would go with its first one.
    expect(fireEvent.mouseDown(cell('6:3'), { button: 2 })).toBe(false);
    expect(fireEvent.mouseDown(cell('6:2'), { button: 0, ctrlKey: true })).toBe(false);
    expect(fireEvent.mouseDown(cell('8:3'), { button: 2 })).toBe(true);
    expect(marked()).toHaveLength(4);
  });

  it('opens the menu from the keyboard, and a press outside the block opens that cell own menu', () => {
    render(<Harness />);
    select('5:2');
    key('5:2', 'ArrowDown', { shiftKey: true });
    key('5:2', 'F10', { shiftKey: true });
    expect(menu(/^2 selected cells$/)).toBeInTheDocument();
    fireEvent.contextMenu(cell('8:3'));
    expect(menu(/selected cells/)).not.toBeInTheDocument();
    expect(menu(/cell and row actions for MC2/)).toBeInTheDocument();
    expect(marked()).toEqual([]);
  });
});

describe('view only', () => {
  const VIEWER = fixturePlan({ canEdit: false });
  const songs = { [VIEWER.activities[5].id]: [{ id: 911, title: 'Morning Mercies', key: 'G' }] };
  const open = () => render(<Harness plan={VIEWER} initial={{ layout: 'bulk' }} songs={songs} />);

  it('selects a cell and a block by click, arrows and Shift', () => {
    open();
    select('5:0');
    expect(selected()).toBe('5:0');
    expect(cell('5:0')).toHaveAttribute('tabindex', '0');
    key('5:0', 'ArrowRight');
    expect(selected()).toBe('5:1');
    key('5:1', 'ArrowDown', { shiftKey: true });
    expect(marked()).toEqual(['5:1', '6:1']);
  });

  it('copies the block with people and songs, without the library key', () => {
    open();
    select('5:0');
    fireEvent.mouseDown(cell('6:2'), { shiftKey: true, button: 0 });
    key('5:0', 'c', { ctrlKey: true });
    const text = copies[0]['text/plain'];
    expect(text).toContain('"Fast Songs\nMorning Mercies"\t15\t');
    expect(text).toContain(VIEWER.activities[5].people[0].names[0]);
    expect(text).not.toContain('(G)');
  });

  it('has a menu of one entry, Copy', () => {
    open();
    fireEvent.contextMenu(cell('5:3'));
    const panel = menu(/^Selected cells$/)!;
    expect(within(panel).getAllByRole('button').map((b) => b.textContent)).toEqual(['Copy']);
    expect(menu(/cell and row actions/)).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button'));
    expect(copies).toHaveLength(1);
  });

  it('does nothing on paste, cut, Delete, Ctrl+B, typing, Enter, F2 and double-click', () => {
    open();
    select('5:3');
    const before = grid().innerHTML;
    for (const [k, init] of [['v', { ctrlKey: true }], ['x', { metaKey: true }], ['Delete'], ['b', { ctrlKey: true }], ['q'], ['Enter'], ['F2']] as const) key('5:3', k, init);
    // A Backspace nothing takes goes back a page in WebKit.
    for (const k of ['Delete', 'Backspace']) expect(fireEvent.keyDown(cell('5:3'), { key: k })).toBe(false);
    fireEvent.doubleClick(cell('5:3'));
    fireEvent.click(cell('5:3'), { detail: 2 });
    expect(grid().innerHTML).toBe(before);
    expect(grid().querySelectorAll('input, textarea, [contenteditable="true"]')).toHaveLength(0);
    expect(copies).toEqual([]);
  });

  it('leaves Tab to the browser, so the table can be left', () => {
    open();
    select('5:3');
    expect(fireEvent.keyDown(cell('5:3'), { key: 'Tab' })).toBe(true);
    expect(selected()).toBe('5:3');
  });
});

describe('the corner dots on touch', () => {
  const dot = (name: string) => screen.queryByRole('button', { name: 'Drag to change where the selection ' + name, hidden: true });

  it('show on a selected cell on a coarse pointer only, and grow the block when dragged', () => {
    mockMedia({ touch: true });
    render(<Harness />);
    expect(dot('ends')).not.toBeInTheDocument();
    select('5:3');
    expect(dot('starts')).toBeInTheDocument();
    fireEvent.pointerDown(dot('ends')!);
    fireEvent.pointerMove(cell('7:4'));
    expect(marked()).toHaveLength(6);
    fireEvent.pointerUp(cell('7:4'));
    fireEvent.pointerMove(cell('8:5'));
    expect(marked()).toHaveLength(6);
    // The top left dot: the bottom right corner stays.
    fireEvent.pointerDown(dot('starts')!);
    fireEvent.pointerMove(cell('6:3'));
    fireEvent.pointerUp(cell('6:3'));
    expect(marked()).toEqual(['6:3', '6:4', '7:3', '7:4']);
    expect(selected()).toBe('7:4');
  });

  it('are gone while a menu is open and while a cell is open, and there is none with a mouse', async () => {
    render(<Harness />);
    select('5:3');
    expect(dot('ends')).not.toBeInTheDocument();
    cleanup();
    mockMedia({ touch: true });
    render(<Harness />);
    select('5:3');
    fireEvent.contextMenu(cell('5:3'));
    expect(dot('ends')).not.toBeInTheDocument();
    fireEvent.keyDown(menu(/cell and row actions/)!, { key: 'Escape' });
    expect(dot('ends')).toBeInTheDocument();
    await act(async () => void key('5:3', 'F2'));
    expect(dot('ends')).not.toBeInTheDocument();
  });
});
