/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import * as writeActions from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { FIXTURE_TODAY, volunteerAssignments } from '../fixtureData';
import { createFixtureStore } from '../leader/edit/fixtureServices';
import { fixtureLoaders, fixtureScope, personIdOf, PRODUCTION, WELCOME_BNE, WELCOME_MNL } from '../leader/fixtureData';
import { RosterPageClient } from '../RosterPageClient';

const router = { refresh: jest.fn(), push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router }));
jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ respondToAssignment: jest.fn() }));
jest.mock('@/server-actions/v3/roster/leader/read/leaderReadActions', () => ({
  getLeaderTeamGrid: jest.fn(),
  searchLeaderPicker: jest.fn(),
}));
jest.mock('@/server-actions/v3/roster/leader/write/leaderWriteActions', () => ({
  assignLeaderPerson: jest.fn(),
  removeLeaderAssignment: jest.fn(),
  moveLeaderAssignment: jest.fn(),
  resendLeaderConfirmation: jest.fn(),
  markLeaderAssignmentAccepted: jest.fn(),
}));

const HOLD = 5000;
const WRITES = {
  assign: 'assignLeaderPerson',
  remove: 'removeLeaderAssignment',
  move: 'moveLeaderAssignment',
  resend: 'resendLeaderConfirmation',
  markAccepted: 'markLeaderAssignmentAccepted',
} as const;
type Write = keyof typeof WRITES;
const action = (name: Write) => (writeActions as any)[WRITES[name]] as jest.Mock;

/** The fake Rock behind the mocked server actions. A write waits until the test answers it. */
let store: ReturnType<typeof createFixtureStore>;
let waiting: { name: Write; request: any; resolve: (r: unknown) => void; reject: (e: unknown) => void }[];
const scope = () => Promise.resolve({ ok: true as const, data: fixtureScope([PRODUCTION, WELCOME_MNL, WELCOME_BNE]) });

const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
  const body = JSON.parse(init.body as string);
  if (url.endsWith('/send')) return { json: async () => ({ ok: true, results: body.changes.map(() => null) }) };
  const read = (url.endsWith('/grid') ? getLeaderTeamGrid : searchLeaderPicker) as (input: unknown) => Promise<unknown>;
  const answer = await read(body);
  return { json: async () => answer };
});
const sends = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/send'));

const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(0)));
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
/** Answers the oldest write: with what the fake Rock does, or with what is given. */
async function answer(result?: unknown) {
  const next = waiting.shift()!;
  const value = result ?? (await (store.services[next.name] as (r: unknown) => Promise<unknown>)(next.request));
  await act(async () => next.resolve(value));
  await settle();
}
async function lose({ applied = false } = {}) {
  const next = waiting.shift()!;
  if (applied) await (store.services[next.name] as (r: unknown) => Promise<unknown>)(next.request);
  await act(async () => next.reject(new Error('network')));
  await settle();
}

beforeEach(() => {
  jest.useFakeTimers();
  window.history.replaceState(null, '', '/roster');
  // The app holds one queue. Before this change there was none.
  try {
    jest.requireActual('../leader/saves/appSaves').appSaves.reset();
  } catch {
    // No queue to clear.
  }
  store = createFixtureStore();
  waiting = [];
  jest.clearAllMocks();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.mocked(getLeaderTeamGrid).mockImplementation((input: any) =>
    input.groupId === PRODUCTION.groupId ? store.services.grid(input) : fixtureLoaders().grid!(input),
  );
  jest.mocked(searchLeaderPicker).mockImplementation((input: any) => store.services.people(input));
  for (const name of Object.keys(WRITES) as Write[]) {
    action(name).mockImplementation((request) => new Promise((resolve, reject) => waiting.push({ name, request, resolve, reject })));
  }
});
afterEach(() => jest.useRealTimers());

