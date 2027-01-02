/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { StrictMode } from 'react';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { silentStepPending } from '@/v3/ui/overlayHistory';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, barText, clearMedia, draftSend, pressSave, saveBar, type HarnessProps } from '../__fixtures__/harness';

/*
 * Runsheet 756, the Table's cell menus: Clear contents, and Delete rows with a question. Through the screen and what
 * Save sends. Rows of the fixture: 5 Fast Songs, 6 MC1, 7 Slow Songs, 8 MC2, 9 Just A Minute.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const PLAN = fixturePlan({ canEdit: true });
const LAST = PLAN.activities.length - 1;

// By class, not by role: an open dialog takes the table out of the accessibility tree.
const grid = () => document.querySelector<HTMLElement>('.v3-bk-grid')!;
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const rows = () => [...grid().querySelectorAll<HTMLElement>('tbody tr[data-row]')];
const names = () => rows().map((row) => row.querySelector('textarea')!.value);
const struck = () => rows().flatMap((row) => (row.classList.contains('v3-dm-deleted') ? [row.querySelector('textarea')!.value] : []));
const reads = (at: string) => cell(at).querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')?.value ?? cell(at).querySelector('.v3-bk-view')?.innerHTML ?? cell(at).textContent;
const marked = () => grid().querySelectorAll('[data-rg]').length;
const said = () => document.querySelector('[data-block-note]')?.textContent ?? '';
const menu = () => screen.queryByRole('group', { name: /(cell and row actions for |selected cells$)/ });
const inMenu = (name: string) => within(menu()!).getByRole('button', { name });
const entries = () => [...menu()!.querySelectorAll<HTMLButtonElement>('.v3-bk-mi')];
const dialog = () => screen.queryByRole('dialog');
const inDialog = (name: string) => within(dialog()!).getByRole('button', { name });
const words = () => dialog()!.querySelector('.v3-sheet-b')!.textContent;
const key = (at: string, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(cell(at), { key: k, ...init });
const undo = (at = '0:0') => key(at, 'z', { ctrlKey: true });
const redo = (at = '0:0') => key(at, 'z', { ctrlKey: true, shiftKey: true });
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

/** Focus selects the first cell: a second click on it so soon would open it instead. */
const block = (from: string, to: string) => {
  act(() => cell(from).focus());
  fireEvent.mouseDown(cell(to), { shiftKey: true, button: 0 });
  fireEvent.click(cell(to), { shiftKey: true });
};
const openMenu = (at: string) => fireEvent.contextMenu(cell(at));
const press = (name: string) => fireEvent.click(inMenu(name));
const answer = (name: string) => fireEvent.click(inDialog(name));
/** The one-cell menu's delete, and the answer to it. */
const deleteRow = (at: string) => {
  openMenu(at);
  press('Delete row');
  answer('Delete row');
};

const show = (props: Partial<HarnessProps> = {}) => {
  const send = draftSend();
  const view = render(<Harness send={send} {...props} />);
  return { send, view };
};
const sent = (send: jest.Mock): SaveDraftInput => send.mock.calls.at(-1)![0];

/** Types into a closed cell and leaves it with Escape's opposite, Enter. */
function typeInto(at: string, value: string) {
  fireEvent.click(cell(at));
  key(at, 'F2');
  const field = cell(at).querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')!;
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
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
  await tick();
  // A closed question steps back over its history entry later. Still queued, the next test's push would cancel it,
  // and its Back would be taken for that step.
  await waitFor(() => expect(silentStepPending()).toBe(false));
});

