/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { assignLeaderPerson } from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { ShellContext } from '@/v3/shell/ShellContext';
import { FIXTURE_TODAY, volunteerAssignments } from '../../../fixtureData';
import { RosterPageClient } from '../../../RosterPageClient';
import { appSaves } from '../../saves/appSaves';
import { fixtureGrid, fixtureLoaders, fixtureScope, PRODUCTION } from '../../fixtureData';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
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

const DATA = { state: 'ready', assignments: volunteerAssignments() } as const;
const settle = () => act(async () => undefined);

function page(scope: Promise<unknown> | undefined) {
  return render(
    <RosterPageClient
      version="v1"
      today={FIXTURE_TODAY}
      data={DATA}
      leader={scope ? { scope: scope as never, homeCampus: 'MNL' } : undefined}
    />,
  );
}

/** The two POST routes, answered by the read functions they call. */
const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
  const input = JSON.parse(init.body as string);
  const read = url.endsWith('/grid') ? getLeaderTeamGrid(input) : searchLeaderPicker(input);
  return { json: () => read };
});

beforeEach(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockClear();
  appSaves.reset();
  jest
    .mocked(getLeaderTeamGrid)
    .mockReset()
    .mockImplementation(async () => ({ ok: true, data: fixtureGrid(PRODUCTION) }));
  jest
    .mocked(searchLeaderPicker)
    .mockReset()
    .mockImplementation(async (input) => (await fixtureLoaders().people!(input)) as never);
  jest
    .mocked(assignLeaderPerson)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      replayed: false,
      data: { action: 'assign', attendanceId: 1, personId: 107, status: 'needs-response', confirmation: 'sent' },
    });
});

describe('the Roster page client', () => {
  it('mounts the leader editor: one tap on a cell opens the picker, and a confirmed assign reaches the server action', async () => {
    page(Promise.resolve({ ok: true, data: fixtureScope([PRODUCTION]) }));
    await settle();
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Team grid' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Camera 2, Sun 20 Dec, Sunday AM 9AM, Open' }));
    await settle();
    expect(screen.getByRole('dialog', { name: 'Assign someone' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Migs Fernandez' }));
    await settle();
    // Held for now: nothing has gone to Rock.
    expect(assignLeaderPerson).not.toHaveBeenCalled();
    await act(async () => appSaves.endHolds());
    expect(assignLeaderPerson).toHaveBeenCalledWith(
      expect.objectContaining({ groupId: PRODUCTION.groupId, locationId: 102, scheduleId: 11, date: '2026-12-20', personId: 107 }),
    );
    // The reads are POSTs with nothing in the address, and the save read the grid no second time.
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ['/api/v3/roster/grid', 'POST'],
      ['/api/v3/roster/people', 'POST'],
    ]);
    expect(getLeaderTeamGrid).toHaveBeenCalledTimes(1);
  });

  it('gives a volunteer no leader views, no Edit and no editor', async () => {
    page(Promise.resolve({ ok: true, data: { ...fixtureScope([]), isLeader: false } }));
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(getLeaderTeamGrid).not.toHaveBeenCalled();
  });

  it('shows no teams with another stamp than the page now has, while its own are still read (issue 647)', async () => {
    const at = (stamp: string, scope: Promise<unknown>) => (
      <RosterPageClient stamp={stamp} version={stamp} today={FIXTURE_TODAY} data={DATA} leader={{ scope: scope as never, homeCampus: 'MNL' }} />
    );
    const view = render(at('rina', Promise.resolve({ ok: true, data: fixtureScope([PRODUCTION]) })));
    await settle();
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Team grid' }));
    await settle();
    expect(screen.getByRole('button', { name: 'Edit Camera 2, Sun 20 Dec, Sunday AM 9AM, Open' })).toBeInTheDocument();
    view.rerender(at('bea', new Promise(() => undefined)));
    await settle();
    expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
  });

  it('takes the teams away at once when the same person’s access changed, and keeps the open sheet with its text', async () => {
    const at = (stamp: string, scope: Promise<unknown>) => (
      <ShellContext.Provider value={{ user: { name: 'Rina Torres', initials: 'RT', campus: 'Manila' }, confirmed: { personId: 4021, campuses: ['MNL'], accessStamp: stamp }, openAccount: jest.fn() }}>
        <RosterPageClient stamp={stamp} version={stamp} today={FIXTURE_TODAY} data={DATA} leader={{ scope: scope as never, homeCampus: 'MNL' }} />
      </ShellContext.Provider>
    );
    const view = render(at('rina', Promise.resolve({ ok: true, data: fixtureScope([PRODUCTION]) })));
    await settle();
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Team grid' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Camera 2, Sun 20 Dec, Sunday AM 9AM, Open' }));
    await settle();
    const search = () => within(screen.getByRole('dialog', { name: 'Assign someone' })).getByRole('searchbox');
    fireEvent.change(search(), { target: { value: 'Mig' } });
    view.rerender(at('rina narrowed', new Promise(() => undefined)));
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views', hidden: true })).not.toBeInTheDocument();
    expect(search()).toHaveValue('Mig');
  });

  it('gives a page with no leader scope no leader views and no editor', async () => {
    page(undefined);
    await settle();
    expect(screen.queryByRole('group', { name: 'Roster views' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the views read-only when the leader scope read fails', async () => {
    page(Promise.resolve({ ok: false, kind: 'read-failed', error: 'x' }));
    await settle();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(getLeaderTeamGrid).not.toHaveBeenCalled();
  });
});