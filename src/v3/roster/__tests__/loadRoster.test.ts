import { getMyAssignments } from '@/server-actions/v3/roster/rosterActions';
import type { AuthUser } from '@/types/AuthUser';
import { volunteerAssignments } from '../fixtureData';
import { getViewerScope } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { loadRoster, loadRosterData, loadViewerScope, rosterFrame } from '../loadRoster';

jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ getMyAssignments: jest.fn() }));
jest.mock('@/server-actions/v3/roster/viewer/viewerReadActions', () => ({ getViewerScope: jest.fn() }));
const mockGet = jest.mocked(getMyAssignments);

// Manila is campus id 1 in ROCK_CAMPUS_CODES; Brisbane 2.
const MANILA = { contact: { id: 7, campusId: 1 } } as AuthUser;

describe('loadRoster', () => {
  beforeEach(() => mockGet.mockReset());

  it('reads this month and the next twelve on the home campus clock', async () => {
    mockGet.mockResolvedValue({ success: true, assignments: volunteerAssignments() });
    // 13 Dec 2026, 01:46 UTC is 9:46 AM in Manila.
    const roster = await loadRoster(MANILA, new Date('2026-12-13T01:46:00Z'));
    expect(mockGet).toHaveBeenCalledWith({ from: '2026-12-01', to: '2027-12-31' });
    expect(roster).toMatchObject({
      today: '2026-12-13',
      campus: 'MNL',
      campusName: 'Manila',
      months: { first: '2026-12', last: '2027-12' },
      loadedAt: '9:46 AM',
      data: { state: 'ready' },
    });
  });

  it('uses the campus date, not the server date', async () => {
    mockGet.mockResolvedValue({ success: true, assignments: [] });
    // 31 Dec 2026 17:00 UTC is already 1 January 2027 in Manila.
    const roster = await loadRoster(MANILA, new Date('2026-12-31T17:00:00Z'));
    expect(roster.today).toBe('2027-01-01');
    expect(mockGet).toHaveBeenCalledWith({ from: '2027-01-01', to: '2028-01-31' });
  });

  it('reports a failed read as the error state', async () => {
    mockGet.mockResolvedValue({ success: false, assignments: [], error: 'Could not read your roster from Rock. Try again.' });
    const roster = await loadRoster(MANILA, new Date('2026-12-13T01:46:00Z'));
    expect(roster.data).toEqual({ state: 'error' });
  });
});

describe('rosterFrame and loadRosterData', () => {
  beforeEach(() => mockGet.mockReset());

  it('builds the header facts from the person and the clock alone, reading nothing', () => {
    const frame = rosterFrame(MANILA, new Date('2026-12-13T01:46:00Z'));
    expect(frame).toEqual({
      today: '2026-12-13',
      campus: 'MNL',
      campusName: 'Manila',
      months: { first: '2026-12', last: '2027-12' },
      loadedAt: '9:46 AM',
      version: '2026-12-13T01:46:00.000Z',
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('reads the frame months and reports a failed read as the error state', async () => {
    mockGet.mockResolvedValueOnce({ success: true, assignments: [] });
    await expect(loadRosterData({ months: { first: '2026-12', last: '2027-12' } })).resolves.toEqual({ state: 'ready', assignments: [] });
    expect(mockGet).toHaveBeenCalledWith({ from: '2026-12-01', to: '2027-12-31' });
    mockGet.mockResolvedValueOnce({ success: false, assignments: [], error: 'x' });
    await expect(loadRosterData({ months: { first: '2026-12', last: '2027-12' } })).resolves.toEqual({ state: 'error' });
  });
});

describe('loadViewerScope', () => {
  it('hands back what the read answered, a refusal included', async () => {
    const refused = { ok: false, kind: 'refused', call: 'GET /GroupMembers', status: 403, error: 'x' } as const;
    jest.mocked(getViewerScope).mockResolvedValueOnce(refused);
    await expect(loadViewerScope()).resolves.toBe(refused);
  });

  it('turns a throw into null, so the person sees My roster alone', async () => {
    jest.mocked(getViewerScope).mockRejectedValueOnce(new Error('rock down'));
    await expect(loadViewerScope()).resolves.toBeNull();
  });
});
