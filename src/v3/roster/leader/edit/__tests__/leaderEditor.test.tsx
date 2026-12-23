/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { CLIENT_REQUEST_ID } from '@/lib/v3/roster/leader/write/writeRules';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import { cellTarget, dayTarget, DAY, dutyTarget, MIGS, renderEditor, sampleGrid } from '../__fixtures__/harness';
import { createFixtureStore } from '../fixtureServices';
import { personIdOf, PRODUCTION } from '../../fixtureData';

// The sheet's own history step is covered in historyStep.test.ts.
jest.mock('../historyStep', () => ({ sheetClosed: () => undefined }));

const settle = () => act(async () => undefined);
const button = (name: string) => screen.getByRole('button', { name });
const click = async (name: string) => {
  fireEvent.click(button(name));
  await settle();
};
const results = () => screen.getByRole('dialog').querySelector('.v3-le-results') as HTMLElement;
const idOf = (call: jest.Mock['mock']['calls'][number]) => (call[0] as { clientRequestId: string }).clientRequestId;

/** Camera 1 at 9:00 holds Jun (pending) and Carlo (accepted) on 20 December. */
const CAMERA_1 = { locationId: 101, scheduleId: 11 };

describe('picking someone for a cell', () => {
  it('lists who is already in the cell above the search and keeps them out of the results', async () => {
    renderEditor(cellTarget('Camera 1'));
    await settle();
    const dialog = screen.getByRole('dialog', { name: 'Add another person' });
    const assigned = within(dialog).getByRole('region', {
      name: 'Already assigned',
    });
    expect(within(assigned).getByRole('button', { name: /Jun Dela Cruz/ })).toBeInTheDocument();
    expect(within(assigned).getByRole('button', { name: /Carlo Mendoza/ })).toBeInTheDocument();
    // Above the search box in the page order...
    const search = within(dialog).getByRole('searchbox', {
      name: 'Team member or guest',
    });
    expect(assigned.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // ...and never offered again below it.
    expect(within(results()).queryByText('Jun Dela Cruz')).not.toBeInTheDocument();
    expect(within(results()).getByText('Migs Fernandez')).toBeInTheDocument();
  });

  it('adds to an occupied cell on the tap itself, with no "Assign?" step, without touching anyone in it', async () => {
    const { spies, onDone, saves } = renderEditor(cellTarget('Camera 1'));
    await settle();
    await click('Migs Fernandez');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(spies.assign).toHaveBeenCalledTimes(1);
    expect(spies.assign).toHaveBeenCalledWith({
      clientRequestId: expect.stringMatching(CLIENT_REQUEST_ID),
      groupId: PRODUCTION.groupId,
      ...CAMERA_1,
      date: DAY,
      personId: MIGS.personId,
    });
    // Nobody else is written to.
    expect(spies.remove).not.toHaveBeenCalled();
    expect(spies.move).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(saves.getSnapshot().saved?.text).toBe('Migs Fernandez added. Pending until they respond.');
  });

  it('shows a blackout muted with its reason and will not select it', async () => {
    renderEditor(cellTarget('Camera 2'));
    await settle();
    const row = within(results()).getByRole('button', { name: /Hannah Lim/ });
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent('Unavailable · Blackout on 20 Dec');
    fireEvent.click(row);
    await settle();
    expect(screen.getByRole('dialog', { name: 'Assign someone' })).toBeInTheDocument();
  });

  it('lists team members first, then asks for a name to find a guest', async () => {
    renderEditor(cellTarget('Camera 2'));
    await settle();
    expect(within(results()).getByRole('region', { name: 'Team members' })).toBeInTheDocument();
    expect(within(results()).queryByRole('region', { name: 'Guests in Rock' })).not.toBeInTheDocument();
    expect(within(results()).getByText('Search by name to find a guest in Rock.')).toBeInTheDocument();
  });

  describe('searching', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const type = async (text: string) => {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Team member or guest' }), { target: { value: text } });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
    };

    it('finds a guest in Rock after the team, and says so when nobody matches', async () => {
      const { spies } = renderEditor(cellTarget('Camera 2'));
      await settle();
      await type('nico');
      expect(spies.people).toHaveBeenLastCalledWith(
        expect.objectContaining({
          query: 'nico',
          locationId: 102,
          scheduleId: 11,
          date: DAY,
        }),
      );
      const guests = within(results()).getByRole('region', {
        name: 'Guests in Rock',
      });
      expect(within(guests).getByText('Nico Solis')).toBeInTheDocument();
      await type('xyz');
      expect(within(results()).getByText('No matches. Try another name.')).toBeInTheDocument();
    });

    it('waits for a pause in typing before asking Rock', async () => {
      const { spies } = renderEditor(cellTarget('Camera 2'));
      await settle();
      spies.people.mockClear();
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'ni' },
      });
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'nic' },
      });
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(spies.people).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(spies.people).toHaveBeenCalledTimes(1);
      expect(spies.people).toHaveBeenCalledWith(expect.objectContaining({ query: 'nic' }));
    });
  });

  describe('after the search is cleared', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('does not ask again for what was typed before', async () => {
      const { spies } = renderEditor(cellTarget('Camera 2'));
      await settle();
      const box = screen.getByRole('searchbox');
      fireEvent.change(box, { target: { value: 'nico' } });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      fireEvent.change(box, { target: { value: '' } });
      await settle();
      spies.people.mockClear();
      fireEvent.change(box, { target: { value: 'x' } });
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(spies.people.mock.calls.map((c) => c[0].query)).not.toContain('nico');
    });
  });

  it('keeps the dialog and offers Try again when the people read fails', async () => {
    const store = createFixtureStore();
    const people = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, kind: 'read-failed', error: 'x' })
      .mockImplementation(store.services.people);
    renderEditor(cellTarget('Camera 2'), {
      services: { ...store.services, people },
    });
    await settle();
    expect(screen.getByText('Couldn’t load people.')).toBeInTheDocument();
    await click('Try again');
    expect(within(results()).getByText('Migs Fernandez')).toBeInTheDocument();
  });

  it('says when Rock refused the read instead of showing an empty list', async () => {
    const store = createFixtureStore();
    const people = jest.fn().mockResolvedValue({
      ok: false,
      kind: 'refused',
      call: 'GET /PersonScheduleExclusions',
      status: 403,
      error: 'x',
    });
    renderEditor(cellTarget('Camera 2'), {
      services: { ...store.services, people },
    });
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Rock didn’t allow this search');
    expect(within(results()).queryByText('Migs Fernandez')).not.toBeInTheDocument();
  });
});

