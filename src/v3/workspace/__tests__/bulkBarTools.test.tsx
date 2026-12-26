/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import fs from 'fs';
import path from 'path';
import { useMemo } from 'react';
import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { Harness, MANILA, DURING, barText, clearMedia, draftSend, mockMedia, ok, pressSave, sentCells } from '@/v3/bulk/__fixtures__/harness';
import { stored } from '../__fixtures__/cardsDraft';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace } from '../ServiceWorkspace';

/*
 * Issue 351, the workspace bar's tools and the table's undo and redo (HANDOFF 4: B1 to B5).
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const box = (name: string) => within(grid()).getByRole('textbox', { name });
const minutes = (title: string) => box('Duration, ' + title);
const detail = (title: string) => box('Detail, ' + title);
const title = (row: number) => box('Activity title, row ' + row);
const cellOf = (el: HTMLElement) => el.closest('td, th') as HTMLElement;
const bar = () => document.querySelector('.v3-wsbar') as HTMLElement;
const formatBar = () => screen.queryByRole('toolbar', { name: 'Formatting' });
const undoButton = () => within(bar()).getByRole('button', { name: 'Undo' });
const redoButton = () => within(bar()).getByRole('button', { name: 'Redo' });
const bodyRows = () => within(grid()).getAllByRole('row').slice(1).filter((tr) => !tr.classList.contains('v3-bk-now'));
const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));
/** A cell reports its tidied content as it opens; typing waits for that, as a person's does. */
const opened = async (name: string) => {
  const editor = await editorOf(name);
  await act(() => new Promise((r) => setTimeout(r, 120)));
  return editor;
};
const open = (el: HTMLElement) => {
  act(() => cellOf(el).focus());
  fireEvent.keyDown(cellOf(el), { key: 'F2' });
};
const editorOf = async (name: string) => {
  await waitFor(() => expect(box(name)).toHaveAttribute('contenteditable', 'true'));
  return (box(name) as unknown as { editor: Editor }).editor;
};
/** A shortcut pressed with focus in the cell that has it. */
const shortcut = (init: KeyboardEventInit) => fireEvent.keyDown(document.activeElement ?? document.body, init);

// jsdom has no layout: ProseMirror asks a Range where the caret is when it scrolls to it.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});
beforeEach(() => {
  // Bulk edit writes ?view=bulk into the address (useViewParam, #336); start every test at the plain address.
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
  cleanup();
  await settle();
});