const page = (version = 'v1', data = volunteerAssignments(), leaderScope: Promise<unknown> = scope()) => (
  <RosterPageClient
    version={version}
    today={FIXTURE_TODAY}
    data={{ state: 'ready', assignments: data }}
    view="team"
    leader={{ scope: leaderScope as never, homeCampus: 'MNL' }}
  />
);
async function open() {
  const view = render(page());
  await settle();
  await settle();
  return view;
}

const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const cell = (position: string, time = '9AM') =>
  screen.getByRole('button', { name: new RegExp(`^Edit ${position}, Sun 20 Dec, Sunday AM ${time},`) });
const tap = async (position: string, person: string | RegExp) => {
  fireEvent.click(cell(position));
  await settle();
  await click(person);
};
/** Opens an occupied cell, picks who, and takes one reviewed action to its confirmation. */
async function manage(position: string, who: RegExp, label: string) {
  fireEvent.click(cell(position));
  await settle();
  await click(who);
  await click(label);
}
const confirm = async (label: string | RegExp) => {
  await click(label);
  await pass(600);
};
const removeBea = async () => {
  await manage('Director', /^Bea Villanueva/, 'Remove');
  await confirm('Remove');
};
const acceptJun = async () => {
  await manage('Camera 1', /^Jun Dela Cruz/, 'Mark accepted');
  await confirm('Mark accepted');
};
const view = (name: string) => click(name);

describe('a reviewed change', () => {
  it('closes the sheet at once and is sent once, after the sheet’s own history step', async () => {
    await open();
    await removeBea();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell('Director')).toHaveAccessibleName(/, Bea Villanueva, Saving, leaving$/);
    expect(within(cell('Director')).getByText('Saving · leaving')).toBeInTheDocument();
    expect(within(cell('Director')).getByText('Bea Villanueva')).toHaveClass('v3-lr-leaving');
    expect(action('remove')).toHaveBeenCalledTimes(1);
    await answer();
    expect(cell('Director')).toHaveAccessibleName(/, Open$/);
  });

  it('brings a removed name back when Rock refuses', async () => {
    await open();
    await removeBea();
    expect(cell('Director')).toHaveAccessibleName(/Bea Villanueva, Saving, leaving$/);
    await answer({ ok: false, kind: 'write-failed', error: 'Rock did not accept it.' });
    expect(cell('Director')).toHaveAccessibleName(/Bea Villanueva, Accepted$/);
    expect(screen.getByRole('alert')).toHaveTextContent('Not removed');
  });

  it('says an accept is saving on the grid until Rock answers', async () => {
    await open();
    await acceptJun();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell('Camera 1')).toHaveAccessibleName(/Jun Dela Cruz, Saving;/);
    await answer();
    expect(cell('Camera 1')).toHaveAccessibleName(/Jun Dela Cruz, Accepted;/);
  });

  it('keeps the person listed in a cell reopened while their accept is still saving', async () => {
    await open();
    await acceptJun();
    fireEvent.click(cell('Camera 1'));
    await settle();
    await answer();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^Jun Dela Cruz/ })).toBeEnabled();
  });

  it('moves the name as soon as it is confirmed, and leaves it moved', async () => {
    await open();
    await manage('Director', /^Bea Villanueva/, 'Move');
    const where = screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement;
    const camera2 = Array.from(where.options).find((o) => o.textContent?.startsWith('Camera 2 · 9AM'))!;
    fireEvent.change(where, { target: { value: camera2.value } });
    await click('Continue');
    await confirm(/^Move( anyway)?$/);
    expect(cell('Director')).toHaveAccessibleName(/Bea Villanueva, Saving, leaving$/);
    expect(cell('Camera 2')).toHaveAccessibleName(/Bea Villanueva, Saving$/);
    await answer();
    expect(cell('Director')).toHaveAccessibleName(/, Open$/);
    expect(cell('Camera 2')).toHaveAccessibleName(/Bea Villanueva, Pending$/);
  });

  it('lets the person being removed be tapped straight back into the cell', async () => {
    await open();
    await removeBea();
    fireEvent.click(cell('Director'));
    await settle();
    const dialog = screen.getByRole('dialog', { name: 'Assign someone' });
    // Still listed as on the way out, and not one to manage.
    const assigned = within(dialog).getByRole('region', { name: 'Already assigned' });
    expect(within(assigned).getByRole('button')).toBeDisabled();
    expect(within(assigned).getByText('Saving · leaving')).toBeInTheDocument();
    expect(within(assigned).getByText('Bea Villanueva')).toHaveClass('v3-lr-leaving');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Bea Villanueva(?!.*Saving)/ }));
    await settle();
    expect(cell('Director')).toHaveAccessibleName(/, Bea Villanueva, Saving$/);
  });

  it('marks a removal as leaving in Member schedule too, with nothing to manage', async () => {
    await open();
    await removeBea();
    await view('Member schedule');
    const who = screen.getByRole('combobox', { name: 'Member schedule' }) as HTMLSelectElement;
    fireEvent.change(who, { target: { value: Array.from(who.options).find((o) => o.textContent?.startsWith('Bea'))!.value } });
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getByText('Saving · leaving')).toBeInTheDocument();
    expect(within(day).getByText('Director')).toHaveClass('v3-lr-leaving');
    expect(within(day).queryByRole('button', { name: /^Director.*Manage Bea/ })).not.toBeInTheDocument();
  });

  it('takes them out of an open sheet too when Rock is read again and no longer holds them', async () => {
    await open();
    await removeBea();
    fireEvent.click(cell('Director'));
    await settle();
    await lose({ applied: true });
    const dialog = screen.getByRole('dialog', { name: 'Assign someone' });
    expect(within(dialog).queryByRole('region', { name: 'Already assigned' })).not.toBeInTheDocument();
  });

  it('holds the write until the sheet’s history step has landed', async () => {
    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    await open();
    await manage('Director', /^Bea Villanueva/, 'Remove');
    await click('Remove');
    expect(action('remove')).not.toHaveBeenCalled();
    await act(async () => void window.dispatchEvent(new PopStateEvent('popstate')));
    await settle();
    expect(action('remove')).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
});

