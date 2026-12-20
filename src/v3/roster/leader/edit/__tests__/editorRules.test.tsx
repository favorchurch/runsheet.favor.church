/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../../../fixtureData';
import { RosterScreen } from '../../../RosterScreen';
import { fixtureScope, personIdOf, PRODUCTION } from '../../fixtureData';
import { useLeaderEditing } from '../../LeaderWorkspace';
import type { LeaderEditTarget, LeaderInitial } from '../../types';
import { cellTarget, dayTarget, DAY, dutyTarget, occurrenceAt, renderEditor, sampleGrid } from '../__fixtures__/harness';
import { destinationsFor, placeOf } from '../editModel';
import { LeaderEditor } from '../LeaderEditor';
import { createFixtureStore } from '../fixtureServices';

const settle = () => act(async () => undefined);

// Issue 358: the Roster tab lives in the address, so every test starts on a plain /roster.
beforeEach(() => window.history.replaceState(null, '', '/roster'));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
const idOf = (call: unknown[]) => (call[0] as { clientRequestId: string }).clientRequestId;
const occupantId = (t: LeaderEditTarget) => (t.kind === 'duty' ? t.occupant.attendanceId : -1);
const optionsOf = () => Array.from((screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement).options);
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const UNSENT = {
  ok: false,
  kind: 'confirmation-not-sent',
  reason: 'failed',
  call: 'POST /Attendances/SendConfirmation',
  error: 'The assignment was saved, but Rock did not confirm it sent the confirmation request. Use Resend to ask them again.',
  saved: { action: 'assign', attendanceId: 4242, personId: 107, status: 'needs-response' },
} as const;

describe('Move destinations', () => {
  const nine = occurrenceAt(sampleGrid(), '09:00');
  const screens = placeOf(sampleGrid().positions.find((p) => p.name === 'Screens')!, nine);
  const tess = personIdOf(3);

  it('the cell a declined person is leaving is left out by the move itself, not by what they hold', () => {
    const grid = sampleGrid();
    const where = (list: ReturnType<typeof destinationsFor>) =>
      list.some((d) => d.place.locationId === screens.locationId && d.place.scheduleId === screens.scheduleId);
    expect(where(destinationsFor(grid, DAY, tess))).toBe(true);
    expect(where(destinationsFor(grid, DAY, tess, { except: screens }))).toBe(false);
    // Holding is its own reason: Bea holds Director, and the move is from elsewhere.
    const director = placeOf(grid.positions.find((p) => p.name === 'Director')!, nine);
    expect(where(destinationsFor(grid, DAY, personIdOf(0)))).toBe(true);
    expect(
      destinationsFor(grid, DAY, personIdOf(0), { except: screens }).some(
        (d) => d.place.locationId === director.locationId && d.place.scheduleId === director.scheduleId,
      ),
    ).toBe(false);
  });

  it('keeps open cells in grid order, then occupied cells in grid order', () => {
    const grid = sampleGrid();
    const found = destinationsFor(grid, DAY, null, { onlyScheduleId: nine.scheduleId });
    const order = grid.positions.map((p) => p.locationId);
    const ids = (list: typeof found) => list.map((d) => d.place.locationId);
    const open = found.filter((d) => d.assigned === 0);
    const taken = found.filter((d) => d.assigned > 0);
    expect(open.length).toBeGreaterThan(1);
    expect(taken.length).toBeGreaterThan(1);
    expect(ids(found)).toEqual([...ids(open), ...ids(taken)]);
    expect(ids(open)).toEqual(order.filter((id) => ids(open).includes(id)));
    expect(ids(taken)).toEqual(order.filter((id) => ids(taken).includes(id)));
  });

  it('does not offer a declined person the cell they are leaving in the Move list', async () => {
    renderEditor(dutyTarget('Screens', 'Tess'));
    await settle();
    await click('Move');
    expect(optionsOf().some((o) => o.textContent?.startsWith('Screens · 9AM'))).toBe(false);
    expect(optionsOf().some((o) => o.textContent?.startsWith('Screens · 11:30AM'))).toBe(true);
  });

  it('moves to exactly the cell chosen, and the roster then shows only that person moved', async () => {
    const target = dutyTarget('Camera 1', 'Jun');
    const { spies, services } = renderEditor(target);
    await settle();
    await click('Move');
    // A different position at a different time, already holding someone: both ids differ from where Jun is.
    const chosen = optionsOf().find((o) => o.textContent === 'Camera 2 · 11:30AM · 1 assigned');
    expect(chosen).toBeDefined();
    fireEvent.change(screen.getByRole('combobox', { name: 'Position' }), { target: { value: chosen?.value } });
    await click('Continue');
    expect(screen.getByText('Move to Camera 2 · Sunday AM 11:30AM? Only Jun Dela Cruz will move.')).toBeInTheDocument();
    // Jun already holds another position at 11:30, so the override gate asks first.
    expect(screen.getByRole('alert')).toHaveTextContent(/^Conflict · .* at 11:30AM\./);
    await click('Move anyway');
    expect(spies.move).toHaveBeenCalledWith({
      clientRequestId: expect.any(String),
      groupId: 1,
      attendanceId: occupantId(target),
      date: DAY,
      toLocationId: 102,
      toScheduleId: 12,
      overrideConflicts: true,
    });
    const read = await services.grid({ groupId: 1, from: DAY, to: DAY });
    const at = (time: string, location: number) =>
      read.ok
        ? occurrenceAt(read.data, time)
            .cells.find((c) => c.locationId === location)
            ?.occupants.map((o) => o.name)
        : undefined;
    expect(at('09:00', 101)).toEqual(['Carlo Mendoza']);
    // Whoever was there stays; Jun is added.
    expect(at('11:30', 102)).toEqual(['Tess Navarro-Villaseñor', 'Jun Dela Cruz']);
  });
});

