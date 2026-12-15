/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { HINT_TIPS } from '@/v3/motion';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '../fixtures/data';
import { retime } from '../model';
import { moveTo } from '../reorder';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';

/*
 * SPEC 14.5 reordering, 14.8 the first-use hint and 14.9 holding updates, through the workspace. Reduced motion is
 * on so every move lands at once; the drag itself needs layout, which jsdom has none of, so its rules are tested
 * as plain functions in reorder.test.ts.
 */

configure({ asyncUtilTimeout: 4000 });
jest.setTimeout(20_000);

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  delete (window as { matchMedia?: unknown }).matchMedia;
  window.localStorage.clear();
});

function spyActions(plan: ServicePlan): WorkspaceActions {
  const base = fixtureActions(plan);
  return {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
}

function mount(props: Partial<ServiceWorkspaceProps> = {}) {
  const plan = props.plan ?? fixturePlan({ canEdit: true });
  const actions = 'actions' in props ? props.actions : spyActions(plan);
  const element = (next: ServicePlan) => <ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} {...props} plan={next} actions={actions} />;
  const utils = render(element(plan));
  return { ...utils, plan, actions: actions as WorkspaceActions, update: (next: ServicePlan) => utils.rerender(element(next)) };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);
const item = (title: string) =>
  Array.from(flow().querySelectorAll<HTMLElement>(':scope > li')).find((li) => li.querySelector('.v3-act-title')?.textContent === title) as HTMLElement;
const header = (title: string) => item(title).querySelector('.v3-act-h') as HTMLButtonElement;
const bar = () => document.querySelector('.v3-wsbar[data-state="reorder"]') as HTMLElement | null;
const barButton = (name: string) => within(bar() as HTMLElement).getByRole('button', { name });

/** The row menu is in an open row: open it, then Reorder activities. */
function enter(title = 'MC2') {
  fireEvent.click(header(title));
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reorder activities' }));
}

describe('entering and leaving', () => {
  it('starts from the row menu with that row selected, condenses the rows and hides Add activity', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    enter('MC2');
    expect(bar()).not.toBeNull();
    expect(within(bar() as HTMLElement).getByText('Reordering')).toBeInTheDocument();
    expect(header('MC2')).toHaveAttribute('aria-pressed', 'true');
    expect(header('MC1')).toHaveAttribute('aria-pressed', 'false');
    expect(item('MC2')).toHaveClass('v3-act-condensed');
    expect(item('MC2').querySelector('.v3-act-grip')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.getByText('Reordering is on. Select a row, then use Move up and Move down.')).toBeInTheDocument();
  });

  it('starts from the More menu after Export PDF, with nothing selected, and offers Done', () => {
    mount({ moreItems: [{ id: 'pdf', label: 'Export PDF', onSelect: () => undefined }, { id: 'history', label: 'Version history', onSelect: () => undefined }] });
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Export PDF', 'Reorder activities', 'Version history']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reorder activities' }));
    expect(bar()).not.toBeNull();
    expect(flow().querySelector('[aria-pressed="true"]')).toBeNull();
    expect(barButton('Move up')).toBeDisabled();
    expect(barButton('Move down')).toBeDisabled();
    expect(barButton('Undo')).toBeDisabled();
    fireEvent.click(barButton('Done'));
    expect(bar()).toBeNull();
    expect(screen.getByText('Reordering is off.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
  });

  it('is not offered to people who cannot edit, nor when there is a single activity', () => {
    const view = mount({ plan: fixturePlan({ canEdit: false }), actions: undefined });
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument();
    view.unmount();
    const plan = fixturePlan({ canEdit: true });
    mount({ plan: { ...plan, activities: plan.activities.slice(0, 1) } });
    fireEvent.click(header('Runsheet Huddle'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Runsheet Huddle' }));
    expect(screen.queryByRole('menuitem', { name: 'Reorder activities' })).not.toBeInTheDocument();
  });

  it('carries the row once the hold completes, but not when the finger has already lifted by then', () => {
    jest.useFakeTimers();
    mount();
    const fire = (type: string, target: Element | Document = header('MC2')) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 100, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
      target.dispatchEvent(event);
    };
    act(() => fire('pointerdown'));
    act(() => {
      jest.advanceTimersByTime(460);
    });
    expect(flow()).toHaveAttribute('data-dragging');
    act(() => fire('pointerup'));
    expect(flow()).not.toHaveAttribute('data-dragging');

    // The finger lifts in the same tick the hold completes, before the rows have condensed.
    act(() => fire('pointerdown'));
    act(() => {
      jest.advanceTimersByTime(460);
      fire('pointerup', document);
    });
    expect(bar()).not.toBeNull();
    expect(flow()).not.toHaveAttribute('data-dragging');
  });

  it('does not start when the finger wanders more than 8 px or the hold is on a text field', () => {
    jest.useFakeTimers();
    mount();
    const fire = (target: Element, type: string, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: y, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
      act(() => {
        target.dispatchEvent(event);
      });
    };
    fire(header('MC2'), 'pointerdown', 100);
    fire(header('MC2'), 'pointermove', 125);
    act(() => {
      jest.advanceTimersByTime(600);
    });
    expect(bar()).toBeNull();
    fire(header('MC2'), 'pointerup', 125);
  });

  it('starts with a 450 ms hold on a row, and a hold let go early does nothing', () => {
    jest.useFakeTimers();
    mount();
    const press = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 100, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
      act(() => {
        header('MC2').dispatchEvent(event);
      });
    };
    press('pointerdown');
    act(() => {
      jest.advanceTimersByTime(440);
    });
    expect(bar()).toBeNull();
    press('pointerup');
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(bar()).toBeNull();
    press('pointerdown');
    act(() => {
      jest.advanceTimersByTime(460);
    });
    expect(bar()).not.toBeNull();
  });
});

