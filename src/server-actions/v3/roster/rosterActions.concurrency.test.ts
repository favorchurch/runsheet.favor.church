import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchKidsScheduleIds } from '@/server-actions/internal/rockKidsSchedules';
import { getMyAssignments } from './rosterActions';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPut: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/internal/rockKidsSchedules', () => ({ fetchKidsScheduleIds: jest.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const session = {
  contact: { id: 100 },
  rolesMap: { rosteredViewer: [] },
  access: { campusIds: [1], runsheetCampuses: ['MNL'] },
} as any;
const WINDOW = { from: '2099-01-01', to: '2099-01-31' };

describe('getMyAssignments reads in parallel', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(getRockSession).mockResolvedValue(session);
    jest.mocked(fetchGrowSchedules).mockResolvedValue([]);
    jest.mocked(fetchKidsScheduleIds).mockResolvedValue(new Set());
  });

  it('reads the runsheet channels while the alias read is still pending', async () => {
    const alias = deferred<unknown>();
    const channels = deferred<unknown>();
    jest.mocked(rockGet).mockImplementation(((url: string) => {
      if (url === '/PersonAlias') return alias.promise;
      if (url === '/ContentChannels') return channels.promise;
      return Promise.resolve([]);
    }) as any);

    const pending = getMyAssignments(WINDOW);
    // Let the action run up to its first unresolved read.
    await new Promise((resolve) => setImmediate(resolve));

    const urls = jest.mocked(rockGet).mock.calls.map(([url]) => url);
    expect(urls).toEqual(expect.arrayContaining(['/PersonAlias', '/ContentChannels']));

    alias.resolve([]);
    channels.resolve([]);
    expect(await pending).toEqual({ success: true, assignments: [] });
  });

  it('logs nothing when RUNSHEET_PERF_LOG is unset', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    delete process.env.RUNSHEET_PERF_LOG;
    try {
      jest.mocked(rockGet).mockResolvedValue([] as any);
      await getMyAssignments(WINDOW);
      expect(infoSpy).not.toHaveBeenCalled();
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('times the roster read with its label only when RUNSHEET_PERF_LOG=1', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    process.env.RUNSHEET_PERF_LOG = '1';
    try {
      jest.mocked(rockGet).mockResolvedValue([] as any);

      await getMyAssignments(WINDOW);

      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(String(infoSpy.mock.calls[0][0])).toMatch(/^\[perf\] my-assignments \d+ms$/);
    } finally {
      delete process.env.RUNSHEET_PERF_LOG;
      infoSpy.mockRestore();
    }
  });
});