describe('retrying', () => {
  it('after a lost answer asks again under the same id, and tells the leader the change may have been saved', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockRejectedValueOnce(new Error('network')).mockImplementation(store.services.assign);
    renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    expect(screen.getByRole('alert')).toHaveTextContent('may have been saved');
    await click('Try again');
    expect(assign).toHaveBeenCalledTimes(2);
    expect(idOf(assign.mock.calls[1])).toBe(idOf(assign.mock.calls[0]));
  });

  it('after a lost answer reads the roster again when the leader closes instead', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockRejectedValue(new Error('network'));
    const { onDone } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    const [, close] = screen.getAllByRole('button', { name: 'Close' });
    fireEvent.click(close);
    expect(onDone).toHaveBeenCalledWith({ reload: true });
  });

  it.each([
    ['write-failed', 'Rock did not accept the change. Nothing changed.'],
    ['read-failed', 'Could not read from Rock, so nothing was changed. Try again.'],
  ] as const)('after %s asks again under the same id and leaves the roster alone when closed', async (kind, error) => {
    const store = createFixtureStore();
    const assign = jest.fn().mockResolvedValueOnce({ ok: false, kind, error }).mockImplementation(store.services.assign);
    const { onDone } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    await click('Try again');
    expect(idOf(assign.mock.calls[1])).toBe(idOf(assign.mock.calls[0]));
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ reload: true, message: expect.any(String) }));
  });

  it('keeps the override, and the same id, when "Assign anyway" is refused and tried again', async () => {
    const store = createFixtureStore({ refuseFirstWrite: true });
    const { spies } = renderEditor(cellTarget('Screens'), { services: store.services });
    await settle();
    await click('Paolo Reyes Conflict · Kids check-in at 9AM');
    await click('Assign anyway');
    await click('Try again');
    expect(spies.assign).toHaveBeenCalledTimes(2);
    expect(spies.assign.mock.calls[1][0]).toMatchObject({ overrideConflicts: true });
    expect(idOf(spies.assign.mock.calls[1])).toBe(idOf(spies.assign.mock.calls[0]));
  });

  it('sends exact ids for resend and mark accepted', async () => {
    const target = dutyTarget('Camera 1', 'Jun');
    const first = renderEditor(target);
    await settle();
    await click('Resend confirmation');
    await click('Resend');
    expect(first.spies.resend).toHaveBeenCalledWith({ clientRequestId: expect.any(String), groupId: 1, attendanceId: occupantId(target) });
    first.unmount();
    const second = renderEditor(target);
    await settle();
    await click('Mark accepted');
    await click('Mark accepted');
    expect(second.spies.markAccepted).toHaveBeenCalledWith({
      clientRequestId: expect.any(String),
      groupId: 1,
      attendanceId: occupantId(target),
    });
  });
});