describe('an answer that never arrives for a change Rock did make', () => {
  it.each([
    ['a remove', removeBea, 'Director', /, Open$/],
    ['an accept', acceptJun, 'Camera 1', /Jun Dela Cruz, Accepted;/],
  ])('lists nothing to try again after %s', async (_what, change, position, shown) => {
    await open();
    await change();
    await lose({ applied: true });
    expect(cell(position)).toHaveAccessibleName(shown);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('leaves an applied move where Rock holds it, and offers only to ask them again', async () => {
    await open();
    await manage('Director', /^Bea Villanueva/, 'Move');
    const where = screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement;
    fireEvent.change(where, { target: { value: Array.from(where.options).find((o) => o.textContent?.startsWith('Camera 2 · 9AM'))!.value } });
    await click('Continue');
    await confirm(/^Move( anyway)?$/);
    await lose({ applied: true });
    expect(cell('Director')).toHaveAccessibleName(/, Open$/);
    expect(cell('Camera 2')).toHaveAccessibleName(/Bea Villanueva, Pending$/);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend confirmation' })).toBeInTheDocument();
  });

  it('keeps someone whose accept could not be checked in their cell', async () => {
    await open();
    await acceptJun();
    jest.mocked(getLeaderTeamGrid).mockRejectedValue(new Error('network'));
    await lose();
    expect(cell('Camera 1')).toHaveAccessibleName(/Jun Dela Cruz, Pending;/);
    expect(screen.getByRole('alert')).toHaveTextContent('May not have been saved');
  });

  it('shows what Rock holds when someone else changed the cell', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await pass(HOLD);
    store.place({ ...waiting[0].request, personId: personIdOf(3) });
    await answer({ ok: false, kind: 'stale', error: 'Someone else changed this.', status: null });
    expect(cell('Camera 2')).toHaveAccessibleName(/Tess Navarro-Villaseñor/);
  });
});

describe('leaving', () => {
  it.each([
    ['the team is changed', () => fireEvent.change(screen.getByRole('combobox', { name: 'Team' }), { target: { value: String(WELCOME_MNL.groupId) } })],
    [
      'the campus is changed',
      () => {
        fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
      },
    ],
    ['Roster is left', null],
  ])('sends a held add at once, once, when %s', async (_how, leave) => {
    const { unmount } = await open();
    await tap('Camera 2', 'Migs Fernandez');
    expect(action('assign')).not.toHaveBeenCalled();
    if (leave) leave();
    else unmount();
    await settle();
    expect(action('assign')).toHaveBeenCalledTimes(1);
    await answer();
    await pass(HOLD * 2);
    expect(action('assign')).toHaveBeenCalledTimes(1);
    expect(sends()).toHaveLength(0);
  });

  it('sends what is unsent in one keepalive POST when the page goes away, and never by the action too', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    await pass(HOLD * 2);
    expect(sends()).toHaveLength(1);
    const [url, init] = sends()[0];
    expect(url).toBe('/api/v3/roster/send');
    expect(init).toMatchObject({ method: 'POST', keepalive: true });
    expect(JSON.parse(init.body as string)).toEqual({
      changes: [
        {
          action: 'assign',
          request: {
            clientRequestId: expect.any(String),
            groupId: 1,
            locationId: expect.any(Number),
            scheduleId: expect.any(Number),
            date: '2026-12-20',
            personId: personIdOf(6),
          },
        },
      ],
    });
    expect(action('assign')).not.toHaveBeenCalled();
  });

  it('includes a confirmed change still waiting behind the one being saved', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await pass(HOLD);
    await removeBea();
    expect(action('remove')).not.toHaveBeenCalled();
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    expect(sends()).toHaveLength(1);
    expect(JSON.parse(sends()[0][1].body as string).changes.map((c: any) => c.action)).toEqual(['remove']);
    await answer();
    await pass(HOLD);
    expect(action('remove')).not.toHaveBeenCalled();
  });
});

