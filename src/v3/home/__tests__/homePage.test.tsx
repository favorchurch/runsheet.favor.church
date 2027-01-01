import type { ReactElement } from 'react';
import HomePage from '@/app/(v3)/page';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { loadRosterData, rosterFrame } from '@/v3/roster/loadRoster';
import { requireV3User } from '@/v3/signin/gate';

import { RosterCountReport } from '@/v3/shell/RosterCountReport';

jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({ rosterFrame: jest.fn(), loadRosterData: jest.fn() }));
jest.mock('@/v3/home/loadHomeDay', () => ({ loadHomeDay: jest.fn() }));
jest.mock('@/v3/home/HomeDayScreen', () => ({ HomeDayScreen: () => null }));

const FRAME = {
  today: '2026-12-13',
  campus: 'MNL' as const,
  campusName: 'Manila',
  months: { first: '2026-12', last: '2027-12' },
  loadedAt: '9:46 AM',
  version: 'v1',
};
const DAY = { state: 'none' as const, campusName: 'Manila' };

/** The day, then the badge's number. */
const parts = (element: ReactElement<{ children: ReactElement<any>[] }>) => element.props.children;

describe('/ (Home) page', () => {
  beforeEach(() => {
    jest.mocked(rosterFrame).mockReset().mockReturnValue(FRAME);
    jest.mocked(loadRosterData).mockReset().mockResolvedValue({ state: 'ready', assignments: [] });
    jest.mocked(loadHomeDay).mockReset().mockResolvedValue(DAY);
  });

  it('re-checks the gate for / and reads the next service day for the person’s campus and local date', async () => {
    const user = { contact: { id: 7 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    const element = await HomePage();
    expect(requireV3User).toHaveBeenCalledWith('/');
    expect(rosterFrame).toHaveBeenCalledWith(user, expect.any(Date));
    expect(loadRosterData).toHaveBeenCalledWith(FRAME);
    expect(loadHomeDay).toHaveBeenCalledWith(
      expect.objectContaining({ campus: 'MNL', campusName: 'Manila', today: '2026-12-13' }),
    );
    const [home] = parts(element);
    expect(home.props).toEqual({ day: DAY, loadedAt: '9:46 AM', campus: 'MNL', readAt: expect.any(String), stamp: viewerStamp(user as never) });
  });

  it('passes the person’s own assignments, or null when the roster failed', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: {} } as never);
    const assignments = [{ attendanceId: 1 }];
    jest.mocked(loadRosterData).mockResolvedValue({ state: 'ready', assignments } as never);
    await HomePage();
    await expect(jest.mocked(loadHomeDay).mock.calls[0][0].assignments).resolves.toBe(assignments);

    jest.mocked(loadRosterData).mockResolvedValue({ state: 'error' });
    await HomePage();
    await expect(jest.mocked(loadHomeDay).mock.calls[1][0].assignments).resolves.toBeNull();

    jest.mocked(loadRosterData).mockRejectedValue(new Error('Rock'));
    await HomePage();
    await expect(jest.mocked(loadHomeDay).mock.calls[2][0].assignments).resolves.toBeNull();
  });

  it('does not wait for a slow day: the page goes with the read still under way', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: {} } as never);
    let answer!: (day: typeof DAY) => void;
    jest.mocked(loadHomeDay).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const element = await HomePage();
    answer(DAY);
    await expect(parts(element)[0].props.day).resolves.toBe(DAY);
  });

  it('gives the Roster badge its number from the same roster read, or nothing when that failed', async () => {
    jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7 }, rolesMap: {} } as never);
    const row = (status: string, date = '2999-01-04') => ({ status, date, campus: 'MNL' });
    jest.mocked(loadRosterData).mockResolvedValue({
      state: 'ready',
      assignments: [row('needs-response'), row('needs-response', '2020-01-05'), row('confirmed'), row('declined')],
    } as never);
    const [, report] = parts(await HomePage());
    expect(report.type).toBe(RosterCountReport);
    expect(report.props).toMatchObject({ personId: 7, readAt: 'v1' });
    await expect(report.props.count).resolves.toBe(1);
    expect(loadRosterData).toHaveBeenCalledTimes(1);

    jest.mocked(loadRosterData).mockResolvedValue({ state: 'error' });
    await expect(parts(await HomePage())[1].props.count).resolves.toBeNull();
  });

  it('reads nothing when the gate turns the visitor away', async () => {
    jest.mocked(requireV3User).mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT');
    expect(loadRosterData).not.toHaveBeenCalled();
    expect(loadHomeDay).not.toHaveBeenCalled();
  });
});
