/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Harness, ok } from '@/v3/bulk/__fixtures__/harness';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { startDrag } from '@/v3/workspace/reorderDrag';
import { setupHistoryTests, place, row, openEditor, barButton, press, timeline, titles, retype, key, spyActions, menu, Running } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: steps that no longer match, the reordering state and the history of one service. */

jest.mock('@/v3/editor/styles', () => ({}));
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
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    openEditor('Sermon');
    retype('Title', 'Mine');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    // Another editor's title arrives with a reload, which also holds the duration saved here.
    view.rerender(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith('Theirs', 9)} />);
    await waitFor(() => expect(row('Theirs')).toBeInTheDocument());

    await press('Undo');
    expect(await screen.findByText('Skipped "Theirs" (Title): it was changed since.')).toBeInTheDocument();
    expect(row('Theirs')).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ itemId: ACT.mc1, field: expect.stringMatching(/DURATION/i) }));
  });

  it('waits, and says so, while a write is in flight', async () => {
    const actions = spyActions();
    timeline({ actions });
    menu('Sermon', 'Duplicate');
    await screen.findByText('"Sermon" duplicated.');
    (actions.moveActivity as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    menu('MC1', 'Move up');
    await press('Undo');
    expect(await screen.findByText('Waiting for the last change to finish. Try again.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    expect(actions.deleteActivity).not.toHaveBeenCalled();
  });
});

const reorderBar = () => document.querySelector('.v3-wsbar[data-state="reorder"]') as HTMLElement;

const reorderPress = async (name: 'Move up' | 'Move down' | 'Done') => {
  await act(async () => {
    fireEvent.click(within(reorderBar()).getByRole('button', { name }));
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
};

describe('the reordering state', () => {
  it('takes back the last move on the keys, then records the moves still standing, one step each', async () => {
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
    await reorderPress('Done');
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
    await reorderPress('Done');
    expect(pair()).toBeInTheDocument();
  });

  it('does not record a move whose save failed', async () => {
    const actions = spyActions();
    (actions.moveActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    timeline({ actions });
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Done');
    expect(barButton('Undo')).toBeDisabled();
  });

  it('records the moves when editing is turned off', async () => {
    render(<Running />);
    await screen.findByRole('list', { name: 'Service flow' });
    const before = titles();
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    const moved = titles();
    fireEvent.click(screen.getByRole('button', { name: 'finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'resume' }));
    expect(titles()).toEqual(moved);
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});

describe('one history per service', () => {
  it('starts another service empty and never writes a step to it, one in flight included', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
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
    expect(actions.addActivity).toHaveBeenCalledTimes(1);
  });
});

describe('a step on work someone else has done since', () => {
  it('does not take out an added activity they have filled in', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(barButton('Undo')).toBeEnabled());
    const { itemId } = (await (actions.addActivity as jest.Mock).mock.results[0].value) as { itemId: number };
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
      view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: [...plan.activities, added] }} actions={actions} />);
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

describe('a drag of several places that only partly saves', () => {
  it('records the places that did save, so Undo takes them back', async () => {
    const actions = spyActions();
    const move = actions.moveActivity as jest.Mock;
    const real = move.getMockImplementation()!;
    let calls = 0;
    move.mockImplementation((input) => (++calls === 3 ? Promise.resolve({ status: 'failed', reason: 'rock-error', error: 'Rock said no.' }) : real(input)));
    timeline({ actions });
    const before = titles();
    menu('MC2', 'Reorder activities');
    const grip = row('MC2').closest('li')!.querySelector('.v3-act-grip')!;
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    Object.defineProperties(down, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, isPrimary: { value: true } });
    act(() => {
      grip.dispatchEvent(down);
    });
    const [{ onDrop }] = (startDrag as jest.Mock).mock.calls[0];
    const from = place('MC2');
    await act(async () => onDrop({ id: ACT.mc2, from, to: from - 3, visualTop: 0, velocity: 0, scale: 1 }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(place('MC2')).toBe(from - 2);
    await reorderPress('Done');

    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});

describe('moves still queued when the service changes', () => {
  it('are never sent to the other service, and leave its history empty', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    let answer!: (value: unknown) => void;
    (actions.moveActivity as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Move up');
    expect(actions.moveActivity).toHaveBeenCalledTimes(1);

    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, channelId: plan.channelId + 1, activities: [...plan.activities] }} actions={actions} />);
    await act(async () => answer({ status: 'saved', itemId: ACT.mc2, history: { recorded: false, reason: 'unconfigured' } }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    if (reorderBar()) await reorderPress('Done');

    expect(actions.moveActivity).toHaveBeenCalledTimes(1);
    expect(barButton('Undo')).toBeDisabled();
  });
});
