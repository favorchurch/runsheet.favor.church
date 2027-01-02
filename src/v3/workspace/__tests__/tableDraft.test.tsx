/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { dayBar } from '@/v3/actions/__fixtures__/compareMenu';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { clearMedia, MANILA, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { openDraftDevice } from '@/v3/draft/device/store';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { DURATION_HINT } from '@/v3/bulk/cells';
import { TITLE_REQUIRED } from '@/v3/sync/values';
import type { ApplyClient } from '@/v3/apply/client';
import { createApplyController } from '@/v3/apply/controller';
import { bar as workspaceBar, rowMenu, Screen, stored, titles, world, type World } from '../__fixtures__/cardsDraft';
import { ACT } from '../fixtures/data';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Runsheet 542, the Table: every change joins one draft, and nothing is sent before Save. */

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const rowEls = () => [...grid().querySelectorAll<HTMLElement>('tbody tr[data-row]')];
const names = () => rowEls().map((tr) => tr.querySelector('textarea')!.value);
const rowNamed = (name: string) => rowEls().find((tr) => tr.querySelector('textarea')!.value === name)!;
const titleCell = (name: string) => rowNamed(name).querySelector<HTMLElement>('th')!;
const minutes = (name: string) => within(grid()).getByRole('textbox', { name: `Duration, ${name}` }) as HTMLInputElement;
const cellOf = (box: HTMLElement) => box.closest<HTMLElement>('td, th')!;
const startOf = (name: string) => rowNamed(name).querySelector('.tc-act-time')!.textContent;
const barText = () => document.querySelector('.v3-dbar-msg')?.textContent ?? '';
const bar = () => document.querySelector<HTMLElement>('.v3-dbar')!;
const barButton = (name: string) => within(bar()).getByRole('button', { name });
const chip = () => document.querySelector('.v3-sync')!.textContent;

function show(w: World, props: Partial<Parameters<typeof Screen>[0]> = {}) {
  render(<Screen world={w} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
}

/** Selects a cell and opens it with F2, as at a keyboard. */
function openCell(box: HTMLElement) {
  const cell = cellOf(box);
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  return cell;
}

const typeMinutes = (name: string, value: string) => {
  openCell(minutes(name));
  fireEvent.change(minutes(name), { target: { value } });
  fireEvent.keyDown(minutes(name), { key: 'Enter' });
};

const titleBox = (name: string) => titleCell(name).querySelector('textarea')!;
const typeTitle = (name: string, value: string) => {
  const box = titleBox(name);
  openCell(box);
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: 'Enter' });
};

/** The cell menu of a row's Activity cell, and one of its actions. */
function menu(name: string, action: string) {
  fireEvent.contextMenu(titleCell(name));
  fireEvent.click(screen.getByRole('button', { name: action }));
}
/** Answers the Table's question before a delete. */
const answerDelete = (label = 'Delete row') => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }));
const deleteRow = (name: string, label = 'Delete row') => {
  menu(name, label);
  answerDelete(label);
};

const keys = (key: string, more: { shiftKey?: boolean } = {}) =>
  fireEvent.keyDown(document.querySelector('.v3-bk-grid [data-selected]') ?? document.body, { key, ctrlKey: true, ...more });
const clipKey = (cell: HTMLElement, key: string) => {
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key, ctrlKey: true });
};
const save = async () => {
  await act(async () => {
    fireEvent.click(barButton('Save'));
  });
};
const sent = (w: World): SaveDraftInput => w.send.mock.calls.at(-1)![0];
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));
/** Focus goes to the bar's Save, as on a press: the open cell is left. */
const leaveForSave = async () => {
  // The grid ignores focus moving in the moment it moved it itself.
  await tick();
  act(() => barButton('Save').focus());
};
/** Stored, and the answer lists one changed value, as the server does. */
const changed =
  (itemId: number, field: string, before: string, after: string) =>
  async (input: SaveDraftInput): Promise<SaveDraftResult> => ({
    ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>),
    changes: [{ kind: 'field', itemId, field, fieldKind: 'duration', before, after, title: 'All-In Huddle' }],
  });

/** Everything stored but the fields `not` names. */
const partly =
  (not: string) =>
  async (input: SaveDraftInput): Promise<SaveDraftResult> => {
    const all = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
    return { ...all, status: 'partial', items: all.items.map((item) => (item.target.kind === 'field' && item.target.field === not ? { ...item, state: 'not-stored' as const } : item)) };
  };

beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  clearMedia();
  jest.restoreAllMocks();
  await act(() => new Promise((r) => setTimeout(r, 30)));
});