describe('the override gate', () => {
  it('asks for an explicit override before assigning someone with a conflict', async () => {
    const { spies } = renderEditor(cellTarget('Screens'));
    await settle();
    expect(within(results()).getByText('Conflict · Kids check-in at 9AM')).toBeInTheDocument();
    await click('Paolo Reyes Conflict · Kids check-in at 9AM');
    expect(screen.getByRole('alert')).toHaveTextContent('Conflict · Kids check-in at 9AM. Check with them before continuing.');
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(spies.assign).not.toHaveBeenCalled();
    await click('Assign anyway');
    expect(spies.assign).toHaveBeenCalledWith(
      expect.objectContaining({
        personId: personIdOf(4),
        overrideConflicts: true,
      }),
    );
  });

  it('sends no override for someone with no conflict', async () => {
    const { spies } = renderEditor(cellTarget('Camera 2'));
    await settle();
    await click('Migs Fernandez');
    expect(spies.assign.mock.calls[0][0]).not.toHaveProperty('overrideConflicts');
  });

  it('offers "Assign anyway" under a new id when Rock finds a conflict the picker did not', async () => {
    const store = createFixtureStore();
    const conflict: LeaderWriteFailure = {
      ok: false,
      kind: 'conflict',
      error: 'x',
      conflicts: [
        {
          attendanceId: 5,
          sameService: true,
          sameTeam: false,
          team: 'Welcome',
          role: 'Main doors',
          service: 'Sunday AM',
          campus: 'MNL',
          date: DAY,
          startTime: '09:00',
          endTime: null,
          status: 'confirmed',
        },
      ],
    };
    const assign = jest.fn().mockResolvedValueOnce(conflict).mockImplementation(store.services.assign);
    renderEditor(cellTarget('Camera 2'), {
      services: { ...store.services, assign },
    });
    await settle();
    await click('Migs Fernandez');
    expect(screen.getByRole('alert')).toHaveTextContent('Not added');
    expect(screen.getByRole('alert')).toHaveTextContent('Conflict · Welcome · Main doors at 9AM');
    await click('Assign anyway');
    expect(assign).toHaveBeenCalledTimes(2);
    expect(assign.mock.calls[1][0]).toMatchObject({ overrideConflicts: true });
    expect(idOf(assign.mock.calls[1])).not.toBe(idOf(assign.mock.calls[0]));
  });

  it('lists a blackout Rock reports at the write, with no way to send it again', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockResolvedValue({
      ok: false,
      kind: 'blackout',
      reason: 'Family trip',
      error: 'That person is unavailable: Family trip.',
    });
    renderEditor(cellTarget('Camera 2'), {
      services: { ...store.services, assign },
    });
    await settle();
    await click('Migs Fernandez');
    expect(screen.getByRole('alert')).toHaveTextContent('That person is unavailable: Family trip.');
    expect(screen.queryByRole('button', { name: /Try again|Assign/ })).not.toBeInTheDocument();
  });
});

