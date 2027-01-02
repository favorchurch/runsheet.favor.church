/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { Harness, barText } from '@/v3/bulk/__fixtures__/harness';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { startDrag } from '@/v3/workspace/reorderDrag';
import { setupHistoryTests, place, row, barButton, press, timeline, titles, spyActions, menu, toBulk, toTimeline, saveMoves } from '../__fixtures__/sharedHistory';

/* Issue 401, through the rendered workspace: Undo and Redo of a move of several places is all or nothing against Rock's order. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
// The drag itself needs layout, which jsdom has none of: a test says where the row is dropped.
jest.mock('@/v3/workspace/reorderDrag', () => ({ ...jest.requireActual('@/v3/workspace/reorderDrag'), startDrag: jest.fn(() => ({ end: jest.fn() })) }));
setupHistoryTests();

const plan = fixturePlan({ canEdit: true });
const idOf = (title: string) => plan.activities.find((activity) => activity.titleText === title)!.id;
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

/** Drags MC2 three places up in the reordering state, then Save: one step that passed three activities. */
async function moveThreeUp() {
  const actions = spyActions(plan);
  timeline({ plan, actions });
  const before = titles();
  menu('MC2', 'Reorder activities');
  const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
  Object.defineProperties(down, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, isPrimary: { value: true } });
  act(() => {
    row('MC2').closest('li')!.querySelector('.v3-act-grip')!.dispatchEvent(down);
  });
  const [{ onDrop }] = (startDrag as jest.Mock).mock.calls.at(-1);
  const from = place('MC2');
  await act(async () => onDrop({ id: idOf('MC2'), from, to: from - 3, visualTop: 0, velocity: 0, scale: 1 }));
  await pause();
  await saveMoves();
  expect(place('MC2')).toBe(from - 3);
  // The fixture Rock takes no Save: it is given the order the Save stored.
  for (let i = 0; i < 3; i++) await actions.moveActivity({ itemId: idOf('MC2'), direction: 'up' });
  const move = actions.moveActivity as jest.Mock;
  move.mockClear();
  (actions.refresh as jest.Mock).mockClear();
  return { actions, move, before, after: titles() };
}

const toasts = () => Array.from(document.querySelectorAll('.v3-toast'), (toast) => toast.textContent);

describe('a co-editor\'s move that is in Rock but not on this screen', () => {
  it('makes Undo from Cards move nothing, and says it once', async () => {
    const { actions, move, after } = await moveThreeUp();
    // The farthest of the three changes places with the one before it, in Rock only.
    await actions.moveActivity({ itemId: idOf(after[place('MC2') + 3]!), direction: 'up' });
    move.mockClear();

    await press('Undo');
    await pause();

    expect(move).toHaveBeenCalledTimes(1);
    await expect(move.mock.results[0]!.value).resolves.toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(toasts()).toEqual([expect.stringContaining('Skipped "MC2": it was changed since.')]);
    expect(screen.queryByText(/Could not move|The order changed/)).toBeNull();
    expect(actions.refresh).toHaveBeenCalled();
    expect(barButton('Undo')).toBeDisabled();
    expect(titles()).toEqual(after);
  });

  it('takes a saved move back as a draft change from the Table, writing nothing', async () => {
    const { move, before } = await moveThreeUp();
    toBulk();
    await press('Undo');
    await pause();
    expect(move).not.toHaveBeenCalled();
    expect(barText()).toContain('not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(move).not.toHaveBeenCalled();
    toTimeline();
    expect(before).not.toEqual(titles());
  });

  it('leaves an older step for after the reload, rather than judging it by these rows', async () => {
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    const move = actions.moveActivity as jest.Mock;
    const before = titles();
    for (const times of [1, 2]) {
      menu('MC2', 'Move up');
      await saveMoves();
      await actions.moveActivity({ itemId: idOf('MC2'), direction: 'up' });
      await waitFor(() => expect(place('MC2')).toBe(before.indexOf('MC2') - times));
    }
    const after = titles();
    // In Rock only: MC2 goes back down one, which is where the newer step would put it.
    await actions.moveActivity({ itemId: idOf('MC2'), direction: 'down' });
    move.mockClear();

    await press('Undo');
    await pause();
    expect(move).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(after);
    expect(toasts()).toEqual([expect.stringContaining('Skipped "MC2": it was changed since.')]);
    expect(toasts()[0]).not.toContain('Waiting');
    expect(barButton('Undo')).toBeEnabled();

    // Still before the reload: the step waits, and nothing is written.
    await press('Undo');
    await pause();
    expect(move).toHaveBeenCalledTimes(1);
    expect(toasts()).toEqual([expect.stringContaining('Waiting for the last change')]);

    // The reload brings Rock's order: MC2 one place above where it began.
    const rock = [...plan.activities];
    const at = before.indexOf('MC2');
    const [moved] = rock.splice(at, 1);
    rock.splice(at - 1, 0, moved!);
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: rock }} actions={actions} />);
    await waitFor(() => expect(place('MC2')).toBe(at - 1));

    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });

  it('does not say nothing was changed when a tab older than the app tries again after no answer (issue 806)', async () => {
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    const before = titles();
    menu('MC2', 'Move up');
    await saveMoves();
    const at = before.indexOf('MC2');
    await waitFor(() => expect(place('MC2')).toBe(at - 1));
    const move = actions.moveActivity as jest.Mock;
    move.mockClear();
    move.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    await press('Undo');
    await pause();
    // The reload still shows the order as it was before that Undo.
    const rock = [...plan.activities];
    const [moved] = rock.splice(at, 1);
    rock.splice(at - 1, 0, moved!);
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: rock }} actions={actions} />);
    await pause();
    await press('Undo');
    await pause();
    expect(move).toHaveBeenCalledTimes(2);
    expect(toasts()).toEqual([expect.stringContaining('Could not move "MC2". An earlier try may have been saved. Reload the page first.')]);
    resetAppUpdateForTests();
  });

  it('does not block Undo when it is elsewhere in the runsheet', async () => {
    const { actions, before, after } = await moveThreeUp();
    await actions.moveActivity({ itemId: idOf(after.at(-1)!), direction: 'up' });
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(toasts()).toEqual([]);
  });
});