describe('every change joins one draft and sends nothing', () => {
  it('typing marks the cells, counts them in the bar and the chip, and retimes the later rows', async () => {
    const w = world();
    show(w);
    expect(barText()).toBe('');
    const later = startOf('Doors Open');
    typeMinutes('All-In Huddle', '20');
    typeTitle('MC2', 'MC2 and offering');
    expect(barText()).toBe('2 changes not saved');
    expect(chip()).toBe('2 not saved');
    expect(cellOf(minutes('All-In Huddle'))).toHaveClass('v3-dm-changed');
    expect(titleCell('MC2 and offering')).toHaveClass('v3-dm-changed');
    expect(cellOf(minutes('Doors Open'))).not.toHaveClass('v3-dm-changed');
    expect(startOf('Doors Open')).not.toBe(later);
    expect(screen.getByText('Same plan as Cards. Nothing is stored until you save.')).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 400)));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(w.requests()).toBe(0);
  });

  it('a new, an inserted, a moved and a deleted row are marked, and Restore takes the delete back', async () => {
    const w = world();
    show(w);
    const count = rowEls().length;
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(rowEls()).toHaveLength(count + 1);
    expect(rowEls().at(-1)!).toHaveClass('v3-dm-new');
    expect(rowEls().at(-1)!).toHaveTextContent('New');
    expect(barText()).toBe('1 change not saved');

    menu('Runsheet Huddle', 'Insert below');
    expect(rowEls()[1]).toHaveClass('v3-dm-new');

    menu('Doors Open', 'Move up');
    expect(names().indexOf('Doors Open')).toBeLessThan(names().indexOf('All Teams Prep, Doors Open'));
    expect(rowNamed('Doors Open')).toHaveClass('v3-dm-moved');
    expect(titleCell('Doors Open')).toHaveTextContent('Moved up 1');

    const at = names().indexOf('Just A Minute');
    deleteRow('Just A Minute');
    expect(names().indexOf('Just A Minute')).toBe(at);
    expect(rowNamed('Just A Minute')).toHaveClass('v3-dm-deleted');
    expect(titleCell('Just A Minute')).toHaveTextContent('Deleted · Restore');
    expect(barText()).toBe('4 changes not saved');
    // Struck through, it takes no typing.
    openCell(minutes('Just A Minute'));
    expect(minutes('Just A Minute')).toHaveAttribute('readonly');
    expect(w.requests()).toBe(0);

    fireEvent.click(within(rowNamed('Just A Minute')).getByRole('button', { name: 'Restore' }));
    expect(rowNamed('Just A Minute')).not.toHaveClass('v3-dm-deleted');
    expect(barText()).toBe('3 changes not saved');
    expect(w.requests()).toBe(0);
  });

  it('a copy pasted and a cell cut or cleared are changes of the draft', async () => {
    const w = world();
    show(w);
    clipKey(cellOf(minutes('All-In Huddle')), 'c');
    clipKey(cellOf(minutes('MC2')), 'v');
    await waitFor(() => expect(minutes('MC2').value).toBe('15'));
    const people = rowNamed('MC2').querySelector<HTMLElement>('td.v3-bk-ppl')!;
    clipKey(people, 'x');
    expect(people).toHaveClass('v3-dm-changed');
    expect(barText()).toBe('2 changes not saved');
    expect(w.requests()).toBe(0);
  });

  it('Save sends the whole draft in one request, then the bar says Saved and the marks go', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    deleteRow('Just A Minute');
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await act(async () => void keys('s'));
    await waitFor(() => expect(barText()).toBe('Saved'));
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.requests()).toBe(1);
    expect(sent(w).fields).toEqual([expect.objectContaining({ field: DURATION_FIELD_KEY, value: '20' })]);
    expect(sent(w).deletes).toEqual([expect.objectContaining({ itemId: ACT.justAMinute })]);
    expect(sent(w).newRows).toHaveLength(1);
    expect(document.querySelector('.v3-dm-changed, .v3-dm-new, .v3-dm-deleted')).toBeNull();
  });
});

describe('the keys', () => {
  it('Escape drops only what was typed in the open cell', () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    openCell(minutes('MC2'));
    fireEvent.change(minutes('MC2'), { target: { value: '9' } });
    fireEvent.keyDown(minutes('MC2'), { key: 'Escape' });
    expect(minutes('MC2').value).toBe('5');
    expect(minutes('All-In Huddle').value).toBe('20');
    expect(barText()).toBe('1 change not saved');

    // A cell changed before it was opened goes back to that change, not to what is stored.
    openCell(minutes('All-In Huddle'));
    fireEvent.change(minutes('All-In Huddle'), { target: { value: '40' } });
    fireEvent.keyDown(minutes('All-In Huddle'), { key: 'Escape' });
    expect(minutes('All-In Huddle').value).toBe('20');
    // With no cell open it does nothing, also after a change that opened none.
    const people = rowNamed('MC2').querySelector<HTMLElement>('td.v3-bk-ppl')!;
    clipKey(people, 'x');
    fireEvent.keyDown(people, { key: 'Escape' });
    expect(barText()).toBe('2 changes not saved');
  });

  it('Escape in a text cell gives back its text, and keeps the cell typed before it', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    const box = () => within(grid()).getByRole('textbox', { name: 'Detail, MC2' });
    openCell(box());
    await waitFor(() => expect(box()).toHaveAttribute('contenteditable', 'true'));
    // Tiptap leaves its editor on the element it draws.
    act(() => void (box() as unknown as { editor: { commands: { insertContent: (text: string) => void } } }).editor.commands.insertContent('Dropped'));
    expect(barText()).toBe('2 changes not saved');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box()).not.toHaveTextContent('Dropped');
    expect(barText()).toBe('1 change not saved');
  });

  it('Restore leaves the open cell first, so Escape there does not take it back', () => {
    const w = world();
    show(w);
    deleteRow('Just A Minute');
    openCell(minutes('MC2'));
    fireEvent.click(within(rowNamed('Just A Minute')).getByRole('button', { name: 'Restore' }));
    fireEvent.keyDown(minutes('MC2'), { key: 'Escape' });
    expect(rowNamed('Just A Minute')).not.toHaveClass('v3-dm-deleted');
  });

  it('Escape in a title gives back the title', () => {
    const w = world();
    show(w);
    const box = titleBox('MC2');
    openCell(box);
    fireEvent.change(box, { target: { value: 'Other' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('MC2');
    expect(barText()).toBe('');
  });

  it('Ctrl+Z and Ctrl+Shift+Z step through the draft and store nothing', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    typeMinutes('MC2', '9');
    await act(async () => void keys('z'));
    expect(minutes('MC2').value).toBe('5');
    expect(minutes('All-In Huddle').value).toBe('20');
    await act(async () => void keys('z', { shiftKey: true }));
    expect(minutes('MC2').value).toBe('9');
    expect(w.requests()).toBe(0);
  });

  it('with no draft, Undo of a saved step becomes a draft change', async () => {
    const w = world();
    w.send.mockImplementationOnce(changed(2, DURATION_FIELD_KEY, '15', '20'));
    show(w);
    typeMinutes('All-In Huddle', '20');
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toBeEnabled();
    await act(async () => void fireEvent.click(undo));
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
    expect(minutes('All-In Huddle').value).toBe('15');
    expect(w.requests()).toBe(1);
  });

  it('Undo in the Table of a delete stored in Cards brings it back as a draft row', async () => {
    const w = world();
    render(<Screen world={w} />);
    rowMenu('MC2', 'Delete');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Delete activity' })));
    expect(w.requests()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(names()).not.toContain('MC2');
    // The delete's own toast offers Undo too: this is the bar's.
    const tools = screen.getByRole('group', { name: 'Table tools' });
    await act(async () => void fireEvent.click(within(tools).getByRole('button', { name: 'Undo' })));
    await waitFor(() => expect(names()).toContain('MC2'));
    expect(rowNamed('MC2')).toHaveClass('v3-dm-new');
    expect(w.requests()).toBe(1);
  });
});

describe('a value that cannot be stored', () => {
  it('Save goes to a bad duration, says why and sends nothing', async () => {
    const w = world();
    show(w);
    openCell(minutes('All-In Huddle'));
    fireEvent.change(minutes('All-In Huddle'), { target: { value: 'soon' } });
    // Focus leaving for the bar closes the cell, and what was typed stays.
    await leaveForSave();
    expect(minutes('All-In Huddle')).toHaveAttribute('readonly');
    expect(minutes('All-In Huddle').value).toBe('soon');
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent(DURATION_HINT);
    expect(cellOf(minutes('All-In Huddle'))).toHaveAttribute('data-editing');
    expect(w.requests()).toBe(0);
  });

  it('Save goes to the first empty title, says why and sends nothing', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    const box = titleBox('MC2');
    openCell(box);
    fireEvent.change(box, { target: { value: '' } });
    await leaveForSave();
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent(TITLE_REQUIRED);
    expect(box.closest('th')).toHaveAttribute('data-editing');
    expect(w.requests()).toBe(0);
  });
});