describe('saving', () => {
  it('closes at once with the change still on its way, and sends a double tap once', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockImplementation(() => new Promise(() => undefined));
    const { onDone, saves } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    const row = button('Migs Fernandez');
    // Both taps land before React re-renders.
    act(() => {
      fireEvent.click(row);
      fireEvent.click(row);
    });
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(saves.getSnapshot().items).toEqual([expect.objectContaining({ phase: 'sending' })]);
    // Nothing is said to be saved before Rock answers.
    expect(saves.getSnapshot().saved).toBeNull();
  });

  it('retries a failed write under the same id', async () => {
    const { spies } = renderEditor(cellTarget('Camera 2'));
    spies.assign.mockResolvedValueOnce({ ok: false, kind: 'write-failed', error: 'Rock did not accept the change. Nothing changed.' });
    await settle();
    await click('Migs Fernandez');
    await click('Try again');
    expect(spies.assign).toHaveBeenCalledTimes(2);
    expect(idOf(spies.assign.mock.calls[1] as never)).toBe(idOf(spies.assign.mock.calls[0] as never));
  });

  it('lists a refusal by person, position and time, keeps Rock’s call off screen, and offers only Dismiss', async () => {
    const store = createFixtureStore({ refuseFirstWrite: true });
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { spies } = renderEditor(cellTarget('Camera 2'), { services: store.services });
    await settle();
    await click('Migs Fernandez');
    // The call and status stay in the logs, off the screen.
    expect(logged).toHaveBeenCalledWith('[v3-roster-leader] refused', 'POST /Attendances', 403, expect.any(String));
    logged.mockRestore();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Migs Fernandez · Camera 2 · Sun 20 Dec · Sunday AM 9AM');
    expect(alert).toHaveTextContent('Rock doesn’t allow this change, so nothing changed. Message the app’s admin.');
    expect(alert).not.toHaveTextContent(/POST|GET|\/Attendances/);
    expect(within(alert).getAllByRole('button').map((b) => b.textContent)).toEqual(['Dismiss']);
    await click('Dismiss');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(spies.assign).toHaveBeenCalledTimes(1);
  });

  it('reads the date again when a change may have applied, and shows what Rock holds', async () => {
    const store = createFixtureStore();
    const assign = jest.fn().mockImplementation(async (input) => {
      // Rock took it, and the read-back that should confirm it failed.
      await store.services.assign(input);
      return { ok: false, kind: 'unconfirmed', error: 'Could not confirm the change with Rock.' };
    });
    const { spies, saves } = renderEditor(cellTarget('Camera 2'), { services: { ...store.services, assign } });
    await settle();
    await click('Migs Fernandez');
    expect(spies.grid).toHaveBeenCalledWith({ groupId: 1, from: DAY, to: DAY });
    expect(saves.opsFor(1, 0)).toEqual([expect.objectContaining({ op: 'date', date: DAY })]);
    // It is there, but Rock may not have asked them.
    expect(screen.getByRole('alert')).toHaveTextContent('may not have asked them to confirm');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(button('Resend confirmation')).toBeInTheDocument();
  });

  it('writes nothing offline and says why', async () => {
    const { spies } = renderEditor(cellTarget('Camera 2'), { online: false });
    await settle();
    await click('Migs Fernandez');
    const confirm = button('Assign');
    expect(confirm).toBeDisabled();
    expect(screen.getByText(/You are offline/)).toBeInTheDocument();
    fireEvent.click(confirm);
    await settle();
    expect(spies.assign).not.toHaveBeenCalled();
  });
});