describe('B1 no standing tool strip; Undo and Redo sit in the workspace bar', () => {
  it('has Undo and Redo beside the Timeline / Bulk edit switch, both off with nothing to undo, and no format strip or note', () => {
    render(<Harness />);
    expect(bar()).not.toBeNull();
    expect(within(bar()).getByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(undoButton()).toBeDisabled();
    expect(redoButton()).toBeDisabled();
    expect(formatBar()).toBeNull();
    expect(screen.queryByText('Select a cell to format its text')).toBeNull();
    // One pair, in one place.
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Redo' })).toHaveLength(1);
    expect(document.querySelector('.tc-bar')).toBeNull();
  });

  it('has only Undo and Redo in the Timeline', () => {
    render(<Harness initial={{ layout: 'timeline' }} />);
    expect(within(bar()).getByRole('group', { name: 'Undo and redo' })).toContainElement(undoButton());
    expect(formatBar()).toBeNull();
  });

  it('opening and closing a cell leaves the rest of the bar where it is', async () => {
    render(<Harness />);
    const before = within(bar()).getByRole('group', { name: 'View' });
    open(detail('MC1'));
    await editorOf('Detail, MC1');
    expect(within(bar()).getByRole('group', { name: 'View' })).toBe(before);
    expect(undoButton()).toBeInTheDocument();
  });
});

describe('B2 format tools show in the bar only while a text cell is open', () => {
  it('shows them for a text cell and takes them away when it closes', async () => {
    render(<Harness />);
    expect(formatBar()).toBeNull();
    expect(bar()).not.toHaveAttribute('data-formatting');
    open(detail('MC2'));
    await editorOf('Detail, MC2');
    await waitFor(() => expect(formatBar()).toBeInTheDocument());
    expect(formatBar()!.closest('.v3-wsbar')).toBe(bar());
    expect(bar()).toHaveAttribute('data-formatting');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(formatBar()).toBeNull());
    expect(bar()).not.toHaveAttribute('data-formatting');
  });

  it('shows none for a title, a duration or a view-only table', async () => {
    const { unmount } = render(<Harness />);
    open(title(1));
    expect(formatBar()).toBeNull();
    open(minutes('MC1'));
    expect(formatBar()).toBeNull();
    unmount();
    render(<Harness plan={fixturePlan({ canEdit: false })} initial={{ layout: 'bulk' }} />);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(formatBar()).toBeNull();
  });

  it('keeps every control issue 322 locked', async () => {
    render(<Harness />);
    open(detail('MC2'));
    await editorOf('Detail, MC2');
    await waitFor(() => expect(formatBar()).toBeInTheDocument());
    for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Text colour', 'Highlight', 'Bulleted list', 'Numbered list', 'Align left', 'Align centre', 'Align right', 'Clear formatting']) {
      expect(within(formatBar()!).getByRole('button', { name })).toHaveAttribute('aria-disabled', 'false');
    }
  });

  it('keeps a cell open while a tool or Undo is pressed, and formats it', async () => {
    render(<Harness />);
    open(detail('MC2'));
    const editor = await opened('Detail, MC2');
    await waitFor(() => expect(formatBar()).toBeInTheDocument());
    act(() => undoButton().focus());
    expect(cellOf(detail('MC2'))).toHaveAttribute('data-editing');
    act(() => {
      editor.commands.selectAll();
    });
    fireEvent.click(within(formatBar()!).getByRole('button', { name: 'Bold' }));
    expect(editor.isActive('bold')).toBe(true);
  });

  it('is declared in the stylesheet: under 900 the tools take the bar and the switch hides until the cell closes', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'workspace.css'), 'utf8');
    const phone = css.slice(css.indexOf('/* ---------- Bulk edit\'s tools in the bar'));
    expect(phone).toMatch(/@media \(max-width: 899px\) \{[\s\S]*\.v3-wsbar\[data-formatting\] \.v3-wsbar-lay \{\s*display: none;/);
    expect(phone).toMatch(/\.v3-wsbar-tools \{[^}]*overflow-x: auto;/);
    // Issue 307: without the format tools, Undo and Redo keep their size and the whole row scrolls.
    expect(phone).toMatch(/\.v3-wsbar-tools:not\(\[data-formatting\]\) \{\s*flex: none;/);
  });
});

describe('B3 one Undo and Redo pair: the open cell first, then the table', () => {
  it('takes back typing in the open cell first, then the change made before it', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    expect(undoButton()).toBeEnabled();

    open(detail('MC2'));
    const editor = await opened('Detail, MC2');
    const before = editor.getText();
    act(() => {
      editor.chain().focus('start').insertContent({ type: 'text', text: 'More ' }).run();
    });
    expect(editor.getText()).toBe('More ' + before);

    fireEvent.click(undoButton());
    expect(editor.getText()).toBe(before);
    expect(cellOf(detail('MC2'))).toHaveAttribute('data-editing');
    expect(minutes('MC1')).toHaveValue('9');

    // Nothing left to take back in that cell: the next Undo is the table's.
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).not.toHaveValue('9'));
    expect(cellOf(detail('MC2'))).not.toHaveAttribute('data-editing');
  });

  it('keeps Redo for the table once the cell is closed: Undo then Redo puts the change back', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    open(detail('MC2'));
    await opened('Detail, MC2');
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).not.toHaveValue('9'));
    expect(redoButton()).toBeEnabled();
    fireEvent.click(redoButton());
    await waitFor(() => expect(minutes('MC1')).toHaveValue('9'));
  });
});