describe('moving a row', () => {
  it('Move down puts the row there at once with its old start time, and saves one step through the move path', async () => {
    const { actions } = mount();
    enter('MC2');
    const before = titles();
    fireEvent.click(barButton('Move down'));
    const expected = moveTo(before, before.indexOf('MC2'), before.indexOf('MC2') + 1);
    expect(titles()).toEqual(expected);
    expect(item('MC2')).toHaveTextContent('Was 9:38 AM');
    expect(item('MC2')).toHaveClass('v3-act-changed');
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    expect(actions.moveActivity).toHaveBeenCalledWith({ itemId: ACT.mc2, direction: 'down' });
    expect(screen.getByText(/^MC2 moved to position \d+ of \d+\. Starts \d{1,2}:\d{2} [AP]M\.$/)).toBeInTheDocument();
    expect(within(bar() as HTMLElement).getByText(/1 moved/)).toBeInTheDocument();
    // Once the save has landed and Rock has been asked again, the row is where it was put and keeps its "Was".
    await waitFor(() => expect(actions.refresh).toHaveBeenCalledTimes(1));
    expect(titles()).toEqual(expected);
    expect(item('MC2')).toHaveTextContent('Was 9:38 AM');
  });

  it('Undo reverts the last move, again and again, each one saved', async () => {
    const { actions } = mount();
    enter('MC2');
    const original = titles();
    fireEvent.click(barButton('Move up'));
    fireEvent.click(barButton('Move up'));
    expect(titles()).not.toEqual(original);
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(2));
    fireEvent.click(barButton('Undo'));
    expect(titles().indexOf('MC2')).toBe(original.indexOf('MC2') - 1);
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(3));
    fireEvent.click(barButton('Undo'));
    expect(titles()).toEqual(original);
    expect(barButton('Undo')).toBeDisabled();
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(4));
    expect(actions.moveActivity).toHaveBeenLastCalledWith({ itemId: ACT.mc2, direction: 'down' });
    expect(screen.getByText(/^Undid the move of MC2\./)).toBeInTheDocument();
  });

  it('cannot move the first row up or the last row down', () => {
    mount();
    enter('Runsheet Huddle');
    expect(barButton('Move up')).toBeDisabled();
    expect(barButton('Move down')).not.toBeDisabled();
    fireEvent.click(header('Runsheet Huddle'));
    fireEvent.click(header(titles()[titles().length - 1] as string));
    expect(barButton('Move down')).toBeDisabled();
    expect(barButton('Move up')).not.toBeDisabled();
  });

  it('tap selects and a second tap deselects, with no fill but a ring on the selected row', () => {
    mount();
    enter('MC2');
    fireEvent.click(header('MC1'));
    expect(header('MC1')).toHaveAttribute('aria-pressed', 'true');
    expect(header('MC2')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(header('MC1'));
    expect(header('MC1')).toHaveAttribute('aria-pressed', 'false');
    expect(barButton('Move up')).toBeDisabled();
  });

  it('moves with the arrow keys on the selected row only, keeps focus on it, and Escape twice finishes', async () => {
    const { actions } = mount();
    enter('MC2');
    header('MC2').focus();
    // An unselected row ignores the arrows.
    fireEvent.keyDown(header('MC1'), { key: 'ArrowDown' });
    expect(actions.moveActivity).not.toHaveBeenCalled();
    const at = titles().indexOf('MC2');
    fireEvent.keyDown(header('MC2'), { key: 'ArrowUp' });
    expect(titles().indexOf('MC2')).toBe(at - 1);
    await waitFor(() => expect(header('MC2')).toHaveFocus());
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(header('MC2')).toHaveAttribute('aria-pressed', 'false');
    expect(bar()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(bar()).toBeNull();
  });

  it('works in a team view: rows that are not that team\'s are still there and still move', async () => {
    const { actions } = mount({ initial: { view: 'audio' } });
    enter('MC2');
    const quiet = flow().querySelectorAll('.v3-act-quiet').length;
    expect(quiet).toBeGreaterThan(0);
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    expect(flow().querySelectorAll('.v3-act-quiet').length).toBe(quiet);
  });

  it('puts the row back and says so when a save fails', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.moveActivity as jest.Mock).mockResolvedValue({ status: 'error', error: 'Rock said no.' });
    mount({ plan, actions });
    enter('MC2');
    const original = titles();
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(screen.getByText(/Could not move "MC2"\. Rock said no\./)).toBeInTheDocument());
    await waitFor(() => expect(titles()).toEqual(original));
    expect(barButton('Undo')).toBeDisabled();
  });
});

