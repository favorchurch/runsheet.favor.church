/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { embedCellUrl, extractCellUrl } from '@/lib/richText';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, barText, clearMedia, draftSend, mockMedia, pressSave } from '../../__fixtures__/harness';

/*
 * Issue 671, clearing, cutting and formatting a block on the real workspace and grid. Through the screen, the
 * clipboard and what Save sends.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/** Columns: Activity, Duration, People, Detail, Main instrument. Rows: ... 5 Fast Songs, 6 MC1, 7 Slow Songs, 8 MC2. */
const grid = () => screen.getByRole('table', { name: /^Table grid$/ });
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
/** What a cell reads: its box, or its words. */
const reads = (at: string) => cell(at).querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')?.value ?? cell(at).querySelector('.v3-bk-view')?.innerHTML ?? cell(at).textContent;
const block = (from: string, to: string) => {
  fireEvent.click(cell(from));
  fireEvent.mouseDown(cell(to), { shiftKey: true, button: 0 });
  fireEvent.click(cell(to), { shiftKey: true });
};
const key = (at: string, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(cell(at), { key: k, ...init });
const undo = (at: string) => key(at, 'z', { ctrlKey: true });
const redo = (at: string) => key(at, 'z', { ctrlKey: true, shiftKey: true });
const marked = () => grid().querySelectorAll('[data-rg]').length;
const said = () => document.querySelector('[data-block-note]')?.textContent ?? '';
const snapshot = (cells: readonly string[]) => cells.map(reads);
const cellsOf = (rows: number[], cols: number[]) => rows.flatMap((row) => cols.map((col) => row + ':' + col));
const blockMenu = () => screen.queryByRole('group', { name: /selected cells$/ });

let copies: Array<Record<string, string>>;
beforeEach(() => {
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
afterEach(() => {
  cleanup();
  clearMedia();
  jest.useRealTimers();
  delete (document as { execCommand?: unknown }).execCommand;
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('clear', () => {
  it('empties text, people and durations, keeps names and songs, says so, and is one step both ways', () => {
    const songs = { [fixturePlan({ canEdit: true }).activities[5].id]: [{ id: 911, title: 'Morning Mercies' }] };
    render(<Harness songs={songs} />);
    const all = cellsOf([5, 6], [0, 1, 2, 3]);
    const before = snapshot(all);
    block('5:0', '6:3');
    expect(key('5:0', 'Delete')).toBe(false);
    expect(reads('5:0')).toBe('Fast Songs');
    expect(cell('5:0')).toHaveTextContent('Morning Mercies');
    expect(reads('6:0')).toBe('MC1');
    expect([reads('5:1'), reads('6:1')]).toEqual(['0', '0']);
    expect(cell('5:2')).not.toHaveTextContent('Ana Lopez');
    expect(cell('6:3')).not.toHaveTextContent('Welcome and invite');
    // Fast Songs has no Detail: it is no change. Two durations, two people, one Detail.
    expect(barText()).toContain('5 changes');
    expect(said()).toBe('Activity names stay.');
    expect(marked()).toBe(8);
    const after = snapshot(all);
    undo('5:0');
    expect(snapshot(all)).toEqual(before);
    expect(barText()).toBe('');
    redo('5:0');
    expect(snapshot(all)).toEqual(after);
  });

  it('says one name, takes Backspace too, and nothing when no name is in the block', () => {
    render(<Harness />);
    block('5:0', '5:1');
    key('5:0', 'Backspace');
    expect(said()).toBe('The activity name stays.');
    block('6:1', '6:3');
    key('6:1', 'Delete');
    expect(said()).toBe('');
  });

  it('still opens one Activity cell empty on Delete', () => {
    render(<Harness />);
    fireEvent.click(cell('6:0'));
    key('6:0', 'Delete');
    expect(cell('6:0')).toHaveAttribute('data-editing');
    expect(reads('6:0')).toBe('');
    expect(said()).toBe('');
  });

  it('keeps a heading title and set time, and saves stored rows, new rows and headings', async () => {
    const plan = fixturePlan({ canEdit: true });
    plan.sectionsEnabled = true;
    plan.activities[6] = { ...plan.activities[6], section: { kind: 'length', minutes: 30 }, durationMinutes: 0, fields: { SECTION: 'length:30' } };
    const send = draftSend();
    render(<Harness plan={plan} send={send} />);
    // A new row, inserted under MC2 and given a name.
    fireEvent.contextMenu(cell('8:3'));
    fireEvent.click(screen.getByRole('button', { name: 'Insert below' }));
    await act(async () => {});
    const title = within(cell('9:0')).getByRole('textbox');
    fireEvent.change(title, { target: { value: 'Offering' } });
    fireEvent.keyDown(title, { key: 'Escape' });
    if (reads('9:0') !== 'Offering') fireEvent.change(within(cell('9:0')).getByRole('textbox'), { target: { value: 'Offering' } });
    block('5:0', '9:3');
    key('5:0', 'Delete');
    expect(reads('6:0')).toBe(plan.activities[6].titleText);
    expect(cell('6:1')).toHaveTextContent('30 min');
    await pressSave();
    expect(send).toHaveBeenCalledTimes(1);
    const input = send.mock.calls[0][0] as SaveDraftInput;
    const sent = new Map(input.fields.map((f) => [f.itemId + '|' + f.field, f.value]));
    const [fast, heading] = [plan.activities[5].id, plan.activities[6].id];
    expect(sent.get(fast + '|DURATION')).toBe('0');
    expect(sent.get(fast + '|PLATFORM')).toBe('');
    expect(sent.get(heading + '|PLATFORM')).toBe('');
    expect(sent.has(heading + '|DURATION')).toBe(false);
    expect(sent.has(heading + '|SECTION')).toBe(false);
    expect(input.fields.some((f) => f.field === 'SONGITEMID' || f.field === 'SONGKEYS' || f.field === 'ACTIVITYTITLE')).toBe(false);
    expect(input.newRows).toHaveLength(1);
    expect(barText()).not.toContain('not saved');
  });
});

describe('cut', () => {
  it('copies the block, then clears it as one step', () => {
    render(<Harness />);
    block('6:0', '6:3');
    key('6:0', 'x', { ctrlKey: true });
    expect(copies).toHaveLength(1);
    expect(copies[0]['text/plain']).toContain('MC1\t3\t');
    expect(copies[0]['text/plain']).toContain('Welcome and invite for prayer.');
    expect(reads('6:0')).toBe('MC1');
    expect(reads('6:1')).toBe('0');
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
    expect(said()).toBe('The activity name stays.');
    undo('6:0');
    expect(reads('6:1')).toBe('3');
    expect(cell('6:3')).toHaveTextContent('Welcome and invite for prayer.');
  });

  it('copies one Activity cell and leaves its name', () => {
    render(<Harness />);
    fireEvent.click(cell('6:0'));
    key('6:0', 'x', { metaKey: true });
    expect(copies[0]['text/plain']).toBe('MC1');
    expect(cell('6:0')).not.toHaveAttribute('data-editing');
    expect(reads('6:0')).toBe('MC1');
    expect(said()).toBe('The activity name stays.');
    expect(barText()).toBe('');
  });
});

describe('format by key', () => {
  it('goes one way for the whole block, leaves empty cells, and the next typing does not join it', () => {
    // MC1's Detail is italic already.
    const plan = fixturePlan({ canEdit: true });
    const slanted = '<p><em>Welcome and invite for prayer.</em></p>';
    plan.activities[6] = { ...plan.activities[6], detail: slanted, fields: { DESCRIPTION: slanted } };
    render(<Harness plan={plan} />);
    // Detail and Main instrument of Fast Songs and MC1: Fast Songs has no Detail.
    const all = cellsOf([5, 6], [3, 4]);
    const before = snapshot(all);
    block('5:3', '6:4');
    expect(key('5:3', 'b', { ctrlKey: true })).toBe(false);
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('<strong>');
    expect(reads('5:3')).toBe(before[0]);
    expect(barText()).toContain('3 changes');
    // All have it: off again, which is no change from what is stored.
    key('5:3', 'b', { ctrlKey: true });
    expect(barText()).toBe('');
    // One cell has it: on for all, never off for that one.
    block('5:4', '6:3');
    key('5:4', 'i', { metaKey: true });
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('<em>');
    key('5:4', 'u', { ctrlKey: true });
    for (const at of ['5:4', '6:4']) expect(reads(at)).toContain('<u>');
    // Typing after it is a step of its own.
    fireEvent.click(cell('6:1'));
    key('6:1', 'F2');
    fireEvent.change(within(cell('6:1')).getByRole('textbox'), { target: { value: '9' } });
    fireEvent.keyDown(within(cell('6:1')).getByRole('textbox'), { key: 'Enter' });
    undo('7:1');
    expect(reads('6:1')).toBe('3');
    expect(reads('5:4')).toContain('<u>');
    undo('7:1');
    expect(reads('5:4')).not.toContain('<u>');
    expect(reads('5:4')).toContain('<em>');
  });

  it('keeps a cell link and the lists through Undo and Redo', async () => {
    const plan = fixturePlan({ canEdit: true });
    const linked = embedCellUrl('<p>Run of show</p>', 'https://example.com/a');
    plan.activities[5] = { ...plan.activities[5], detail: linked, fields: { DESCRIPTION: linked } };
    const send = draftSend();
    render(<Harness plan={plan} send={send} />);
    const list = reads('8:3');
    block('5:3', '8:3');
    key('5:3', 'b', { ctrlKey: true });
    expect(reads('8:3')).toContain('<ul>');
    undo('5:3');
    expect(reads('8:3')).toBe(list);
    redo('5:3');
    expect(reads('8:3')).toContain('<li><p><strong>Tithes and offerings</strong></p></li>');
    await pressSave();
    const sent = (send.mock.calls[0][0] as SaveDraftInput).fields.find((f) => f.itemId === plan.activities[5].id && f.field === 'DESCRIPTION')!;
    expect(sent.value).toContain('<strong>Run of show</strong>');
    expect(extractCellUrl(sent.value).url).toBe('https://example.com/a');
  });
});

describe('the block menu', () => {
  const open = () => {
    render(<Harness />);
    block('5:3', '6:4');
    fireEvent.contextMenu(cell('6:4'));
    return blockMenu()!;
  };
  const press = (name: string) => fireEvent.click(within(blockMenu()!).getByRole('button', { name }));

  it('holds Cut, Copy, Paste, the format tools and Clear', () => {
    const panel = open();
    const names = within(panel)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(names.slice(0, 3)).toEqual(['Cut', 'Copy', 'Paste']);
    expect(names).toEqual(expect.arrayContaining(['Bold', 'Italic', 'Underline', 'Strikethrough', 'Bulleted list', 'Align centre', 'Clear formatting']));
    expect(names[names.length - 1]).toBe('Clear');
    expect(names).not.toContain('Insert below');
  });

  it('has no format tools for a block without words', () => {
    render(<Harness />);
    block('5:1', '6:2');
    fireEvent.contextMenu(cell('6:2'));
    expect(within(blockMenu()!).queryByRole('button', { name: 'Bold' })).not.toBeInTheDocument();
    expect(within(blockMenu()!).getByRole('button', { name: 'Clear' })).toBeInTheDocument();
  });

  it('formats every text cell, stays open, and shows the tool pressed only when all have it', () => {
    open();
    const bold = () => within(blockMenu()!).getByRole('button', { name: 'Bold' });
    expect(bold()).toHaveAttribute('aria-pressed', 'false');
    press('Bold');
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('<strong>');
    expect(bold()).toHaveAttribute('aria-pressed', 'true');
    press('Bulleted list');
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('<ul>');
    press('Align centre');
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('text-align: center');
    press('Text colour');
    fireEvent.click(screen.getAllByRole('radio')[1]);
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).toContain('color:');
    press('Clear formatting');
    for (const at of ['5:4', '6:3', '6:4']) expect(reads(at)).not.toMatch(/<strong>|<ul>|text-align|color:/);
    expect(blockMenu()).toBeInTheDocument();
  });

  it('cuts and clears from its rows', () => {
    open();
    press('Cut');
    expect(copies).toHaveLength(1);
    expect(blockMenu()).not.toBeInTheDocument();
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
    undo('5:3');
    expect(cell('6:3')).toHaveTextContent('Welcome');
    fireEvent.contextMenu(cell('6:4'));
    press('Clear');
    expect(blockMenu()).not.toBeInTheDocument();
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
    expect(marked()).toBe(4);
  });

  it('opens by press and hold and by the Menu key', () => {
    jest.useFakeTimers();
    mockMedia({ touch: true });
    render(<Harness />);
    block('5:3', '6:4');
    key('5:3', 'ContextMenu');
    expect(blockMenu()).toBeInTheDocument();
    fireEvent.keyDown(blockMenu()!, { key: 'Escape' });
    const held = new MouseEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 });
    Object.defineProperty(held, 'pointerType', { value: 'touch' });
    fireEvent(cell('6:4'), held);
    act(() => void jest.advanceTimersByTime(700));
    expect(blockMenu()).toHaveAccessibleName('4 selected cells');
  });
});

describe('the note', () => {
  const clearOne = () => {
    block('5:0', '5:1');
    key('5:0', 'Delete');
  };

  it('is drawn at the block and leaves after 7 seconds', () => {
    jest.useFakeTimers();
    render(<Harness />);
    clearOne();
    expect(document.querySelector('.v3-bk-said')).toHaveTextContent('The activity name stays.');
    act(() => void jest.advanceTimersByTime(6900));
    expect(said()).toBe('The activity name stays.');
    act(() => void jest.advanceTimersByTime(200));
    expect(said()).toBe('');
    expect(document.querySelector('.v3-bk-said')).toBeNull();
  });

  it('leaves with the next press or key, not with a modifier alone', () => {
    render(<Harness />);
    clearOne();
    key('5:0', 'Control', { ctrlKey: true });
    expect(said()).toBe('The activity name stays.');
    key('5:0', 'ArrowDown');
    expect(said()).toBe('');
    clearOne();
    fireEvent.pointerDown(document.body);
    expect(said()).toBe('');
  });
});

describe('while a Save is on its way', () => {
  it('closes the menu and does nothing', async () => {
    const send = jest.fn(() => new Promise<SaveDraftResult>(() => undefined));
    render(<Harness send={send} />);
    block('7:1', '7:1');
    fireEvent.click(cell('7:1'));
    key('7:1', 'F2');
    fireEvent.change(within(cell('7:1')).getByRole('textbox'), { target: { value: '9' } });
    fireEvent.keyDown(within(cell('7:1')).getByRole('textbox'), { key: 'Enter' });
    block('5:1', '6:3');
    fireEvent.contextMenu(cell('6:3'));
    expect(blockMenu()).toBeInTheDocument();
    await pressSave();
    expect(send).toHaveBeenCalled();
    expect(blockMenu()).not.toBeInTheDocument();
    block('5:1', '6:3');
    const before = snapshot(cellsOf([5, 6], [1, 2, 3]));
    for (const [k, init] of [['Delete'], ['x', { ctrlKey: true }], ['b', { ctrlKey: true }], ['c', { ctrlKey: true }]] as const) key('5:1', k, init);
    fireEvent.contextMenu(cell('6:3'));
    expect(blockMenu()).not.toBeInTheDocument();
    expect(snapshot(cellsOf([5, 6], [1, 2, 3]))).toEqual(before);
    expect(copies).toEqual([]);
    expect(said()).toBe('');
  });
});

describe('a deleted row in a block', () => {
  it('is left alone', () => {
    render(<Harness />);
    fireEvent.contextMenu(cell('6:3'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete activity' }));
    block('5:0', '7:3');
    key('5:0', 'Delete');
    expect(cell('6:3')).toHaveTextContent('Welcome and invite for prayer.');
    expect(reads('6:1')).toBe('3');
    expect(said()).toBe('Activity names stay.');
  });
});