describe('leaving without a change', () => {
  it('changes nothing on Escape', async () => {
    const { spies, onDone } = renderEditor(cellTarget('Screens'));
    await settle();
    await click('Paolo Reyes Conflict · Kids check-in at 9AM');
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(onDone).toHaveBeenCalledTimes(1);
    for (const write of [spies.assign, spies.move, spies.remove, spies.resend, spies.markAccepted]) expect(write).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'Close'])('changes nothing on %s', async (name) => {
    const { spies, onDone } = renderEditor(cellTarget('Screens'));
    await settle();
    await click('Paolo Reyes Conflict · Kids check-in at 9AM');
    await click(name);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(spies.assign).not.toHaveBeenCalled();
  });

  it('keeps Tab inside the dialog', async () => {
    renderEditor(cellTarget('Camera 2'));
    await settle();
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    close.focus();
    fireEvent.keyDown(document.activeElement as Element, {
      key: 'Tab',
      shiftKey: true,
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    const tabbable = dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input');
    tabbable[tabbable.length - 1].focus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
  });

  it('moves focus to each step’s title', async () => {
    renderEditor(cellTarget('Camera 1'));
    await settle();
    expect(screen.getByRole('heading', { name: 'Add another person' })).toHaveFocus();
    await click(/Jun Dela Cruz/ as never);
    expect(screen.getByRole('heading', { name: 'Jun Dela Cruz' })).toHaveFocus();
  });
});

describe('an assignee’s actions', () => {
  const actionsOf = () =>
    within(screen.getByRole('dialog'))
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((t) => t !== null);

  it('offers resend, mark accepted, move and remove for a pending person', async () => {
    renderEditor(dutyTarget('Camera 1', 'Jun'));
    await settle();
    expect(screen.getByRole('dialog', { name: 'Jun Dela Cruz' })).toBeInTheDocument();
    expect(actionsOf()).toEqual(['', 'Mark accepted', 'Resend confirmation', 'Move', 'Remove']);
  });

  it('offers only move and remove for an accepted person', async () => {
    renderEditor(dutyTarget('Camera 1', 'Carlo'));
    await settle();
    expect(actionsOf()).toEqual(['', 'Move', 'Remove']);
  });

  it('offers mark accepted, move and remove for a declined person', async () => {
    renderEditor(dutyTarget('Screens', 'Tess'));
    await settle();
    expect(actionsOf()).toEqual(['', 'Mark accepted', 'Move', 'Remove']);
  });

  it('opens a current assignee’s actions from the picker without changing anyone else', async () => {
    renderEditor(cellTarget('Camera 1'));
    await settle();
    await click('Carlo Mendoza Accepted');
    expect(screen.getByRole('dialog', { name: 'Carlo Mendoza' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jun Dela Cruz' })).not.toBeInTheDocument();
  });

  it('confirms each action in words before sending it', async () => {
    const { spies } = renderEditor(dutyTarget('Camera 1', 'Jun'));
    await settle();
    await click('Mark accepted');
    expect(screen.getByText('Confirm that they agreed to serve. Rock will show this as accepted.')).toBeInTheDocument();
    expect(spies.markAccepted).not.toHaveBeenCalled();
    await click('Mark accepted');
    expect(spies.markAccepted).toHaveBeenCalledWith({
      clientRequestId: expect.stringMatching(CLIENT_REQUEST_ID),
      groupId: 1,
      attendanceId: expect.any(Number),
    });
  });

  it('resends a confirmation after review', async () => {
    const { spies, saves } = renderEditor(dutyTarget('Camera 1', 'Jun'));
    await settle();
    await click('Resend confirmation');
    expect(screen.getByText('Rock will send another confirmation request.')).toBeInTheDocument();
    await click('Resend');
    expect(spies.resend).toHaveBeenCalledTimes(1);
    expect(saves.getSnapshot().saved?.text).toBe('Confirmation sent');
  });

  it('removes only the person chosen', async () => {
    const target = dutyTarget('Camera 1', 'Jun');
    const { spies } = renderEditor(target);
    await settle();
    await click('Remove');
    expect(screen.getByText('Remove only this person from Camera 1?')).toBeInTheDocument();
    await click('Remove');
    expect(spies.remove).toHaveBeenCalledTimes(1);
    expect(spies.remove).toHaveBeenCalledWith({
      clientRequestId: expect.stringMatching(CLIENT_REQUEST_ID),
      groupId: 1,
      attendanceId: target.kind === 'duty' ? target.occupant.attendanceId : -1,
    });
  });

  it('moves within the same day, open positions first, leaving the place they are now and the ones they hold', async () => {
    const target = dutyTarget('Camera 1', 'Jun');
    const { spies } = renderEditor(target);
    await settle();
    await click('Move');
    expect(spies.grid).toHaveBeenCalledWith({ groupId: 1, from: DAY, to: DAY });
    await settle();
    const select = screen.getByRole('combobox', {
      name: 'Position',
    }) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.textContent ?? '');
    // Open cells lead, then occupied ones in the grid's own order.
    expect(options[0]).toMatch(/· Open$/);
    const firstOccupied = options.findIndex((o) => !/· Open$/.test(o));
    expect(options.slice(firstOccupied).every((o) => !/· Open$/.test(o))).toBe(true);
    // Not where Jun already is.
    expect(options).not.toContain('Camera 1 · 9AM · 2 assigned');
    // Another time in the same position is on offer.
    expect(options.some((o) => o.startsWith('Camera 1 · 11:30AM'))).toBe(true);
    fireEvent.change(select, {
      target: { value: select.querySelector('option')?.value },
    });
    await click('Continue');
    expect(screen.getByRole('dialog', { name: 'Move?' })).toBeInTheDocument();
    expect(screen.getByText(/Only Jun Dela Cruz will move\./)).toBeInTheDocument();
    expect(screen.getByText('Camera 1 · Sun 20 Dec · Sunday AM 9AM')).toBeInTheDocument();
    await click('Move');
    expect(spies.move).toHaveBeenCalledWith({
      clientRequestId: expect.stringMatching(CLIENT_REQUEST_ID),
      groupId: 1,
      attendanceId: target.kind === 'duty' ? target.occupant.attendanceId : -1,
      date: DAY,
      toLocationId: expect.any(Number),
      toScheduleId: expect.any(Number),
    });
  });

  it('words the move review from the option chosen, not from another one', async () => {
    const labels = async () => {
      const { unmount } = renderEditor(dutyTarget('Camera 1', 'Jun'));
      await settle();
      await click('Move');
      await settle();
      const select = screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement;
      const all = Array.from(select.options).map((o) => ({ value: o.value, text: o.textContent ?? '' }));
      unmount();
      return all;
    };
    const options = await labels();
    // Three different times are on offer, so a review that names the wrong one cannot match by luck.
    expect(new Set(options.map((o) => o.text.split(' · ')[1])).size).toBeGreaterThan(1);
    for (const option of [options[0], options[Math.floor(options.length / 2)], options[options.length - 1]]) {
      const [position, time] = option.text.split(' · ');
      const view = renderEditor(dutyTarget('Camera 1', 'Jun'));
      await settle();
      await click('Move');
      await settle();
      fireEvent.change(screen.getByRole('combobox', { name: 'Position' }), { target: { value: option.value } });
      await click('Continue');
      const review = screen.getByText(/^Move to .*\? Only Jun Dela Cruz will move\.$/);
      expect(review.textContent).toMatch(new RegExp(`^Move to ${position} · Sunday (AM|PM) ${time}\\?`));
      expect(screen.getByRole('dialog', { name: 'Move?' })).toBeInTheDocument();
      view.unmount();
    }
  });

  it('says so when the day’s positions cannot be read, and reads them again on Try again', async () => {
    const store = createFixtureStore();
    const grid = jest.fn().mockResolvedValueOnce({ ok: false, kind: 'read-failed', error: 'x' }).mockImplementation(store.services.grid);
    renderEditor(dutyTarget('Camera 1', 'Jun'), {
      services: { ...store.services, grid },
    });
    await settle();
    await click('Move');
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load this day’s positions.');
    await click('Try again');
    expect(screen.getByRole('combobox', { name: 'Position' })).toBeInTheDocument();
  });
});

describe('Member schedule: assign on a date', () => {
  it('asks for the time, then the position with open ones first, and keeps whoever is there', async () => {
    const { spies } = renderEditor(dayTarget(0, 'Bea Villanueva'));
    await settle();
    expect(screen.getByRole('dialog', { name: 'Assign Bea Villanueva' })).toBeInTheDocument();
    const times = within(screen.getByRole('dialog'))
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter(Boolean);
    expect(times).toEqual(['Sunday AM · 9AM', 'Sunday AM · 11:30AM', 'Sunday PM · 4PM']);
    await click('Sunday AM · 11:30AM');
    expect(screen.getByText('Sun 20 Dec · Sunday AM 11:30AM')).toBeInTheDocument();
    const select = screen.getByRole('combobox', {
      name: 'Position',
    }) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.textContent ?? '');
    expect(options[0]).toMatch(/· Open$/);
    expect(options.every((o) => o.includes('11:30AM'))).toBe(true);
    // Open first: every Open option comes before the first occupied one.
    const firstOccupied = options.findIndex((o) => !/· Open$/.test(o));
    if (firstOccupied >= 0) expect(options.slice(firstOccupied).some((o) => /· Open$/.test(o))).toBe(false);
    await click('Continue');
    expect(screen.getByRole('dialog', { name: 'Assign?' })).toBeInTheDocument();
    // Bea is already in another position at 11:30: the same override gate applies here.
    expect(screen.getByRole('alert')).toHaveTextContent(/^Conflict · .* at 11:30AM\./);
    await click('Assign anyway');
    expect(spies.assign).toHaveBeenCalledWith(
      expect.objectContaining({
        personId: personIdOf(0),
        date: DAY,
        scheduleId: 12,
        locationId: expect.any(Number),
        overrideConflicts: true,
      }),
    );
  });

  it('leaves out a position the person already holds at that time', async () => {
    const grid = sampleGrid();
    const nine = grid.occurrences.find((o) => o.date === DAY && o.startTime === '09:00');
    const director = nine?.cells.find((c) => c.locationId === 100);
    expect(director?.occupants[0].personId).toBe(personIdOf(0));
    renderEditor(dayTarget(0, 'Bea Villanueva'));
    await settle();
    await click('Sunday AM · 9AM');
    const options = Array.from((screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement).options).map(
      (o) => o.textContent ?? '',
    );
    expect(options.some((o) => o.startsWith('Director'))).toBe(false);
  });

  it('adds to an occupied position when the person is chosen for it', async () => {
    const { spies } = renderEditor(dayTarget(6, 'Migs Fernandez'));
    await settle();
    await click('Sunday AM · 9AM');
    const select = screen.getByRole('combobox', { name: 'Position' });
    const occupied = Array.from((select as HTMLSelectElement).options).find((o) => o.textContent === 'Camera 1 · 9AM · 2 assigned');
    expect(occupied).toBeDefined();
    fireEvent.change(select, { target: { value: occupied?.value } });
    await click('Continue');
    // Nothing against it, so there is no "Assign?" to answer.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(spies.assign).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 101,
        scheduleId: 11,
        personId: MIGS.personId,
      }),
    );
  });
});