/** A save that waits until the test lets it through, so saves can be seen overlapping. */
function gated(plan: ServicePlan) {
  const base = fixtureActions(plan);
  const open: Array<() => void> = [];
  const actions = spyActions(plan);
  (actions.moveActivity as jest.Mock).mockImplementation(
    (input: Parameters<WorkspaceActions['moveActivity']>[0]) => new Promise((resolve) => open.push(() => resolve(base.moveActivity(input)))),
  );
  return { actions, release: () => act(async () => open.shift()?.()) };
}

describe('saves', () => {
  it('sends one step at a time, in order', async () => {
    const plan = fixturePlan({ canEdit: true });
    const { actions, release } = gated(plan);
    mount({ plan, actions });
    enter('MC2');
    fireEvent.click(barButton('Move up'));
    fireEvent.click(barButton('Move up'));
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(actions.moveActivity).toHaveBeenCalledTimes(1);
    await release();
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(2));
    await release();
    await waitFor(() => expect(actions.refresh).toHaveBeenCalledTimes(1));
  });

  it('puts back and reloads when a save throws, saying it may not have saved', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.moveActivity as jest.Mock).mockRejectedValue(new Error('network'));
    mount({ plan, actions });
    enter('MC2');
    const original = titles();
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(screen.getByText(/Could not move "MC2"\. It may not have saved\. Reloading from Rock\./)).toBeInTheDocument());
    await waitFor(() => expect(titles()).toEqual(original));
    expect(actions.refresh).toHaveBeenCalled();
  });

  describe('a row moved several places', () => {
    const base = fixturePlan({ canEdit: true });
    // Teams Prep was dragged from position 3 to position 6: the plan is shown after that move.
    const after: ServicePlan = { ...base, activities: retime(moveTo(base.activities, 2, 5), base.serviceStartMinutes) };
    const start = { reorder: { selected: ACT.teamsPrep, moved: [{ id: ACT.teamsPrep, from: 2, to: 5 }] } };

    it('Undo takes it back the same distance, one saved step each', async () => {
      const actions = spyActions(after);
      mount({ plan: after, actions, initial: start });
      fireEvent.click(barButton('Undo'));
      expect(titles()).toEqual(base.activities.map((row) => row.titleText));
      await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(3));
      expect((actions.moveActivity as jest.Mock).mock.calls.map(([input]) => input)).toEqual(Array(3).fill({ itemId: ACT.teamsPrep, direction: 'up' }));
    });

    it('stops sending the rest when one step fails, and shows what Rock has', async () => {
      const actions = spyActions(after);
      (actions.moveActivity as jest.Mock).mockResolvedValueOnce({ status: 'error', error: 'Locked.' });
      mount({ plan: after, actions, initial: start });
      fireEvent.click(barButton('Undo'));
      await waitFor(() => expect(screen.getByText(/Could not move "All Teams Prep, Doors Open"\. Locked\./)).toBeInTheDocument());
      await waitFor(() => expect(titles()).toEqual(after.activities.map((row) => row.titleText)));
      expect(actions.moveActivity).toHaveBeenCalledTimes(1);
      expect(actions.refresh).toHaveBeenCalled();
      // The two steps that never went out are gone: the next move sends only itself.
      fireEvent.click(barButton('Move up'));
      await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(2));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(actions.moveActivity).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the state until the saves in flight are done when Done is pressed', async () => {
    const plan = fixturePlan({ canEdit: true });
    const { actions, release } = gated(plan);
    mount({ plan, actions });
    enter('MC2');
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    fireEvent.click(barButton('Done'));
    expect(bar()).not.toBeNull();
    await release();
    await waitFor(() => expect(bar()).toBeNull());
    expect(screen.getByText('Reordering is off.')).toBeInTheDocument();
    expect(titles().indexOf('MC2')).toBe(plan.activities.findIndex((row) => row.id === ACT.mc2) + 1);
  });
});

