import { jest, it, expect } from '@jest/globals';
import { assembleRosterAssignments } from './rosterAssignments';
import { rockGet } from './rockFetch';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { clearRosterScheduleMapCache } from './rockRosterQueries';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('./rockFetch', () => ({ rockGet: jest.fn() }));

it('reads the matching month/day schedule for each service', async () => {
  jest.mocked(getRockSession).mockResolvedValue({ rolesMap: { editor: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } } as any);
  jest.mocked(rockGet).mockImplementation(async (path: string) => path === '/GroupLocations' ? [{ GroupId: 19100, LocationId: 475, Schedules: [{ Id: 1109, Name: 'MNL Metrotent 10AM 01/03' }, { Id: 1110, Name: 'MNL Metrotent 4PM 01/03' }] }] as any : [] as any);
  clearRosterScheduleMapCache();
  const read = jest.fn(async () => []);
  for (const [time, id] of [['10AM', 1109], ['4PM', 1110]] as const) {
    const result = await assembleRosterAssignments(`MNL Metrotent 01/03 // January 3, 2027 // ${time}`, read);
    expect(result).toMatchObject({ linked: true, scheduleId: id });
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ scheduleId: id, isoDate: '2027-01-03' }));
  }
});