describe('B4 undo and redo cover text, durations and row changes', () => {
  it('undoes and redoes a title with Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, whatever has focus in the table', async () => {
    render(<Harness />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    fireEvent.change(title(1), { target: { value: 'Huddle' } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();
    expect(title(1)).toHaveValue('Huddle');

    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(title(1)).toHaveValue(original));
    expect(redoButton()).toBeEnabled();
    shortcut({ key: 'Z', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(title(1)).toHaveValue('Huddle'));
    shortcut({ key: 'z', metaKey: true });
    await waitFor(() => expect(title(1)).toHaveValue(original));
    shortcut({ key: 'y', ctrlKey: true });
    await waitFor(() => expect(title(1)).toHaveValue('Huddle'));
  });

  it('steps through the draft with nothing sent: the redone value is what Save stores', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    render(<Harness save={save} send={send} />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    fireEvent.change(title(1), { target: { value: 'Huddle' } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();

    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(title(1)).toHaveValue(original));
    shortcut({ key: 'y', ctrlKey: true });
    await waitFor(() => expect(title(1)).toHaveValue('Huddle'));
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ field: 'ACTIVITYTITLE', value: 'Huddle' })]);
  });

  it('takes a typing session in a title back as one step, not one per key', async () => {
    render(<Harness />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    for (const text of ['H', 'Hu', 'Hud', 'Hudd']) fireEvent.change(title(1), { target: { value: text } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();
    fireEvent.click(undoButton());
    await waitFor(() => expect(title(1)).toHaveValue(original));
    expect(undoButton()).toBeDisabled();
  });

  it('undoes a duration', async () => {
    render(<Harness />);
    const original = (minutes('MC1') as HTMLInputElement).value;
    open(minutes('MC1'));
    fireEvent.change(minutes('MC1'), { target: { value: '12' } });
    fireEvent.keyDown(minutes('MC1'), { key: 'Enter' });
    await settle();
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).toHaveValue(original));
    fireEvent.click(redoButton());
    await waitFor(() => expect(minutes('MC1')).toHaveValue('12'));
  });

  it('undoes and redoes a text cell after it has closed', async () => {
    const send = draftSend();
    render(<Harness send={send} />);
    open(detail('MC2'));
    const editor = await opened('Detail, MC2');
    act(() => {
      editor.chain().focus('start').insertContent({ type: 'text', text: 'extra ' }).run();
    });
    fireEvent.keyDown(box('Detail, MC2'), { key: 'Enter' });
    await settle();
    expect(detail('MC2')).toHaveTextContent('extra ');
    fireEvent.click(undoButton());
    await waitFor(() => expect(detail('MC2')).not.toHaveTextContent('extra'));
    fireEvent.click(redoButton());
    await waitFor(() => expect(detail('MC2')).toHaveTextContent('extra '));
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ field: 'DESCRIPTION', value: expect.stringContaining('extra ') })]);
  });

  it('undoes and redoes a row added with Add activity, and the edit made in it afterwards', async () => {
    render(<Harness />);
    const rows = bodyRows().length;
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(bodyRows()).toHaveLength(rows + 1));
    const last = rows + 1;
    open(title(last));
    fireEvent.change(title(last), { target: { value: 'Prayer' } });
    fireEvent.keyDown(title(last), { key: 'Enter' });
    await settle();

    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(title(last)).not.toHaveValue('Prayer'));
    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(bodyRows()).toHaveLength(rows));
    expect(undoButton()).toBeDisabled();

    shortcut({ key: 'y', ctrlKey: true });
    await waitFor(() => expect(bodyRows()).toHaveLength(rows + 1));
    // The row came back: the edit made in it is still found.
    shortcut({ key: 'y', ctrlKey: true });
    await waitFor(() => expect(title(last)).toHaveValue('Prayer'));
  });

  it('closes an open title first, so the table change is not made under a cell that is still open', async () => {
    render(<Harness />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    fireEvent.change(title(1), { target: { value: 'Huddle' } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();
    open(title(2));
    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(title(1)).toHaveValue(original));
    expect(cellOf(title(2))).not.toHaveAttribute('data-editing');
  });

  it('leaves a Duration that is not a duration open, and changes nothing, when Undo is pressed', async () => {
    render(<Harness />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    fireEvent.change(title(1), { target: { value: 'Huddle' } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();
    open(minutes('MC1'));
    fireEvent.change(minutes('MC1'), { target: { value: 'abc' } });
    shortcut({ key: 'z', ctrlKey: true });
    await settle();
    expect(cellOf(minutes('MC1'))).toHaveAttribute('data-editing');
    expect(title(1)).toHaveValue('Huddle');
    expect(title(1)).not.toHaveValue(original);
  });

  it('drops a step on a row someone else deleted, instead of bringing it back', async () => {
    const plan = fixturePlan({ canEdit: true });
    const view = render(<Harness plan={plan} />);
    const rows = bodyRows().length;
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    // Someone else takes the row away: the draft's change to it now waits for a pick in Review.
    const gone = plan.activities.find((a) => a.titleText === 'MC1')!;
    view.rerender(<Harness plan={{ ...plan, loadedAt: '2026-12-13T03:00:00.000Z', activities: plan.activities.filter((a) => a !== gone) }} />);
    await waitFor(() => expect(barText()).toContain('1 to review'));
    // Undo takes back the change to that row. It does not bring the row back.
    fireEvent.click(undoButton());
    await waitFor(() => expect(barText()).not.toContain('to review'));
    expect(within(grid()).queryByRole('textbox', { name: 'Duration, MC1' })).toBeNull();
    expect(bodyRows()).toHaveLength(rows - 1);
  });

  it('keeps an added row and its title when a switch to Cards is turned down', async () => {
    render(<Harness />);
    const rows = bodyRows().length;
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(bodyRows()).toHaveLength(rows + 1));
    const last = rows + 1;
    open(title(last));
    fireEvent.change(title(last), { target: { value: 'Prayer' } });
    fireEvent.keyDown(title(last), { key: 'Enter' });
    await settle();

    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(title(last)).toHaveValue('Prayer');
    fireEvent.click(undoButton());
    await waitFor(() => expect(title(last)).not.toHaveValue('Prayer'));
  });

  it('takes back a letter typed to open a text cell before anything else, however soon it is pressed', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    act(() => cellOf(detail('MC2')).focus());
    fireEvent.keyDown(cellOf(detail('MC2')), { key: 'Q' });
    const editor = await editorOf('Detail, MC2');
    await waitFor(() => expect(editor.getText()).toContain('Q'));
    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(editor.getText()).not.toContain('Q'));
    expect(cellOf(detail('MC2'))).toHaveAttribute('data-editing');
    expect(minutes('MC1')).toHaveValue('9');
  });

  it('reads Ctrl+Z by the key pressed on a keyboard layout without Latin letters', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    shortcut({ key: 'я', code: 'KeyZ', ctrlKey: true });
    await waitFor(() => expect(minutes('MC1')).not.toHaveValue('9'));
  });

  it('leaves Ctrl+Z alone for a view-only table', async () => {
    render(<Harness plan={fixturePlan({ canEdit: false })} initial={{ layout: 'bulk' }} />);
    expect(fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })).toBe(true);
  });

  it('keeps its steps across a turned-down visit to Cards', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Cards' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).not.toHaveValue('9'));
  });

  it('turns Undo of a saved step into a draft change, and sends nothing', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    send.mockImplementationOnce(async (input) => ({
      ...stored(input),
      changes: [{ kind: 'field', itemId: 7, field: 'DURATION', fieldKind: 'duration', before: '3', after: '9', title: 'MC1' }],
    }) as SaveDraftResult);
    render(<Harness save={save} send={send} />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    await pressSave();
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).toHaveValue('3'));
    expect(barText()).toBe('1 change not saved');
    expect(save).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('says so when a saved step cannot be taken back, instead of doing nothing', async () => {
    const plan = fixturePlan({ canEdit: true });
    const send = draftSend();
    const view = render(<Harness plan={plan} send={send} />);
    const rows = bodyRows().length;
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(bodyRows()).toHaveLength(rows + 1));
    await pressSave();
    // Someone else takes the row away (a later read without it): the step that would take it out has nothing to act on.
    view.rerender(<Harness plan={{ ...plan, loadedAt: '2026-12-13T03:00:00.000Z', activities: [...plan.activities] }} send={send} />);
    await waitFor(() => expect(bodyRows()).toHaveLength(rows));
    await waitFor(() => expect(undoButton()).toBeEnabled());
    fireEvent.click(undoButton());
    expect(await screen.findByText('Skipped "New activity": the activity is gone.')).toBeInTheDocument();
    expect(undoButton()).toBeDisabled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('finds an edited row again after it is brought back from the Timeline under a new id', async () => {
    const send = draftSend();
    const view = render(<Harness send={send} />);
    const original = (title(1) as HTMLTextAreaElement).value;
    open(title(1));
    fireEvent.change(title(1), { target: { value: 'Prayer' } });
    fireEvent.keyDown(title(1), { key: 'Enter' });
    await settle();
    await pressSave();

    const layout = () => within(screen.getByRole('group', { name: 'View' }));
    fireEvent.click(layout().getByRole('button', { name: 'Cards' }));
    await waitFor(() => expect(screen.queryByRole('table', { name: 'Table grid' })).toBeNull());
    fireEvent.click(within(screen.getByRole('list', { name: 'Service flow' })).getByRole('button', { name: /[AP]M \d+ min Prayer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Prayer' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More actions for Prayer' })).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(screen.queryByText('"Prayer" deleted.')).toBeInTheDocument());
    fireEvent.click(within(screen.getByText('"Prayer" deleted.').closest('.v3-toast') as HTMLElement).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByText('"Prayer" deleted.')).toBeNull());
    // The restore asks for a new read, which is what brings the row, under its new id, into the draft.
    const read = fixturePlan({ canEdit: true });
    const activities = read.activities.map((row, index) => (index === 0 ? { ...row, id: 1000, title: 'Prayer', titleText: 'Prayer' } : row));
    view.rerender(<Harness plan={{ ...read, loadedAt: '2026-12-13T03:00:00.000Z', activities }} send={send} />);
    fireEvent.click(layout().getByRole('button', { name: 'Table' }));
    await waitFor(() => expect(title(1)).toHaveValue('Prayer'));

    // The edit is taken back on the row as it is now called, not on the id it had when it was made: a step that
    // found no row would be dropped, and the press would say so.
    fireEvent.click(undoButton());
    await waitFor(() => expect(title(1)).toHaveValue(original));
    expect(screen.queryByText(/^Skipped /)).toBeNull();
    expect(barText()).toBe('1 change not saved');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('leaves the shortcut to a field outside the table', async () => {
    render(
      <>
        <input aria-label="Elsewhere" />
        <Harness />
      </>,
    );
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    const other = screen.getByLabelText('Elsewhere');
    const event = fireEvent.keyDown(other, { key: 'z', ctrlKey: true });
    expect(event).toBe(true);
    expect(minutes('MC1')).toHaveValue('9');
  });

  it('does not record the undo itself as a change', async () => {
    render(<Harness />);
    fireEvent.change(minutes('MC1'), { target: { value: '9' } });
    await settle();
    fireEvent.click(undoButton());
    await waitFor(() => expect(minutes('MC1')).not.toHaveValue('9'));
    expect(undoButton()).toBeDisabled();
    expect(redoButton()).toBeEnabled();
  });

  // The 50-step limit itself is checked on the history (tableHistory.test.ts): 52 edits through the whole table are slow.
  it('takes back one change per press, and presses faster than they are applied each wait their turn', async () => {
    render(<Harness />);
    const original = (minutes('MC1') as HTMLInputElement).value;
    for (const value of ['61', '62', '63', '64']) {
      open(minutes('MC1'));
      fireEvent.change(minutes('MC1'), { target: { value } });
      fireEvent.keyDown(minutes('MC1'), { key: 'Enter' });
    }
    await settle();
    expect(minutes('MC1')).toHaveValue('64');
    shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(minutes('MC1')).toHaveValue('63'));
    for (let i = 0; i < 5; i++) shortcut({ key: 'z', ctrlKey: true });
    await waitFor(() => expect(undoButton()).toBeDisabled());
    await waitFor(() => expect(minutes('MC1')).toHaveValue(original));
  });
});

function LiveHarness() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const engine = useActivityEditing({ plan, save: ok, initial: { layout: 'bulk' }, offline: false, debounceMs: 10 });
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit: true,
    schedule: MANILA,
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock: DURING,
    frozenClock: true,
    initialEditing: true,
  });
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" actions={actions} offline={false} {...engine} live={live} presence={<span data-testid="presence">PR HL</span>} />;
}

describe('B5 the Live mark and the co-editors stay beside the tools', () => {
  it('shows the Live mark and the co-editors\' initials in the same bar as the tools, with a cell open', async () => {
    mockMedia();
    render(<LiveHarness />);
    expect(await screen.findByText('Live', undefined, { timeout: 15000 })).toBeInTheDocument();
    expect(within(bar()).getByTestId('presence')).toHaveTextContent('PR HL');
    open(detail('MC2'));
    await editorOf('Detail, MC2');
    await waitFor(() => expect(formatBar()).toBeInTheDocument());
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(within(bar()).getByTestId('presence')).toBeInTheDocument();
    expect(within(bar()).getByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(undoButton()).toBeInTheDocument();
  });
});
