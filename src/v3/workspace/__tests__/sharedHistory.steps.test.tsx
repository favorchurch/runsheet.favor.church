/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Harness, draftSend, ok } from '@/v3/bulk/__fixtures__/harness';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { startDrag } from '@/v3/workspace/reorderDrag';
import { setupHistoryTests, place, row, openEditor, barButton, press, timeline, titles, retype, key, spyActions, menu, menuDelete, saveEditor, saveMoves, Running } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: steps that no longer match, the reordering state and the history of one service. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
// The drag itself needs layout, which jsdom has none of: a test says where the row is dropped.
jest.mock('@/v3/workspace/reorderDrag', () => ({ ...jest.requireActual('@/v3/workspace/reorderDrag'), startDrag: jest.fn(() => ({ end: jest.fn() })) }));
setupHistoryTests();

describe('a step that no longer matches', () => {
  const planWith = (title: string, minutes?: number) => {
    const plan = fixturePlan({ canEdit: true });
    return {
      ...plan,
      activities: plan.activities.map((a) =>
        a.id === ACT.sermon ? { ...a, title, titleText: title } : a.id === ACT.mc1 && minutes !== undefined ? { ...a, durationMinutes: minutes } : a,
      ),
    };
  };

  it('is skipped, never forced, and named; the older step behind it is applied', async () => {
    const save = jest.fn(ok);
    const view = render(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith('Sermon')} />);
    openEditor('MC1');
    retype('Duration', '9');
    await saveEditor();
    openEditor('Sermon');
    retype('Title', 'Mine');
    await saveEditor();
    // Another editor's title arrives with a reload, which also holds the duration saved here.
    view.rerender(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith('Theirs', 9)} />);
    await waitFor(() => expect(row('Theirs')).toBeInTheDocument());

    await press('Undo');
    expect(await screen.findByText('Skipped "Theirs" (Title): it was changed since.')).toBeInTheDocument();
    expect(row('Theirs')).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ itemId: ACT.mc1, field: expect.stringMatching(/DURATION/i) }));
  });

  it('waits, and says so, while a write is in flight', async () => {
    const actions = spyActions();
    timeline({ actions });
    menu('Sermon', 'Duplicate');
    await saveEditor();
    // A delete in Cards is stored at once; it is still on its way when Undo is pressed.
    (actions.deleteActivity as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    menuDelete('MC1');
    await press('Undo');
    expect(await screen.findByText('Waiting for the last change to finish. Try again.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
  });
});

const reorderBar = () => document.querySelector('.v3-wsbar[data-state="reorder"]') as HTMLElement;

const reorderPress = async (name: 'Move up' | 'Move down' | 'Save') => {
  await act(async () => {
    fireEvent.click(within(reorderBar()).getByRole('button', { name }));
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
};

/** The fixture Rock takes no Save: a stored move is made on it as well, one place at a time. */
const storedOnRock = async (actions: WorkspaceActions, title: string, direction: 'up' | 'down', places: number) => {
  const itemId = fixturePlan({ canEdit: true }).activities.find((a) => a.titleText === title)!.id;
  for (let i = 0; i < places; i++) await actions.moveActivity({ itemId, direction });
  (actions.moveActivity as jest.Mock).mockClear();
};

describe('the reordering state', () => {
  it('takes back the last move on the keys, then records the moves it saves, one step each', async () => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Move up');
    await reorderPress('Move up');
    const three = place('MC2');
    expect(await key()).toBe(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(place('MC2')).toBe(three + 1);
    expect(actions.moveActivity).not.toHaveBeenCalled();
    await saveMoves();
    await storedOnRock(actions, 'MC2', 'up', 2);
    await press('Undo');
    await waitFor(() => expect(place('MC2')).toBe(three + 2));
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(barButton('Undo')).toBeDisabled();
  });

  it('has no bar Undo or Redo: only the reordering state\'s own Undo', async () => {
    timeline();
    const pair = () => screen.queryByRole('group', { name: 'Undo and redo' });
    expect(pair()).toBeInTheDocument();
    menu('MC2', 'Reorder activities');
    expect(pair()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Undo' })).toEqual([within(reorderBar()).getByRole('button', { name: 'Undo' })]);
    await act(async () => {
      fireEvent.click(within(reorderBar()).getByRole('button', { name: 'Cancel' }));
    });
    expect(pair()).toBeInTheDocument();
  });

  it('does not record a move that Save could not store', async () => {
    const send = draftSend();
    send.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    timeline({ send });
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Save');
    expect(reorderBar()).not.toBeNull();
    await act(async () => {
      fireEvent.click(within(reorderBar()).getByRole('button', { name: 'Cancel' }));
    });
    expect(barButton('Undo')).toBeDisabled();
  });

  it('asks before editing is turned off with moves not saved, and records them when saved there', async () => {
    render(<Running />);
    await screen.findByRole('list', { name: 'Service flow' });
    const before = titles();
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    const moved = titles();
    await saveMoves();
    fireEvent.click(screen.getByRole('button', { name: 'finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'resume' }));
    expect(titles()).toEqual(moved);
    expect(barButton('Undo')).toBeEnabled();
    expect(before).not.toEqual(moved);
  });
});

describe('one history per service', () => {
  it('starts another service empty and never writes a step to it, one in flight included', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await saveEditor();
    await waitFor(() => expect(barButton('Undo')).toBeEnabled());
    let answer!: (value: unknown) => void;
    (actions.deleteActivity as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press('Undo');
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);

    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, channelId: plan.channelId + 1, activities: [...plan.activities] }} actions={actions} />);
    const other = titles();
    expect(barButton('Undo')).toBeDisabled();
    await act(async () => answer({ status: 'saved', itemId: 1000, restore: { afterItemId: null, position: 0 }, history: { recorded: false, reason: 'unconfigured' } }));
    expect(titles()).toEqual(other);
    expect(barButton('Undo')).toBeDisabled();
    expect(barButton('Redo')).toBeDisabled();
    expect(screen.queryByText(/Waiting for the last change/)).toBeNull();
    await key();
    await key(document.body, { shiftKey: true });
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
    expect(actions.addActivity).not.toHaveBeenCalled();
  });
});

describe('a step on work someone else has done since', () => {
  it('does not take out an added activity they have filled in', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const send = draftSend();
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} send={send} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await saveEditor();
    await waitFor(() => expect(barButton('Undo')).toBeEnabled());
    const stored = await send.mock.results[0].value;
    const [itemId] = Object.values((stored as { newIds: Record<string, number> }).newIds);
    const reload = (title: string) => {
      const added = {
        ...plan.activities[0],
        id: itemId,
        title,
        titleText: title,
        durationMinutes: 5,
        songItemId: null,
        detail: '',
        people: plan.activities[0].people.map((cell) => ({ ...cell, names: [] })),
        teamNotes: [],
        fields: { [TITLE_FIELD_KEY]: title, [DURATION_FIELD_KEY]: '5' },
      };
      view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: [...plan.activities, added] }} actions={actions} send={send} />);
    };
    // The reload after the add, then one with their work.
    reload('New activity');
    await act(async () => undefined);
    reload('Their offering');
    await waitFor(() => expect(row('Their offering')).toBeInTheDocument());

    await press('Undo');
    expect(await screen.findByText('Skipped "Their offering": it was changed since.')).toBeInTheDocument();
    expect(actions.deleteActivity).not.toHaveBeenCalled();
    expect(row('Their offering')).toBeInTheDocument();
  });
});

describe('a drag while reordering', () => {
  it('writes nothing before Save, and Undo takes the saved places back', async () => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    menu('MC2', 'Reorder activities');
    const grip = row('MC2').closest('li')!.querySelector('.v3-act-grip')!;
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    Object.defineProperties(down, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, isPrimary: { value: true } });
    act(() => {
      grip.dispatchEvent(down);
    });
    const [{ onDrop }] = (startDrag as jest.Mock).mock.calls.at(-1);
    const from = place('MC2');
    await act(async () => onDrop({ id: ACT.mc2, from, to: from - 3, visualTop: 0, velocity: 0, scale: 1 }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(place('MC2')).toBe(from - 3);
    expect(actions.moveActivity).not.toHaveBeenCalled();
    await saveMoves();
    await storedOnRock(actions, 'MC2', 'up', 3);
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});

describe('moves not saved when the service changes', () => {
  it('are never written to the other service, and leave its history empty', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const send = draftSend();
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} send={send} />);
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Move up');

    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, channelId: plan.channelId + 1, activities: [...plan.activities] }} actions={actions} send={send} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    expect(actions.moveActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(barButton('Undo')).toBeDisabled();
  });
});