describe('Save, pressed again', () => {
  it('goes to the upper bad cell, and to it again at the next press', async () => {
    const w = world();
    show(w);
    for (const name of ['MC2', 'All-In Huddle']) {
      openCell(minutes(name));
      fireEvent.change(minutes(name), { target: { value: 'soon' } });
      await leaveForSave();
    }
    await save();
    await screen.findByRole('alert');
    expect(cellOf(minutes('All-In Huddle'))).toHaveAttribute('data-editing');
    await leaveForSave();
    expect(cellOf(minutes('All-In Huddle'))).not.toHaveAttribute('data-editing');
    await save();
    await waitFor(() => expect(cellOf(minutes('All-In Huddle'))).toHaveAttribute('data-editing'));
    expect(w.requests()).toBe(0);
  });
});

describe('after a Save', () => {
  it('a second new row is its own row, not the one just saved', async () => {
    const w = world();
    show(w);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    const box = rowEls().at(-1)!.querySelector('textarea')!;
    openCell(box);
    fireEvent.change(box, { target: { value: 'Second' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(names().slice(-2)).toEqual(['New activity', 'Second']);
  });

  it('the selected new row stays selected under its real id', async () => {
    const w = world();
    show(w);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    act(() => cellOf(rowEls().at(-1)!.querySelector('textarea')!).focus());
    await act(async () => void keys('s'));
    await waitFor(() => expect(rowEls().at(-1)!.querySelector('[data-selected]')).not.toBeNull());
  });

  it('"Saved" does not come back once something new was changed and dropped', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    typeMinutes('MC2', '9');
    fireEvent.click(barButton('Cancel'));
    expect(barText()).toBe('');
  });

  it('a saved step can be undone again after its draft was stepped back or cancelled', async () => {
    const w = world();
    w.send.mockImplementationOnce(changed(2, DURATION_FIELD_KEY, '15', '20'));
    show(w);
    typeMinutes('All-In Huddle', '20');
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    const undo = () => within(screen.getByRole('group', { name: 'Table tools' })).getByRole('button', { name: 'Undo' });
    const pull = async () => {
      await act(async () => void fireEvent.click(undo()));
      await waitFor(() => expect(minutes('All-In Huddle').value).toBe('15'));
    };
    await pull();
    await act(async () => void fireEvent.click(undo()));
    expect(minutes('All-In Huddle').value).toBe('20');
    await pull();
    fireEvent.click(barButton('Cancel'));
    expect(minutes('All-In Huddle').value).toBe('20');
    await pull();
    expect(w.requests()).toBe(1);
  });

  it('after a part failure Undo does not reach past the draft to a saved step', async () => {
    const w = world();
    w.send.mockImplementationOnce(changed(2, DURATION_FIELD_KEY, '15', '20')).mockImplementationOnce(partly(DURATION_FIELD_KEY));
    show(w);
    typeMinutes('All-In Huddle', '20');
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    typeMinutes('MC2', '9');
    typeTitle('MC1', 'Welcome');
    await save();
    expect(barText()).toBe('1 not saved · 1 saved');
    expect(within(screen.getByRole('group', { name: 'Table tools' })).getByRole('button', { name: 'Undo' })).toBeDisabled();
    await act(async () => void keys('z'));
    expect(minutes('All-In Huddle').value).toBe('20');
    expect(minutes('MC2').value).toBe('9');
  });

  it('Undo of a saved new row takes it out in the draft, and sends nothing', async () => {
    const w = world();
    w.send.mockImplementationOnce(async (input) => ({
      ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>),
      changes: [{ kind: 'made', itemId: 500 }],
    }));
    show(w);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await save();
    await waitFor(() => expect(barText()).toBe('Saved'));
    await act(async () => void keys('z'));
    await waitFor(() => expect(rowEls().at(-1)!).toHaveClass('v3-dm-deleted'));
    expect(w.requests()).toBe(1);
  });

  it('Undo of a move saved in Cards moves it back in the draft, and sends nothing', async () => {
    const w = world();
    render(<Screen world={w} />);
    rowMenu('MC2', 'Move up');
    await act(async () => void fireEvent.click(within(workspaceBar()).getByRole('button', { name: 'Save' })));
    expect(w.requests()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await act(async () => void fireEvent.click(within(screen.getByRole('group', { name: 'Table tools' })).getByRole('button', { name: 'Undo' })));
    await waitFor(() => expect(rowNamed('MC2')).toHaveClass('v3-dm-moved'));
    expect(w.requests()).toBe(1);
  });
});

describe('Delete in the Table', () => {
  const struck = () => rowNamed('Just A Minute').classList.contains('v3-dm-deleted');

  it.each([
    ['the pointer menu', () => deleteRow('Just A Minute')],
    [
      'the keys',
      () => {
        act(() => titleCell('Just A Minute').focus());
        fireEvent.keyDown(titleCell('Just A Minute'), { key: 'F10', shiftKey: true });
        fireEvent.click(screen.getByRole('button', { name: 'Delete row' }));
        answerDelete();
      },
    ],
    [
      'a touch screen',
      () => {
        mockMedia({ touch: true });
        deleteRow('Just A Minute');
      },
    ],
  ])('from %s asks first, then strikes the row through', (_name, remove) => {
    const w = world();
    show(w);
    remove();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(struck()).toBe(true);
    expect(barText()).toBe('1 change not saved');
    expect(w.requests()).toBe(0);
  });

  it('is taken back by Restore, by Undo and by Cancel', async () => {
    const w = world();
    show(w);
    deleteRow('Just A Minute');
    fireEvent.click(within(rowNamed('Just A Minute')).getByRole('button', { name: 'Restore' }));
    expect(struck()).toBe(false);

    deleteRow('Just A Minute');
    await act(async () => void keys('z'));
    expect(struck()).toBe(false);

    deleteRow('Just A Minute');
    fireEvent.click(barButton('Cancel'));
    expect(struck()).toBe(false);
    expect(barText()).toBe('');
    expect(w.requests()).toBe(0);
  });

  it('asks before anything changes, and its menu row has no dots', () => {
    const w = world();
    show(w);
    menu('Just A Minute', 'Delete row');
    expect(screen.getByRole('dialog', { name: 'Delete this row?' })).toBeInTheDocument();
    expect(struck()).toBe(false);
    answerDelete();
    expect(struck()).toBe(true);
    expect(w.requests()).toBe(0);
  });
});

describe('deleted rows are passed over', () => {
  it('Move up and Move down go to the next row that stays', () => {
    const w = world();
    show(w);
    const before = names();
    const at = before.indexOf('MC2');
    deleteRow(before[at - 1]);
    menu('MC2', 'Move up');
    // Over the struck row and the one that stays above it.
    expect(names().indexOf('MC2')).toBe(at - 2);
    expect(titleCell('MC2')).toHaveTextContent('Moved up 2');
    menu('MC2', 'Move down');
    expect(names().indexOf('MC2')).toBe(at - 1);
  });

  it('the phone cell bar steps over one', () => {
    mockMedia({ touch: true });
    const w = world();
    show(w);
    deleteRow('All-In Huddle');
    openCell(minutes('Runsheet Huddle'));
    fireEvent.click(screen.getByRole('button', { name: 'Same column, next activity' }));
    expect(cellOf(minutes('All Teams Prep, Doors Open'))).toHaveAttribute('data-editing');
  });
});

describe('offline, where the device does not hold the draft', () => {
  const asksBeforeClosing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  async function offlineTable(factory: IDBFactory) {
    const w = world({ identity: true, device: await openDraftDevice(factory) });
    const view = render(<Screen world={w} offline />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    return { w, online: () => view.rerender(<Screen world={w} />) };
  }

  it('asks to keep the page open, asks before it closes, and saves once back online', async () => {
    const { w, online } = await offlineTable(createFakeIndexedDb({ refuse: true }));
    typeMinutes('All-In Huddle', '20');
    await tick();
    expect(barText()).toBe('1 change · offline, keep this page open');
    expect(barButton('Save')).toBeDisabled();
    expect(asksBeforeClosing()).toBe(true);
    expect(w.requests()).toBe(0);

    online();
    await save();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(sent(w).fields).toEqual([expect.objectContaining({ field: DURATION_FIELD_KEY, value: '20' })]);
  });

  it('says kept only once a write has worked, and no longer after one that did not', async () => {
    const factory = createFakeIndexedDb();
    await offlineTable(factory);
    typeMinutes('All-In Huddle', '20');
    // Before the device has answered the first change.
    expect(barText()).toBe('1 change · offline, keep this page open');
    await waitFor(() => expect(barText()).toBe('1 change · offline, kept on this device'));

    factory.failWrites = true;
    typeMinutes('MC2', '7');
    await waitFor(() => expect(barText()).toBe('2 changes · offline, keep this page open'));
    factory.failWrites = false;
    typeMinutes('MC1', '19');
    await waitFor(() => expect(barText()).toBe('3 changes · offline, kept on this device'));
  });
});

describe('a draft kept from an earlier visit', () => {
  async function leftBehind() {
    const device = await openDraftDevice(createFakeIndexedDb());
    const w = world({ identity: true, device });
    const first = render(<Screen world={w} />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    typeMinutes('All-In Huddle', '20');
    await tick();
    first.unmount();
    // The next visit starts in Cards: the address kept the Table's view.
    window.history.replaceState(null, '', '/');
    render(<Screen world={w} />);
    return { w, dialog: await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' }) };
  }

  it('is about the runsheet, and Continue opens the Table with its marks', async () => {
    const { w, dialog } = await leftBehind();
    expect(dialog).toHaveTextContent('1 change to this runsheet');
    expect(screen.queryByRole('table', { name: 'Table grid', hidden: true })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
    // The draft's own change of view is not a way out: nothing is asked.
    expect(screen.queryByRole('dialog', { name: 'Save 1 change?' })).toBeNull();
    expect(cellOf(minutes('All-In Huddle'))).toHaveClass('v3-dm-changed');
    expect(w.requests()).toBe(0);
  });

  it('shows a duration that is not one as it was typed, when the draft is continued', async () => {
    const device = await openDraftDevice(createFakeIndexedDb());
    const w = world({ identity: true, device });
    const first = render(<Screen world={w} />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    typeMinutes('MC2', '1:2x');
    await tick();
    first.unmount();
    window.history.replaceState(null, '', '/');
    render(<Screen world={w} />);
    const dialog = await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
    expect(minutes('MC2').value).toBe('1:2x');
  });

  it('takes no typing in the Table until it is answered', async () => {
    await leftBehind();
    fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
    openCell(minutes('MC2'));
    expect(minutes('MC2')).toHaveAttribute('readonly');
    expect(barText()).toBe('');
  });
});

describe('Cancel, Saving and what did not save', () => {
  it('Cancel drops the draft, and Undo brings all of it back', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    deleteRow('Just A Minute');
    fireEvent.click(barButton('Cancel'));
    expect(barText()).toBe('');
    expect(minutes('All-In Huddle').value).toBe('15');
    expect(rowNamed('Just A Minute')).not.toHaveClass('v3-dm-deleted');
    const toast = screen.getByText('2 changes discarded').closest<HTMLElement>('.v3-toast')!;
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(barText()).toBe('2 changes not saved');
    expect(minutes('All-In Huddle').value).toBe('20');
    expect(w.requests()).toBe(0);
  });

  const undoDiscarded = () => fireEvent.click(within(screen.getByText('1 change discarded').closest<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
  const tableGone = () => expect(screen.queryByRole('table', { name: 'Table grid' })).toBeNull();
  /** The Table again, with the change and its Save. */
  const backWithItsBar = async (w: World) => {
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
    expect(minutes('All-In Huddle').value).toBe('20');
    expect(barButton('Save')).toBeEnabled();
    expect(w.requests()).toBe(0);
  };

  it('Undo of a Cancel, pressed in Cards, opens the Table with the change and its bar', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    fireEvent.click(barButton('Cancel'));
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    tableGone();
    undoDiscarded();
    await backWithItsBar(w);
  });

  it('Undo of a Discard on the way to Cards goes back to the Table with the change', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    const question = screen.getByRole('dialog', { name: 'Save 1 change?' });
    await act(async () => void fireEvent.click(within(question).getByRole('button', { name: 'Discard' })));
    await waitFor(tableGone);
    undoDiscarded();
    await backWithItsBar(w);
  });

  it('Undo of a Discard on the way into compare closes compare and shows the Table again', async () => {
    window.history.replaceState(null, '', '/');
    const w = world();
    // The made-up plan that has other services on its day.
    Object.assign(w.plan, sourcePlan(true));
    function WithCompare() {
      const compare = useCompareSet({ plan: w.plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
      return <Screen world={w} compare={compare} />;
    }
    render(<WithCompare />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    typeMinutes('All-In Huddle', '20');
    await dayBar();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Compare' }));
    const question = screen.getByRole('dialog', { name: 'Save 1 change?' });
    await act(async () => void fireEvent.click(within(question).getByRole('button', { name: 'Discard' })));
    // The way in was the menu: with the changes gone its sheet opens.
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Compare with' })).getByRole('checkbox', { name: /^11AM/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Compare with' })).getByRole('button', { name: 'Compare' }));
    await waitFor(tableGone);
    undoDiscarded();
    await backWithItsBar(w);
    window.history.replaceState(null, '', '/');
  });

  it('Undo of a Cancel, pressed in compare, goes back to the Table without a question (issue 559)', async () => {
    const w = world();
    Object.assign(w.plan, sourcePlan(true));
    function WithCompare() {
      const compare = useCompareSet({ plan: w.plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
      return <Screen world={w} compare={compare} />;
    }
    render(<WithCompare />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    typeMinutes('All-In Huddle', '20');
    await dayBar();
    await act(async () => void fireEvent.click(barButton('Cancel')));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Compare' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Compare with' })).getByRole('checkbox', { name: /^11AM/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Compare with' })).getByRole('button', { name: 'Compare' }));
    await waitFor(tableGone);
    await tick();
    undoDiscarded();
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Save 1 change?' })).toBeNull();
    await backWithItsBar(w);
    window.history.replaceState(null, '', '/');
  });

  it('while a Save is on its way nothing can be typed', async () => {
    const w = world();
    w.send.mockImplementation(() => new Promise<SaveDraftResult>(() => undefined));
    show(w);
    typeMinutes('All-In Huddle', '20');
    openCell(minutes('MC2'));
    await act(async () => void keys('s'));
    expect(barText()).toBe('Saving 1 change');
    expect(minutes('MC2')).toHaveAttribute('readonly');
    openCell(minutes('MC2'));
    expect(minutes('MC2')).toHaveAttribute('readonly');
    fireEvent.keyDown(cellOf(minutes('MC2')), { key: 'Delete' });
    expect(barButton('Cancel')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeDisabled();
    fireEvent.contextMenu(titleCell('MC2'));
    expect(screen.queryByRole('button', { name: 'Insert below' })).toBeNull();
    expect(barText()).toBe('Saving 1 change');
  });

  it('after a part failure what was stored loses its mark and the rest says Not saved', async () => {
    const w = world();
    w.send.mockImplementationOnce(partly(DURATION_FIELD_KEY));
    show(w);
    typeMinutes('All-In Huddle', '20');
    typeTitle('MC2', 'MC2 and offering');
    await save();
    expect(barText()).toBe('1 not saved · 1 saved');
    expect(chip()).toBe('1 not saved');
    expect(cellOf(minutes('All-In Huddle'))).toHaveClass('v3-dm-bad');
    expect(cellOf(minutes('All-In Huddle'))).toHaveTextContent('Not saved');
    expect(titleCell('MC2 and offering')).not.toHaveClass('v3-dm-changed');
    expect(barButton('Try again')).toBeEnabled();
  });

  it('a conflict reads 1 to review, and Review picks nothing by itself', async () => {
    const w = world();
    w.send.mockImplementationOnce(async () => ({
      status: 'review',
      items: [],
      conflicts: [
        {
          target: { kind: 'field', itemId: ACT.mc2, field: DURATION_FIELD_KEY },
          itemId: ACT.mc2,
          kind: 'value',
          field: DURATION_FIELD_KEY,
          yours: '4',
          theirs: '6',
          by: { personId: 2, displayName: 'Paolo Reyes', changedAt: new Date().toISOString() },
        },
      ],
      newIds: {},
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    }));
    show(w);
    typeMinutes('MC2', '4');
    await save();
    const review = screen.getByRole('dialog', { name: '1 change to review' });
    expect(within(review).queryByRole('radio', { checked: true })).toBeNull();
    expect(within(review).getByRole('button', { name: 'Save 1 change' })).toBeDisabled();
    fireEvent.click(within(review).getByRole('button', { name: 'Back' }));
    expect(chip()).toBe('1 to review');
    expect(barText()).toBe('1 to review · 1 change not saved');
    expect(cellOf(minutes('MC2'))).toHaveClass('v3-dm-review');
    expect(cellOf(minutes('MC2'))).toHaveTextContent('Paolo saved 6 min');
    expect(barButton('Review')).toBeEnabled();
    // What the person picked is still picked after Back.
    fireEvent.click(barButton('Review'));
    const again = screen.getByRole('dialog', { name: '1 change to review' });
    fireEvent.click(within(again).getAllByRole('radio')[1]);
    fireEvent.click(within(again).getByRole('button', { name: 'Back' }));
    fireEvent.click(barButton('Review'));
    const third = screen.getByRole('dialog', { name: '1 change to review' });
    expect(within(third).getAllByRole('radio')[1]).toBeChecked();
    expect(within(third).getByRole('button', { name: 'Save 1 change' })).toBeEnabled();
  });

  it('offline the draft goes on and Save is off', async () => {
    const w = world({ identity: true, device: await openDraftDevice(createFakeIndexedDb()) });
    render(<Screen world={w} offline />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    typeMinutes('All-In Huddle', '20');
    await waitFor(() => expect(barText()).toBe('1 change · offline, kept on this device'));
    expect(barButton('Save')).toBeDisabled();
    keys('s');
    expect(w.requests()).toBe(0);
  });
});

describe('beside the draft', () => {
  it('Key roles says it is not part of Save only while a draft is open', () => {
    const w = world();
    show(w);
    fireEvent.click(screen.getByRole('button', { name: /^Key roles/ }));
    expect(screen.queryByText('Key roles are stored when picked.')).toBeNull();
    typeMinutes('All-In Huddle', '20');
    expect(screen.getByText('Key roles are stored when picked.')).toBeInTheDocument();
    expect(barText()).toBe('1 change not saved');
  });

  it('the time row of a running service follows the draft, past a deleted row', () => {
    const w = world();
    // 9:16 AM: MC1 (9:15 to 9:18) is on.
    const live = { schedule: MANILA, clock: { dateKey: MANILA.dateKey!, minutes: 9 * 60 + 16 }, phase: 'running' as const, readFirst: false, editing: true, setEditing: () => undefined };
    show(w, { live });
    const under = () => document.querySelector('.v3-bk-now')!.nextElementSibling!.querySelector('textarea')!.value;
    expect(under()).toBe('MC1');
    // Everything after it starts 15 minutes sooner, so Slow Songs is on now. The struck row is still a row.
    deleteRow('All-In Huddle');
    expect(under()).toBe('Slow Songs');
  });

  it('the platform roles are read from the rows as the draft has them', () => {
    window.localStorage.removeItem('runsheet.rosterStrip.v1');
    const w = world();
    show(w);
    fireEvent.click(screen.getByRole('button', { name: /^Key roles/ }));
    const roles = () => screen.getByRole('list', { name: 'Platform roles, from their rows' });
    expect(within(roles()).getByRole('button', { name: 'MC 1: Liza Ramos. Show in the table' })).toBeInTheDocument();
    clipKey(rowNamed('MC1').querySelector<HTMLElement>('td.v3-bk-ppl')!, 'x');
    deleteRow('MC2');
    expect(within(roles()).getByRole('button', { name: 'MC 1: nobody. Show in the table' })).toBeInTheDocument();
    expect(within(roles()).queryByRole('button', { name: /^MC 2:/ })).toBeNull();
    window.localStorage.removeItem('runsheet.rosterStrip.v1');
  });

  it('a section heading keeps its value and place through move, delete, Restore and Save', async () => {
    const w = world();
    const at = w.plan.activities.findIndex((row) => row.id === ACT.slowSongs);
    const heading = w.plan.activities[at];
    w.plan.activities[at] = { ...heading, section: { kind: 'none' }, durationMinutes: 0, fields: { ...heading.fields, [SECTION_FIELD_KEY]: 'none', [TITLE_FIELD_KEY]: heading.title } };
    show(w);
    menu('Slow Songs', 'Move up');
    const moved = names().indexOf('Slow Songs');
    deleteRow('Slow Songs', 'Delete section');
    fireEvent.click(within(rowNamed('Slow Songs')).getByRole('button', { name: 'Restore' }));
    expect(names().indexOf('Slow Songs')).toBe(moved);
    await save();
    expect(sent(w).moves).toHaveLength(1);
    expect([...sent(w).fields, ...sent(w).deletes, ...sent(w).groups]).toEqual([]);
  });
});

describe('rows taken out and moved by a Save from the Table', () => {
  type Stored = Extract<SaveDraftResult, { items: unknown }>;
  /** Stored, with the removed rows listed as the server lists them. */
  const removing =
    (w: World) =>
    async (input: SaveDraftInput): Promise<SaveDraftResult> => ({
      ...(stored(input) as Stored),
      changes: input.deletes.map(({ itemId }) => {
        const position = input.baseOrder.indexOf(itemId);
        const row = w.plan.activities.find((one) => one.id === itemId)!;
        const restore = { title: row.title, durationMinutes: row.durationMinutes, songItemId: row.unpickedMusic ? 0 : row.songItemId, attributeValues: {}, afterItemId: position > 0 ? input.baseOrder[position - 1]! : null, position };
        return { kind: 'deleted' as const, itemId, title: row.titleText, restore };
      }),
    });
  const tableUndo = () => within(screen.getByRole('group', { name: 'Table tools' })).getByRole('button', { name: 'Undo' });
  const cardsUndo = () => within(screen.getByRole('group', { name: 'Undo and redo' })).getByRole('button', { name: 'Undo' });
  const press = async (button: HTMLElement) => {
    await act(async () => void fireEvent.click(button));
    await tick();
  };
  const toCards = () => fireEvent.click(screen.getByRole('button', { name: 'Cards' }));

  it('a saved removal comes back in the draft with all its values, and nothing is sent', async () => {
    const w = world();
    w.send.mockImplementationOnce(removing(w));
    show(w);
    const before = names();
    deleteRow('MC2');
    await save();
    await waitFor(() => expect(names()).not.toContain('MC2'));
    await press(tableUndo());
    await waitFor(() => expect(names()).toEqual(before));
    expect(rowNamed('MC2')).toHaveClass('v3-dm-new');
    expect(w.requests()).toBe(1);
    await save();
    const [row] = sent(w).newRows;
    expect(row).toMatchObject({ afterItemId: ACT.slowSongs, durationMinutes: 5 });
    expect(row!.title).toContain('MC2');
    expect(row!.attributeValues).toMatchObject({
      MAININSTRUMENT: 'Keys pad continues',
      'LED WALL': 'Giving slide, then Next Steps slide',
      OVERLAYBROADCAST: 'Giving QR lower third',
      LIGHTING: 'House to 50%',
      AUDIO: 'Handheld 2, pad under',
    });
    expect(Object.values(row!.attributeValues!).join()).toContain('Grow Class starts 10 January');
  });

  it.each(['the server', 'the row deleted here alone'])("a saved removal that comes back keeps its link to the day's other services, named by %s", async (by) => {
    const w = world();
    const answer = removing(w);
    if (by !== 'the server') w.plan.activities.find((row) => row.id === ACT.mc2)!.siblingKey = 'sib-mc2';
    w.send.mockImplementationOnce(async (input) => {
      const result = (await answer(input)) as Stored;
      // The server names the link in what it deleted, but not when a second send finds the delete stored (issue 559).
      return { ...result, changes: result.changes.map((change) => (change.kind === 'deleted' && by === 'the server' ? { ...change, restore: { ...change.restore, attributeValues: { SIBLINGKEY: 'sib-mc2' } } } : change)) };
    });
    show(w);
    deleteRow('MC2');
    await save();
    await waitFor(() => expect(names()).not.toContain('MC2'));
    await press(tableUndo());
    await waitFor(() => expect(names()).toContain('MC2'));
    expect(barText()).toBe('1 change not saved');
    // Also after the draft was stepped back and forward again.
    await press(tableUndo());
    await waitFor(() => expect(names()).not.toContain('MC2'));
    await press(within(screen.getByRole('group', { name: 'Table tools' })).getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(names()).toContain('MC2'));
    await save();
    expect(sent(w).newRows[0]!.attributeValues).toMatchObject({ SIBLINGKEY: 'sib-mc2', AUDIO: 'Handheld 2, pad under' });
  });

  it('Undo in Cards of a removal saved in the Table sends the link the answer left out (issue 559)', async () => {
    const w = world();
    w.plan.activities.find((row) => row.id === ACT.mc2)!.siblingKey = 'sib-mc2';
    w.send.mockImplementationOnce(removing(w));
    show(w);
    deleteRow('MC2');
    await save();
    await waitFor(() => expect(names()).not.toContain('MC2'));
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    await press(cardsUndo());
    await waitFor(() => expect(w.actions.restoreActivity).toHaveBeenCalled());
    expect(JSON.stringify(jest.mocked(w.actions.restoreActivity).mock.calls[0])).toContain('"SIBLINGKEY":"sib-mc2"');
  });

  it('a music activity with no song picked keeps its mark when a saved removal is brought back (issue 499)', async () => {
    const w = world();
    w.plan.activities.find((row) => row.id === ACT.mc2)!.unpickedMusic = true;
    w.send.mockImplementationOnce(removing(w));
    show(w);
    deleteRow('MC2');
    await save();
    await waitFor(() => expect(names()).not.toContain('MC2'));
    await press(tableUndo());
    await waitFor(() => expect(names()).toContain('MC2'));
    await save();
    expect(sent(w).newRows[0]!.songItemId).toBe(0);
  });

  it('a duplicate of a music activity with no song picked is music too, and one of another is not (issue 499)', async () => {
    const w = world();
    w.plan.activities.find((row) => row.id === ACT.mc2)!.unpickedMusic = true;
    render(<Screen world={w} />);
    rowMenu('MC2', 'Duplicate');
    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-ws-editor, .v3-ed') ?? document.body).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(1));
    expect(sent(w).newRows[0]!.songItemId).toBe(0);
    rowMenu('MC1', 'Duplicate');
    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-ws-editor, .v3-ed') ?? document.body).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(2));
    expect(sent(w).newRows[0]!.songItemId).toBeNull();
  });

  /** The workspace's Save and its Apply list, as the route wires them. */
  const withApply = (w: World) => {
    const apply = createApplyController({ channelId: w.plan.channelId, client: { list: async () => ({ success: true, targets: [] }) } as unknown as ApplyClient });
    apply.setSource(w.plan);
    w.host.send = apply.wrapDraft(w.send);
    w.host.broughtBack = apply.broughtBack;
    return { apply, deletes: () => apply.getSnapshot().rows.filter((row) => row.kind === 'delete') };
  };
  /** The made rows are listed as made, as the server lists them. */
  const adding = async (input: SaveDraftInput): Promise<SaveDraftResult> => {
    const all = stored(input) as Stored;
    return { ...all, changes: input.newRows.map((row) => ({ kind: 'made' as const, itemId: all.newIds[row.clientId]! })) };
  };

  it('a removal saved and then brought back in the Table leaves the Apply list', async () => {
    const w = world();
    w.send.mockImplementationOnce(removing(w)).mockImplementationOnce(adding);
    const { deletes } = withApply(w);
    show(w);
    deleteRow('MC2');
    await save();
    await waitFor(() => expect(deletes()).toHaveLength(1));
    await press(tableUndo());
    await waitFor(() => expect(names()).toContain('MC2'));
    // Not stored yet: the other services can still be offered the removal.
    expect(deletes()).toHaveLength(1);
    await save();
    await waitFor(() => expect(deletes()).toHaveLength(0));
  });

  it('a removal stored in Cards and brought back in the Table leaves the Apply list', async () => {
    const w = world();
    w.send.mockImplementationOnce(adding);
    const { apply, deletes } = withApply(w);
    render(<Screen world={w} actions={apply.wrapActions(w.actions)} />);
    rowMenu('MC2', 'Delete');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Delete activity' })));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await press(tableUndo());
    await waitFor(() => expect(names()).toContain('MC2'));
    await save();
    await waitFor(() => expect(deletes()).toHaveLength(0));
  });

  it('Undo in Cards of a removal saved from the Table makes the activity once', async () => {
    const w = world();
    w.send.mockImplementationOnce(removing(w));
    show(w);
    deleteRow('MC2');
    await save();
    toCards();
    const undo = cardsUndo();
    await act(async () => {
      fireEvent.click(undo);
      fireEvent.click(undo);
    });
    await waitFor(() => expect(titles()).toContain('MC2'));
    await tick();
    expect(w.actions.restoreActivity).toHaveBeenCalledTimes(1);
    expect(titles().filter((title) => title === 'MC2')).toHaveLength(1);
    expect(cardsUndo()).toBeDisabled();
  });

  it('a saved move goes back in the draft, and nothing is sent', async () => {
    const w = world();
    show(w);
    const before = names();
    menu('MC2', 'Move up');
    await save();
    expect(sent(w).moves).toHaveLength(1);
    const moved = names();
    expect(moved).not.toEqual(before);
    await press(tableUndo());
    await waitFor(() => expect(names()).toEqual(before));
    expect(barText()).toBe('1 change not saved');
    expect(w.requests()).toBe(1);
  });

  it('several moves in one Save go back to the exact old order', async () => {
    const w = world();
    // The made-up actions keep their own order, which a Save does not reach: they answer for any move.
    jest.mocked(w.actions.moveActivity).mockImplementation(async ({ itemId }) => ({ status: 'saved', itemId, history: { recorded: false, reason: 'unchanged' } }));
    render(<Screen world={w} />);
    const before = titles();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    for (const [name, way] of [['MC2', 'Move up'], ['MC2', 'Move up'], ['All-In Huddle', 'Move down'], ['All-In Huddle', 'Move down'], ['Sermon', 'Move up'], ['Sermon', 'Move up'], ['Sermon', 'Move up']]) {
      menu(name!, way!);
    }
    await save();
    expect(sent(w).moves.length).toBeGreaterThan(1);
    toCards();
    expect(titles()).not.toEqual(before);
    for (let presses = 0; presses < 10 && !cardsUndo().hasAttribute('disabled'); presses++) await press(cardsUndo());
    await waitFor(() => expect(titles()).toEqual(before));
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it('a move saved from the reordering state of Cards is in Undo once', async () => {
    const w = world();
    jest.mocked(w.actions.moveActivity).mockImplementation(async ({ itemId }) => ({ status: 'saved', itemId, history: { recorded: false, reason: 'unchanged' } }));
    render(<Screen world={w} />);
    const before = titles();
    rowMenu('MC2', 'Move up');
    await act(async () => void fireEvent.click(within(workspaceBar()).getByRole('button', { name: 'Save' })));
    await press(cardsUndo());
    await waitFor(() => expect(titles()).toEqual(before));
    expect(cardsUndo()).toBeDisabled();
  });

  it('after a part failure only what was stored is in Undo', async () => {
    const w = world();
    w.send.mockImplementationOnce(async (input) => {
      const all = (await removing(w)(input)) as Stored;
      const left = (target: Stored['items'][number]['target']) => target.kind === 'move' || (target.kind === 'delete' && target.itemId === ACT.sermon);
      return {
        ...all,
        status: 'partial',
        items: all.items.map((item) => (left(item.target) ? { ...item, state: 'not-stored' as const } : item)),
        changes: all.changes.filter((change) => change.itemId !== ACT.sermon),
      };
    });
    show(w);
    deleteRow('MC2');
    deleteRow('Sermon');
    menu('Slow Songs', 'Move up');
    await save();
    expect(sent(w).moves).toHaveLength(1);
    // What was not stored is dropped, so Cards can step back through what was.
    fireEvent.click(barButton('Cancel'));
    toCards();
    await press(cardsUndo());
    await waitFor(() => expect(titles()).toContain('MC2'));
    expect(w.actions.restoreActivity).toHaveBeenCalledTimes(1);
    expect(w.actions.moveActivity).not.toHaveBeenCalled();
    expect(cardsUndo()).toBeDisabled();
  });
});

describe('what the Table did by saving at once', () => {
  it('a press on a People cell with nobody to edit leaves the open cell open', () => {
    const w = world();
    const at = w.plan.activities.findIndex((row) => row.id === ACT.mc2);
    w.plan.activities[at] = { ...w.plan.activities[at], people: [] };
    show(w);
    openCell(minutes('All-In Huddle'));
    fireEvent.click(rowNamed('MC2').querySelector<HTMLElement>('td.v3-bk-ppl')!);
    expect(cellOf(minutes('All-In Huddle'))).toHaveAttribute('data-editing');
  });

  it('now waits for Save: typing shows the bar and sends nothing', async () => {
    const w = world();
    show(w);
    typeMinutes('All-In Huddle', '20');
    expect(barText()).toBe('1 change not saved');
    expect(screen.getByText('Same plan as Cards. Nothing is stored until you save.')).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(w.requests()).toBe(0);
    await save();
    const huddle = w.plan.activities.find((row) => row.titleText === 'All-In Huddle')!;
    expect(sent(w).fields).toEqual([expect.objectContaining({ itemId: huddle.id, value: '20' })]);
    expect(w.fieldSave).not.toHaveBeenCalled();
  });
});