describe('Clear contents on one cell', () => {
  it('is the last entry above the delete entry, and is not red', () => {
    show();
    openMenu('6:3');
    const [clear, remove] = entries().slice(-2);
    expect(clear).toHaveTextContent('Clear contents');
    expect(clear).not.toHaveClass('v3-bk-mi-bad');
    expect(remove).toHaveTextContent('Delete row');
    expect(remove).toHaveClass('v3-bk-mi-bad');
  });

  it('empties a text cell as one step, apart from the typing before and after it', async () => {
    show();
    const before = reads('6:3');
    openMenu('6:3');
    press('Clear contents');
    expect(menu()).toBeNull();
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
    expect(cell('6:3')).toHaveFocus();
    expect(barText()).toBe('1 change not saved');
    undo('6:3');
    expect(reads('6:3')).toBe(before);
    expect(barText()).toBe('');
    redo('6:3');
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
  });

  it('takes everyone off the activity from a People cell, as one step', () => {
    show();
    const before = cell('6:2').textContent;
    openMenu('6:2');
    press('Clear contents');
    expect(cell('6:2').textContent).not.toBe(before);
    expect(barText()).toBe('1 change not saved');
    openMenu('6:2');
    expect(inMenu('Clear contents')).toBeDisabled();
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    undo('6:2');
    expect(cell('6:2').textContent).toBe(before);
  });

  it.each([
    ['name', '6:0', 'MC1'],
    ['duration', '6:1', undefined],
  ])('opens a %s empty to be typed, and one Undo after typing takes back the typing alone', async (_what, at, was) => {
    show();
    const before = was ?? reads(at);
    openMenu(at);
    press('Clear contents');
    await tick();
    expect(cell(at)).toHaveAttribute('data-editing');
    expect(reads(at)).toBe('');
    const field = cell(at).querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')!;
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: '9' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    undo('0:0');
    expect(reads(at)).not.toBe('9');
    expect(reads(at)).not.toBe(before);
    undo('0:0');
    expect(reads(at)).toBe(before);
    expect(barText()).toBe('');
  });

  it('is a step apart from the typing just before it', () => {
    show();
    typeInto('6:0', 'MC one');
    openMenu('6:0');
    press('Clear contents');
    fireEvent.keyDown(cell('6:0').querySelector('textarea')!, { key: 'Enter' });
    expect(reads('6:0')).toBe('');
    undo('0:0');
    expect(reads('6:0')).toBe('MC one');
  });

  it('is disabled on a cell that is already empty: no text, no people, no name', async () => {
    show();
    // Fast Songs has no Detail.
    openMenu('5:3');
    expect(inMenu('Clear contents')).toBeDisabled();
    expect(inMenu('Delete row')).toBeEnabled();
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    // A new row with its name taken out has nothing on it; its duration can still be typed.
    openMenu('6:3');
    press('Insert below');
    await tick();
    const title = cell('7:0').querySelector('textarea')!;
    fireEvent.change(title, { target: { value: '' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    const disabled = ['7:0', '7:1', '7:2', '7:3'].map((at) => {
      openMenu(at);
      const off = (inMenu('Clear contents') as HTMLButtonElement).disabled;
      fireEvent.keyDown(menu()!, { key: 'Escape' });
      return [at, reads(at), off];
    });
    expect(disabled).toEqual([['7:0', '', true], ['7:1', expect.any(String), false], ['7:2', expect.any(String), true], ['7:3', expect.any(String), true]]);
  });
});

describe('Clear contents on several cells', () => {
  it('reads Clear contents and clears the block as before, with the note about names', () => {
    show();
    block('5:0', '6:3');
    openMenu('6:3');
    press('Clear contents');
    expect(said()).toBe('Activity names stay.');
    expect(reads('6:0')).toBe('MC1');
    expect(cell('6:3')).not.toHaveTextContent('Welcome');
    expect(marked()).toBe(8);
  });
});

describe('the delete entry', () => {
  it('counts the rows the block touches, leaving out deleted ones, and is disabled with none left', () => {
    show();
    block('6:1', '8:3');
    openMenu('6:1');
    expect(inMenu('Delete 3 rows')).toHaveClass('v3-bk-mi-bad');
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    deleteRow('7:0');
    block('6:1', '8:3');
    openMenu('6:1');
    expect(inMenu('Delete 2 rows')).toBeEnabled();
    press('Delete 2 rows');
    answer('Delete 2 rows');
    block('6:1', '8:3');
    openMenu('6:1');
    expect(inMenu('Delete rows')).toBeDisabled();
  });

  it('reads Delete row for a block within one row', () => {
    show();
    block('6:1', '6:3');
    openMenu('6:2');
    press('Delete row');
    expect(dialog()).toHaveAccessibleName('Delete this row?');
  });

  it('is not there, nor Clear contents, for someone who may only read', () => {
    show({ plan: fixturePlan({ canEdit: false }) });
    openMenu('6:3');
    const only = () => within(screen.getByRole('group', { name: 'Selected cells' })).getAllByRole('button').map((button) => button.textContent);
    expect(only()).toEqual(['Copy']);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Selected cells' }), { key: 'Escape' });
    block('6:1', '8:3');
    openMenu('7:2');
    expect(only()).toEqual(['Copy']);
  });
});

describe('the question before a delete', () => {
  const ask = () => {
    block('5:1', '9:3');
    openMenu('7:2');
    press('Delete 5 rows');
  };

  it('names the rows in table order, says what moves, and opens on Cancel', () => {
    show();
    ask();
    expect(dialog()).toHaveAccessibleName('Delete 5 rows?');
    // All five go: 15, 3, 20, 5 and 1 minutes. One row alone would move the rest by far less.
    expect(words()).toBe('Fast Songs, MC1, Slow Songs and 2 more. Sermon and what follows start 44 min earlier, 9:00 AM.');
    expect(inDialog('Cancel')).toHaveFocus();
    expect(inDialog('Delete 5 rows')).toHaveClass('v3-btn-danger');
    expect(struck()).toEqual([]);
    expect(barText()).toBe('');
  });

  it('says nothing of moving when nothing moves', () => {
    show();
    const plan = PLAN.activities;
    deleteRow(LAST + ':0');
    // The last row left has no row after it; with no minutes, the end stays too.
    typeInto(LAST - 1 + ':1', '0');
    openMenu(LAST - 1 + ':0');
    press('Delete row');
    expect(words()).toBe(plan[LAST - 1].titleText + '.');
  });

  it.each([
    ['Cancel', () => answer('Cancel')],
    ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
    ['the close button', () => answer('Close')],
    [
      'the scrim',
      () => {
        const scrim = document.querySelector('.v3-scrim')!;
        fireEvent.pointerDown(scrim);
        fireEvent.click(scrim);
      },
    ],
    ['Back', () => act(() => window.history.back())],
  ])('is closed by %s with nothing changed, the focus back on the cell and the block kept', async (_how, close) => {
    show();
    ask();
    await tick();
    close();
    await waitFor(() => expect(dialog()).toBeNull());
    await waitFor(() => expect(cell('7:2')).toHaveFocus());
    expect(marked()).toBe(15);
    expect(struck()).toEqual([]);
    expect(barText()).toBe('');
  });

  // A development build runs each effect twice as it mounts, the question's focus handling with it.
  it('still hands the focus back and keeps the block where effects run twice', async () => {
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    await tick();
    ask();
    await tick();
    answer('Cancel');
    await tick();
    expect(cell('7:2')).toHaveFocus();
    expect(marked()).toBe(15);
  });

  it('keeps the selected cell of a one-cell menu', async () => {
    show();
    openMenu('6:3');
    press('Delete row');
    await tick();
    answer('Cancel');
    await tick();
    expect(cell('6:3')).toHaveFocus();
    expect(cell('6:3')).toHaveAttribute('data-selected');
  });

  it('deletes only what is still there when rows go before the answer', async () => {
    const plan = fixturePlan({ canEdit: true });
    const send = draftSend();
    const view = render(<Harness plan={plan} send={send} />);
    block('6:1', '7:3');
    openMenu('6:1');
    press('Delete 2 rows');
    const without = { ...plan, loadedAt: new Date(Date.parse(plan.loadedAt) + 60_000).toISOString(), activities: plan.activities.filter((row) => row.titleText !== 'MC1') };
    await act(async () => view.rerender(<Harness plan={without} send={send} />));
    expect(dialog()).toHaveAccessibleName('Delete this row?');
    answer('Delete row');
    expect(struck()).toEqual(['Slow Songs']);
  });

  it('closes once none of its rows is left, and the block keys work again', async () => {
    const plan = fixturePlan({ canEdit: true });
    const send = draftSend();
    const view = render(<Harness plan={plan} send={send} />);
    block('6:1', '7:3');
    openMenu('6:1');
    press('Delete 2 rows');
    const without = { ...plan, loadedAt: new Date(Date.parse(plan.loadedAt) + 60_000).toISOString(), activities: plan.activities.filter((row) => !['MC1', 'Slow Songs'].includes(row.titleText)) };
    await act(async () => view.rerender(<Harness plan={without} send={send} />));
    expect(dialog()).toBeNull();
    block('2:1', '3:3');
    expect(marked()).toBe(6);
    fireEvent.pointerDown(document.body);
    expect(marked()).toBe(0);
  });

  it('closes when editing is taken away', async () => {
    const send = draftSend();
    const view = render(<Harness plan={fixturePlan({ canEdit: true })} send={send} />);
    openMenu('6:0');
    press('Delete row');
    await act(async () => view.rerender(<Harness plan={fixturePlan({ canEdit: false })} send={send} />));
    expect(dialog()).toBeNull();
    expect(struck()).toEqual([]);
  });

  it('deletes nothing once a Save has locked the draft', async () => {
    const send = jest.fn(() => new Promise<SaveDraftResult>(() => undefined));
    render(<Harness send={send} />);
    typeInto('0:1', '12');
    openMenu('6:0');
    press('Delete row');
    await act(async () => {
      fireEvent.click(within(saveBar()).getByRole('button', { name: 'Save', hidden: true }));
    });
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(inDialog('Delete row')).toBeDisabled();
    answer('Delete row');
    expect(struck()).toEqual([]);
    answer('Cancel');
    expect(dialog()).toBeNull();
  });
});

describe('a confirmed delete', () => {
  it('takes several rows as one step: one Undo brings all back, one Redo deletes them again', () => {
    show();
    const before = names();
    block('6:1', '8:3');
    openMenu('7:2');
    press('Delete 3 rows');
    answer('Delete 3 rows');
    expect(struck()).toEqual(['MC1', 'Slow Songs', 'MC2']);
    expect(marked()).toBe(0);
    undo('9:2');
    expect(struck()).toEqual([]);
    expect(names()).toEqual(before);
    expect(barText()).toBe('');
    redo('9:2');
    expect(struck()).toEqual(['MC1', 'Slow Songs', 'MC2']);
  });

  it('takes stored and unsaved new rows together as one step, and Save sends what one by one would', async () => {
    const together = show();
    openMenu('6:3');
    press('Insert below');
    await tick();
    const title = cell('7:0').querySelector('textarea')!;
    fireEvent.change(title, { target: { value: 'Offering' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    const before = names();
    block('6:1', '8:3');
    openMenu('6:1');
    press('Delete 3 rows');
    expect(words()).toContain('MC1, Offering and Slow Songs.');
    answer('Delete 3 rows');
    expect(names()).toEqual(before.filter((name) => name !== 'Offering'));
    expect(struck()).toEqual(['MC1', 'Slow Songs']);
    undo('0:0');
    expect(names()).toEqual(before);
    expect(struck()).toEqual([]);
    redo('0:0');
    await pressSave();
    const atOnce = sent(together.send);
    cleanup();
    await tick();

    const apart = show();
    deleteRow('6:0');
    deleteRow('7:0');
    await pressSave();
    expect(atOnce.deletes).toEqual(sent(apart.send).deletes);
    expect(atOnce.newRows).toEqual([]);
    expect(atOnce.fields).toEqual(sent(apart.send).fields);
    expect(atOnce.moves).toEqual(sent(apart.send).moves);
  });

  it('of the first row lands on the row under it', async () => {
    show();
    deleteRow('0:1');
    await waitFor(() => expect(cell('1:1')).toHaveFocus());
    expect(struck()).toEqual([names()[0]]);
  });

  it('of the last row lands on the row above it', async () => {
    show();
    deleteRow(LAST + ':1');
    await waitFor(() => expect(cell(LAST - 1 + ':1')).toHaveFocus());
  });

  it('of a block lands on the next row that stays, passing over ones already deleted', async () => {
    show();
    deleteRow('9:0');
    block('6:1', '8:3');
    openMenu('6:2');
    press('Delete 3 rows');
    answer('Delete 3 rows');
    await waitFor(() => expect(cell('10:2')).toHaveFocus());
    expect(cell('10:2')).toHaveAttribute('data-selected');
  });

  it('of every row lands on the cell it came from, with one Undo for all', async () => {
    show();
    const count = PLAN.activities.length;
    block('0:0', LAST + ':2');
    openMenu('3:1');
    press(`Delete ${count} rows`);
    answer(`Delete ${count} rows`);
    await waitFor(() => expect(cell('3:1')).toHaveFocus());
    expect(struck()).toHaveLength(count);
    expect(marked()).toBe(0);
    undo('3:1');
    expect(struck()).toEqual([]);
  });
});

describe('every row, asked from a new row that goes without a trace', () => {
  it('lands on a row still shown', async () => {
    show();
    openMenu('6:3');
    press('Insert below');
    await tick();
    const title = cell('7:0').querySelector('textarea')!;
    fireEvent.keyDown(title, { key: 'Enter' });
    block('0:0', LAST + 1 + ':2');
    openMenu('7:1');
    const count = PLAN.activities.length + 1;
    press(`Delete ${count} rows`);
    answer(`Delete ${count} rows`);
    await waitFor(() => expect(cell('0:1')).toHaveFocus());
    expect(struck()).toHaveLength(PLAN.activities.length);
  });
});

describe('by keyboard alone', () => {
  const down = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });

  it('opens with Shift+F10, reaches both entries with the arrows, and comes back to the table', async () => {
    show();
    act(() => cell('6:3').focus());
    down('Escape');
    fireEvent.keyDown(cell('6:3'), { key: 'F10', shiftKey: true });
    await waitFor(() => expect(inMenu('Cut')).toHaveFocus());
    down('End');
    expect(inMenu('Delete row')).toHaveFocus();
    down('ArrowUp');
    expect(inMenu('Clear contents')).toHaveFocus();
    down('ArrowDown');
    // Enter on a focused button is its click.
    fireEvent.click(document.activeElement!);
    expect(inDialog('Cancel')).toHaveFocus();
    const order = within(dialog()!).getAllByRole('button').map((button) => button.textContent || button.getAttribute('aria-label'));
    expect(order).toEqual(['Close', 'Cancel', 'Delete row']);
    act(() => inDialog('Delete row').focus());
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(cell('7:3')).toHaveFocus());
    expect(struck()).toEqual(['MC1']);
  });
});