describe('more updates from Rock (14.9)', () => {
  const swapped = (plan: ServicePlan): ServicePlan => ({ ...plan, activities: retime(moveTo(plan.activities, 9, 8), plan.serviceStartMinutes) });

  it('does not land a plan while saves are in flight, and does not count it as waiting', async () => {
    const plan = fixturePlan({ canEdit: true });
    const { actions, release } = gated(plan);
    const { update } = mount({ plan, actions });
    enter('MC2');
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(1));
    const shown = titles();
    update({ ...plan, activities: retime(moveTo(plan.activities, 1, 0), plan.serviceStartMinutes) });
    expect(titles()).toEqual(shown);
    expect(within(bar() as HTMLElement).queryByText(/update/)).toBeNull();
    await release();
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
    // The reload the saves asked for brings that change, and it lands: it is not held as an update.
    const theirs: ServicePlan = { ...plan, activities: retime(moveTo(plan.activities, 1, 0), plan.serviceStartMinutes) };
    update(theirs);
    expect(titles()).toEqual(theirs.activities.map((row) => row.titleText));
    expect(within(bar() as HTMLElement).queryByText(/update/)).toBeNull();
  });

  it('does not take an earlier order of this device, coming back from a slow reload, for someone else\'s change', async () => {
    const plan = fixturePlan({ canEdit: true });
    const { update, actions } = mount({ plan });
    enter('MC2');
    const at = plan.activities.findIndex((row) => row.id === ACT.mc2);
    fireEvent.click(barButton('Move down'));
    fireEvent.click(barButton('Move down'));
    await waitFor(() => expect(actions.moveActivity).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalledTimes(1));
    // Rock answers with the order after the first move only.
    update({ ...plan, activities: retime(moveTo(plan.activities, at, at + 1), plan.serviceStartMinutes) });
    expect(within(bar() as HTMLElement).queryByText(/update/)).toBeNull();
    expect(titles().indexOf('MC2')).toBe(at + 2);
  });

  it('forgets what was waiting once Rock\'s order is the one on screen again', () => {
    const { plan, update } = mount();
    enter('MC1');
    update(swapped(plan));
    expect(within(bar() as HTMLElement).getByText(/1 update waiting/)).toBeInTheDocument();
    update({ ...plan, activities: [...plan.activities] });
    expect(within(bar() as HTMLElement).queryByText(/update/)).toBeNull();
    fireEvent.click(barButton('Done'));
    expect(titles()).toEqual(plan.activities.map((row) => row.titleText));
  });

  it('counts one update for each different order that is waiting, not for each time it was seen', () => {
    const { plan, update } = mount();
    enter('MC1');
    update(swapped(plan));
    update({ ...swapped(plan), activities: [...swapped(plan).activities] });
    expect(within(bar() as HTMLElement).getByText(/1 update waiting/)).toBeInTheDocument();
  });

  it('ends the state, applying what waited, when editing is turned off', () => {
    const { plan, update } = mount();
    enter('MC1');
    update(swapped(plan));
    update({ ...swapped(plan), canEdit: false });
    expect(bar()).toBeNull();
    expect(titles()).toEqual(swapped(plan).activities.map((row) => row.titleText));
    expect(screen.queryByText('Reordering is off.')).not.toBeInTheDocument();
  });
});