describe('while a save is held open', () => {
  it('a second cell’s own people read arrives and is shown', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await pass(HOLD);
    jest.mocked(searchLeaderPicker).mockImplementation(async (input: any) => {
      const result: any = await store.services.people(input);
      const candidates = result.data.candidates.map((c: any) =>
        c.name.startsWith('Tess') ? { ...c, blackout: { reason: 'Only on this read' }, unassignable: true, unassignableReason: 'blackout' } : c,
      );
      return { ...result, data: { ...result.data, candidates } };
    });
    fireEvent.click(cell('Stage manager'));
    await settle();
    expect(screen.getByRole('button', { name: /^Tess Navarro.*Only on this read/ })).toBeDisabled();
    expect(waiting).toHaveLength(1);
  });

  it('the person is marked in a clashing cell while saving and after, without reading it again', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    fireEvent.click(cell('Stage manager'));
    await settle();
    expect(screen.getByRole('button', { name: /^Migs Fernandez.*Conflict · Camera 2 at 9AM/ })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    await pass(HOLD);
    await answer();
    const reads = jest.mocked(searchLeaderPicker).mock.calls.length;
    fireEvent.click(cell('Stage manager'));
    await settle();
    expect(screen.getByRole('button', { name: /^Migs Fernandez.*Conflict · Camera 2 at 9AM/ })).toBeInTheDocument();
    expect(searchLeaderPicker).toHaveBeenCalledTimes(reads);
  });

  it('Undo in Member schedule takes the add back with no write', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await view('Member schedule');
    fireEvent.change(screen.getByRole('combobox', { name: 'Member schedule' }), { target: { value: String(personIdOf(6)) } });
    await settle();
    await click(/^Undo adding Migs Fernandez/);
    await pass(HOLD * 2);
    expect(action('assign')).not.toHaveBeenCalled();
    expect(screen.queryByText('Saving')).not.toBeInTheDocument();
  });
});