describe('an unsent confirmation', () => {
  async function toUnsent(services = createFixtureStore().services) {
    const assign = jest.fn().mockResolvedValue(UNSENT);
    const view = renderEditor(cellTarget('Camera 2'), { services: { ...services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    return { ...view, assign };
  }

  it('is resent under a new id, never the id the assignment was saved under', async () => {
    const { spies, assign } = await toUnsent();
    spies.resend.mockResolvedValueOnce({
      ok: true,
      replayed: false,
      data: { action: 'resend', attendanceId: 4242, status: 'needs-response', confirmation: 'sent' },
    });
    await click('Resend confirmation');
    expect(idOf(spies.resend.mock.calls[0])).not.toBe(idOf(assign.mock.calls[0]));
  });

  it('reads the roster again on Close and on Escape, because the assignment was saved', async () => {
    const closed = await toUnsent();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]);
    expect(closed.onDone).toHaveBeenLastCalledWith({ reload: true });
    closed.unmount();
    const escaped = await toUnsent();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(escaped.onDone).toHaveBeenLastCalledWith({ reload: true });
  });

  it('still reads the roster again when the resend then fails and the leader closes', async () => {
    const { spies, onDone } = await toUnsent();
    spies.resend.mockResolvedValueOnce({
      ok: false,
      kind: 'read-failed',
      error: 'Could not read from Rock, so nothing was changed. Try again.',
    });
    await click('Resend confirmation');
    expect(screen.getByRole('dialog', { name: 'Couldn’t reach Rock' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]);
    expect(onDone).toHaveBeenCalledWith({ reload: true });
  });
});

describe('availability at the review', () => {
  it('blocks a blackout found for the chosen date, with no way to confirm', async () => {
    const { spies } = renderEditor(dayTarget(2, 'Hannah Lim'));
    await settle();
    await click('Sunday AM · 9AM');
    await click('Continue');
    expect(screen.getByRole('alert')).toHaveTextContent('Unavailable · Blackout on 20 Dec. They cannot be assigned on this date.');
    expect(screen.queryByRole('button', { name: /^Assign/ })).not.toBeInTheDocument();
    expect(spies.assign).not.toHaveBeenCalled();
  });

  it('holds the confirm button while availability is being checked', async () => {
    const store = createFixtureStore();
    const late = deferred<Awaited<ReturnType<typeof store.services.people>>>();
    const people = jest.fn().mockReturnValue(late.promise);
    const target = dutyTarget('Camera 1', 'Jun');
    const { spies } = renderEditor(target, { services: { ...store.services, people } });
    await settle();
    await click('Move');
    await click('Continue');
    expect(screen.getByText('Checking availability…')).toBeInTheDocument();
    const confirm = button('Move');
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    await settle();
    expect(spies.move).not.toHaveBeenCalled();
    await act(async () =>
      late.resolve(await store.services.people({ groupId: 1, locationId: 101, scheduleId: 11, date: DAY, query: 'Jun Dela Cruz' })),
    );
    expect(button('Move')).toBeEnabled();
  });
});

describe('offline', () => {
  const editor = (props: { online: boolean }, view: ReturnType<typeof renderEditor>, target: LeaderEditTarget) => (
    <LeaderEditor
      target={target}
      context={{ origin: null, reload: view.reload }}
      services={view.services}
      onDone={view.onDone}
      {...props}
    />
  );

  it('stops Try again once the connection is gone', async () => {
    const target = cellTarget('Camera 2');
    const store = createFixtureStore({ refuseFirstWrite: true });
    const view = renderEditor(target, { services: store.services });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    view.rerender(editor({ online: false }, view, target));
    expect(button('Try again')).toBeDisabled();
    fireEvent.click(button('Try again'));
    await settle();
    expect(view.spies.assign).toHaveBeenCalledTimes(1);
  });

  it('stops Resend confirmation once the connection is gone', async () => {
    const target = cellTarget('Camera 2');
    const store = createFixtureStore();
    const assign = jest.fn().mockResolvedValue(UNSENT);
    const view = renderEditor(target, { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    view.rerender(editor({ online: false }, view, target));
    expect(button('Resend confirmation')).toBeDisabled();
    expect(view.spies.resend).not.toHaveBeenCalled();
  });

  it('is what useLeaderEditing hands the editor when it is pinned offline', async () => {
    const store = createFixtureStore();
    const assign = jest.spyOn(store.services, 'assign');
    const grid = sampleGrid();
    const nine = occurrenceAt(grid, '09:00');
    const place = grid.positions.find((p) => p.name === 'Camera 2')!;
    function Pinned() {
      const editing = useLeaderEditing({
        services: store.services,
        online: false,
        initial: {
          target: cellTarget('Camera 2'),
          step: {
            kind: 'review',
            id: 'fixture-offline',
            availability: { warnings: [], blocked: null },
            change: { action: 'assign', person: { personId: 107, name: 'Migs Fernandez' }, to: placeOf(place, nine), others: 0 },
          },
        },
      });
      return <>{editing.sheet}</>;
    }
    render(<Pinned />);
    await settle();
    expect(button('Assign')).toBeDisabled();
    fireEvent.click(button('Assign'));
    await settle();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('leaving', () => {
  it('closes on a click outside the dialog, but not while a change is being saved', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockImplementation(() => new Promise(() => undefined));
    const { container, onDone } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    fireEvent.click(container.querySelector('.v3-le-frame') as Element);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('closes on a click outside the dialog when nothing is being saved', async () => {
    const { container, onDone } = renderEditor(cellTarget('Camera 2'));
    await settle();
    fireEvent.click(container.querySelector('.v3-le-frame') as Element);
    expect(onDone).toHaveBeenCalledWith({ reload: false });
  });

  it('ignores Escape while saving even when the sheet’s own guard is all that stands', async () => {
    const store = createFixtureStore();
    const gate = deferred<never>();
    const assign = jest.fn().mockReturnValue(gate.promise);
    const { onDone } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('the time step', () => {
  it('disables a service with no positions and says so when none has any', async () => {
    const target = dayTarget(0, 'Bea Villanueva');
    if (target.kind !== 'member-day') throw new Error('expected a day target');
    const [first, ...rest] = target.occurrences;
    const view = renderEditor({ ...target, occurrences: [{ ...first, cells: [] }, ...rest] });
    await settle();
    expect(button('Sunday AM · 9AM')).toBeDisabled();
    expect(button('Sunday AM · 11:30AM')).toBeEnabled();
    view.unmount();
    renderEditor({ ...target, occurrences: target.occurrences.map((o) => ({ ...o, cells: [] })) });
    await settle();
    expect(screen.getByText('No positions are rostered on this day.')).toBeInTheDocument();
  });
});

describe('the people list while a search is still being read', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('makes no claim about an empty team or no matches until Rock has answered for what is typed now', async () => {
    const store = createFixtureStore();
    const late = deferred<Awaited<ReturnType<typeof store.services.people>>>();
    const people = jest
      .fn()
      .mockImplementation((input) => (input.query === '' && people.mock.calls.length > 2 ? late.promise : store.services.people(input)));
    renderEditor(cellTarget('Camera 2'), { services: { ...store.services, people } });
    await settle();
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'xyz' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.getByText('No matches. Try another name.')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: '' } });
    await settle();
    expect(screen.queryByText('No matches. Try another name.')).not.toBeInTheDocument();
    expect(screen.queryByText('This team has no one else to list.')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading people' })).toBeInTheDocument();
  });
});

describe('focus when the opening control is replaced after the editor has gone', () => {
  const NAME = 'Edit Camera 2, Sun 20 Dec, Sunday AM 9AM';

  it('waits for the new control and focuses it, even though the old one was still on screen when the editor closed', async () => {
    const origin = document.createElement('button');
    origin.setAttribute('aria-label', `${NAME}, Open`);
    document.body.append(origin);
    let unmountEditor = () => {};
    const view = renderEditor(cellTarget('Camera 2'), { context: { origin, reload: jest.fn() }, onDone: () => unmountEditor() });
    // The editor goes first; Rock's answer replaces the cell afterwards.
    unmountEditor = view.unmount;
    await settle();
    await click('Migs Fernandez');
    await click('Assign');
    expect(origin).toBeInTheDocument();
    origin.remove();
    const next = document.createElement('button');
    next.setAttribute('aria-label', `${NAME}, Migs Fernandez, Pending`);
    document.body.append(next);
    await waitFor(() => expect(next).toHaveFocus());
    next.remove();
  });
});

describe('focus after the roster is read again', () => {
  const DATA = { state: 'ready', assignments: volunteerAssignments() } as const;
  const SCOPE = { ok: true, data: fixtureScope([PRODUCTION]) } as const;

  function Screen({ store, initial }: { store: ReturnType<typeof createFixtureStore>; initial: LeaderInitial }) {
    const editing = useLeaderEditing({ services: store.services });
    const loaders = useMemo(() => ({ grid: store.services.grid, people: store.services.people }), [store]);
    const start = useMemo(() => initial, [initial]);
    return (
      <>
        <RosterScreen
          today={FIXTURE_TODAY}
          data={DATA}
          respond={fixtureRespond}
          leader={{ scope: SCOPE, loaders, onEdit: editing.onEdit, homeCampus: 'MNL', initial: start }}
        />
        {editing.sheet}
      </>
    );
  }

  function slow(initial: LeaderInitial) {
    const store = createFixtureStore();
    const read = store.services.grid;
    const grid = jest.spyOn(store.services, 'grid');
    render(<Screen store={store} initial={initial} />);
    return { grid, read };
  }

  it('returns to a member’s Assign on that date', async () => {
    const { grid, read } = slow({ view: 'member', personId: personIdOf(6) });
    await settle();
    const origin = await screen.findByRole('button', { name: 'Assign Migs Fernandez on Sun 20 Dec' });
    grid.mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return read(input);
    });
    origin.focus();
    fireEvent.click(origin);
    await settle();
    await click('Sunday AM · 11:30AM');
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await settle();
    fireEvent.click(button(/^Assign( anyway)?$/));
    await settle();
    expect(origin).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assign Migs Fernandez on Sun 20 Dec' })).toHaveFocus());
  });

  it('falls back to that person’s Assign on the date when their duty is gone after a removal', async () => {
    const { grid, read } = slow({ view: 'member', personId: personIdOf(1) });
    await settle();
    const day = await screen.findByRole('group', { name: 'Sun 20 Dec' });
    const duty = within(day).getByRole('button', { name: /^Camera 1, Sunday AM 9AM, Pending\. Manage Jun Dela Cruz$/ });
    grid.mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return read(input);
    });
    duty.focus();
    fireEvent.click(duty);
    await settle();
    await click('Remove');
    await click('Remove');
    expect(duty).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assign Jun Dela Cruz on Sun 20 Dec' })).toHaveFocus());
  });
});