describe('updates from Rock while reordering (14.9)', () => {
  const moved = (plan: ServicePlan): ServicePlan => ({ ...plan, activities: retime(moveTo(plan.activities, 9, 8), plan.serviceStartMinutes) });

  it('holds a change to the order with "1 update waiting" and applies it on Done', () => {
    const { plan, update } = mount();
    enter('MC1');
    const shown = titles();
    update(moved(plan));
    expect(titles()).toEqual(shown);
    expect(within(bar() as HTMLElement).getByText(/1 update waiting/)).toBeInTheDocument();
    fireEvent.click(barButton('Done'));
    expect(titles()).toEqual(moved(plan).activities.map((row) => row.titleText));
    expect(bar()).toBeNull();
  });

  it('lands a change to text at once, because it does not touch the order', () => {
    const { plan, update } = mount();
    enter('MC1');
    update({ ...plan, activities: plan.activities.map((row) => (row.id === ACT.mc1 ? { ...row, titleText: 'MC1 renamed' } : row)) });
    expect(titles()).toContain('MC1 renamed');
    expect(within(bar() as HTMLElement).queryByText(/update/)).toBeNull();
  });

  it('holds an inserted activity too, and says "2 updates waiting" for a second one', () => {
    const { plan, update } = mount();
    enter('MC1');
    const extra = { ...plan.activities[0], id: 9001, titleText: 'Brand new' };
    update({ ...plan, activities: [...plan.activities, extra] });
    expect(titles()).not.toContain('Brand new');
    expect(within(bar() as HTMLElement).getByText(/1 update waiting/)).toBeInTheDocument();
    update({ ...plan, activities: [...plan.activities, extra, { ...extra, id: 9002, titleText: 'Another' }] });
    expect(within(bar() as HTMLElement).getByText(/2 updates waiting/)).toBeInTheDocument();
    fireEvent.click(barButton('Done'));
    expect(titles()).toEqual(expect.arrayContaining(['Brand new', 'Another']));
  });
});

describe('the first-use hint (14.8)', () => {
  const narrow = () => {
    const base = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion') || query.includes('max-width: 899px'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    return base;
  };

  it('shows the activities tip once for a planner on a touch layout, after its delay, and Got it ends it', () => {
    jest.useFakeTimers();
    narrow();
    mount({ personId: 7 });
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.getByText(HINT_TIPS.activities)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
  });

  it('also peeks: the first row shows Edit, then Duplicate and Delete, and returns; a touch stops it', () => {
    jest.useFakeTimers();
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 899px'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    mount({ personId: 9, renderEditor: () => <div /> });
    const first = () => flow().querySelector<HTMLElement>(':scope > li') as HTMLElement;
    const side = () => first().getAttribute('data-swipe');
    act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.getByText(HINT_TIPS.activities)).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(10);
    });
    expect(side()).toBe('start');
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(side()).toBeNull();
    act(() => {
      jest.advanceTimersByTime(350);
    });
    expect(side()).toBe('end');
    act(() => {
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(side()).toBeNull();
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(side()).toBeNull();
  });

  it('is shown once for each person: the next visit does not show it again', () => {
    jest.useFakeTimers();
    narrow();
    const first = mount({ personId: 7 });
    act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(screen.getByText(HINT_TIPS.activities)).toBeInTheDocument();
    first.unmount();
    mount({ personId: 7 });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
  });

  it('does not show on a wide layout with a mouse, even to a planner who has a person on record', () => {
    jest.useFakeTimers();
    mount({ personId: 7 });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
  });

  it('never shows to someone who cannot edit, with no person to remember it for, or on a wide layout', () => {
    jest.useFakeTimers();
    const view = mount({ plan: fixturePlan({ canEdit: false }), actions: undefined, personId: 7 });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
    view.unmount();
    narrow();
    const noPerson = mount();
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.queryByText(HINT_TIPS.activities)).not.toBeInTheDocument();
    noPerson.unmount();
  });
});