describe('a change that needs the leader', () => {
  it('asks to resend with the override the change was made with', async () => {
    await open();
    await tap('Screens', /^Paolo Reyes/);
    await confirm('Assign anyway');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await answer({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'failed',
      call: 'PUT /x',
      error: 'Saved. Use Resend.',
      saved: { action: 'assign', attendanceId: 4242, personId: personIdOf(4), status: 'needs-response' },
    });
    await click('Resend confirmation');
    await pass(600);
    expect(action('resend')).toHaveBeenCalledWith(expect.objectContaining({ attendanceId: 4242, overrideConflicts: true }));
  });
});

describe('what was read or typed around a save or a lost connection', () => {
  it('sends nothing as the page goes away offline, and says it was not sent', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    await settle();
    expect(sends()).toHaveLength(0);
    expect(action('assign')).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('You were offline, so nothing was sent.');
    online.mockRestore();
  });

  it('reads a people list again when a save finished while it was being read', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    let land: () => void = () => undefined;
    jest.mocked(searchLeaderPicker).mockImplementationOnce(async (input: any) => {
      const before = await store.services.people(input);
      await new Promise<void>((resolve) => (land = resolve));
      return before as never;
    });
    fireEvent.click(cell('Stage manager'));
    await settle();
    await pass(HOLD);
    await answer();
    await act(async () => land());
    await settle();
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    const reads = jest.mocked(searchLeaderPicker).mock.calls.length;
    fireEvent.click(cell('Stage manager'));
    await settle();
    expect(searchLeaderPicker).toHaveBeenCalledTimes(reads + 1);
    expect(screen.getByRole('button', { name: /^Migs Fernandez.*Conflict · Camera 2 at 9AM/ })).toBeInTheDocument();
  });
});

describe('the app’s page cache', () => {
  it('is left alone while the Team grid is up, and refreshed once on leaving it', async () => {
    await open();
    await tap('Camera 2', 'Migs Fernandez');
    await pass(HOLD);
    await answer();
    await pass(HOLD);
    expect(router.refresh).not.toHaveBeenCalled();
    await view('My roster');
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('is not refreshed when Rock cannot be read, until the connection is back', async () => {
    await open();
    await acceptJun();
    jest.mocked(getLeaderTeamGrid).mockRejectedValue(new Error('network'));
    await lose();
    await view('My roster');
    await pass(1000);
    expect(router.refresh).not.toHaveBeenCalled();
    await act(async () => void window.dispatchEvent(new Event('online')));
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('a refreshed page keeps the grid up, reads it again behind, and takes the new rows', async () => {
    const { rerender } = await open();
    const cameraTwo = (await store.services.grid({ groupId: 1, from: '2026-12-20', to: '2026-12-20' })) as any;
    const { locationId } = cameraTwo.data.positions.find((p: any) => p.name === 'Camera 2');
    const { scheduleId } = cameraTwo.data.occurrences.find((o: any) => o.date === '2026-12-20' && o.startTime === '09:00');
    store.place({ date: '2026-12-20', locationId, scheduleId, personId: personIdOf(3) });
    await view('My roster');
    const rows = () => screen.queryAllByRole('button', { name: /^Accept/ });
    expect(rows().length).toBeGreaterThan(0);
    await view('Team grid');
    const reads = jest.mocked(getLeaderTeamGrid).mock.calls.length;
    rerender(page('v2', [], new Promise(() => undefined)));
    await settle();
    expect(screen.queryByRole('status', { name: 'Loading roster' })).not.toBeInTheDocument();
    expect(jest.mocked(getLeaderTeamGrid).mock.calls.length).toBe(reads + 1);
    expect(cell('Camera 2')).toHaveAccessibleName(/Tess Navarro-Villaseñor/);
    await view('My roster');
    expect(rows()).toHaveLength(0);
  });
});