describe('request ids', () => {
  it('mints a new id for every change', async () => {
    const ids: string[] = [];
    const store = createFixtureStore();
    const assign = jest.fn().mockImplementation((input) => {
      ids.push(input.clientRequestId);
      return store.services.assign(input);
    });
    renderEditor(cellTarget('Camera 2'), {
      services: { ...store.services, assign },
    });
    await settle();
    await click('Migs Fernandez');
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatch(CLIENT_REQUEST_ID);
  });
});

describe('team roles under each name', () => {
  const row = (name: RegExp) => within(results()).getByRole('button', { name });
  const roleOf = (el: HTMLElement) => el.querySelector('.v3-le-role');
  const words = (el: HTMLElement) => [...(roleOf(el)?.querySelectorAll('span') ?? [])].map((s) => s.textContent);

  const open = async () => {
    renderEditor(cellTarget('Camera 2'));
    await settle();
  };

  it('shows one role after the name, as part of the row’s accessible name', async () => {
    await open();
    const bea = row(/^Bea Villanueva Team Leader/);
    expect(words(bea)).toEqual(['Team Leader']);
  });

  it('shows several roles as separate elements joined with commas', async () => {
    await open();
    const tess = row(/^Tess Navarro-Villaseñor Unit Head, Documentation and Maintenance Team Leader, Captain/);
    expect(words(tess)).toEqual(['Unit Head,', 'Documentation and Maintenance Team Leader,', 'Captain']);
  });

  it('shows no label for a member with no known role', async () => {
    await open();
    const migs = row(/^Migs Fernandez$/);
    expect(roleOf(migs)).toBeNull();
  });

  it('keeps the role on a blacked-out row, before the note, and strikes only the name', async () => {
    await open();
    const hannah = row(/^Hannah Lim Captain/);
    expect(hannah).toBeDisabled();
    const role = roleOf(hannah) as Element;
    expect(role).toHaveTextContent('Captain');
    expect(role.closest('.v3-le-away')).toBeNull();
    expect(hannah.querySelector('.v3-le-away')).toHaveTextContent(/^Hannah Lim$/);
    const note = hannah.querySelector('.v3-le-note') as Element;
    expect(role.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('in search results', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const search = async (text: string) => {
      await open();
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
    };

    it('labels a team member', async () => {
      await search('ana lopez');
      expect(words(row(/^Ana Lopez Captain, Member/))).toEqual(['Captain,', 'Member']);
    });

    it('gives a guest no label', async () => {
      await search('nico');
      expect(roleOf(row(/^Nico Solis$/))).toBeNull();
    });
  });
});