describe('straight after a move of several places, before any reload', () => {
  it('takes it back and makes it again from the Timeline', async () => {
    const { move, before, after } = await moveThreeUp();
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(move.mock.calls.map(([input]) => input.passing.length)).toEqual([3]);
    await press('Redo');
    await waitFor(() => expect(titles()).toEqual(after));
    expect(toasts()).toEqual([]);
  });

  it('takes back a drag in the Table in the draft, and writes nothing before Save', async () => {
    const actions = spyActions(plan);
    const { send } = timeline({ plan, actions });
    const before = titles();
    toBulk();
    const real = Element.prototype.getBoundingClientRect;
    // Rows 60px apart from y = 100, as the screen would lay them out.
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const at = this.matches('tr[data-row]') ? Number(this.getAttribute('data-row')) : -1;
      return at >= 0 ? ({ top: 100 + at * 60, bottom: 160 + at * 60, left: 0, right: 1000, width: 1000, height: 60 } as DOMRect) : real.call(this);
    });
    const grip = screen.getByRole('button', { name: 'Drag to reorder MC2' });
    const from = before.indexOf('MC2');
    for (const [type, at] of [['pointerdown', from], ['pointermove', from - 3], ['pointerup', from - 3]] as const) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 130 + at * 60, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } });
      act(() => {
        grip.dispatchEvent(event);
      });
    }
    await pause();
    expect(barText()).toBe('1 change not saved');
    await press('Undo');
    await pause();
    expect(barText()).toBe('');
    await press('Redo');
    await pause();
    expect(barText()).toBe('1 change not saved');
    expect(actions.moveActivity).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });
});

describe('an undo Rock does not take', () => {
  it.each([true, false])('waits for the reload after no answer, and then ends in the old order (stored: %s)', async (stored) => {
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    const move = actions.moveActivity as jest.Mock;
    const before = titles();
    menu('MC2', 'Move up');
    await saveMoves();
    await actions.moveActivity({ itemId: idOf('MC2'), direction: 'up' });
    await waitFor(() => expect(place('MC2')).toBe(before.indexOf('MC2') - 1));
    const after = titles();
    const real = move.getMockImplementation()!;
    move.mockClear();
    move.mockImplementationOnce(async (input) => {
      if (stored) await real(input);
      throw new Error('offline');
    });

    await press('Undo');
    await pause();
    // Before the reload nothing is judged by these rows, and nothing is sent.
    await press('Undo');
    await pause();
    expect(move).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(after);
    expect(barButton('Undo')).toBeEnabled();

    const rock = [...plan.activities];
    if (!stored) {
      const at = before.indexOf('MC2');
      rock.splice(at - 1, 0, rock.splice(at, 1)[0]!);
    }
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: rock }} actions={actions} />);
    await waitFor(() => expect(titles()).toEqual(stored ? before : after));
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(move).toHaveBeenCalledTimes(stored ? 1 : 2);
    expect(barButton('Redo')).toBeEnabled();
  });

  it('keeps the step for the next press after a Rock error', async () => {
    const { move, before } = await moveThreeUp();
    move.mockImplementationOnce(() => Promise.resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    await press('Undo');
    await pause();
    expect(barButton('Undo')).toBeEnabled();
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});
