import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { growEditor } from '@/lib/v3/services/testSessions';
import { listServices } from './listServices';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('listServices reads in parallel', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(getRockSession).mockResolvedValue(growEditor as never);
    jest.mocked(rockGetRunsheetDetails).mockResolvedValue({ success: true, data: { columns: [], items: [] } } as never);
  });

  it('issues the channel read and the Grow schedule read before either one answers', async () => {
    const channels = deferred<unknown>();
    const schedules = deferred<unknown>();
    jest.mocked(rockGet).mockReturnValue(channels.promise as never);
    jest.mocked(fetchGrowSchedules).mockReturnValue(schedules.promise as never);

    const pending = listServices();
    await new Promise((resolve) => setImmediate(resolve));
    expect(rockGet).toHaveBeenCalledTimes(1);
    expect(fetchGrowSchedules).toHaveBeenCalledTimes(1);

    schedules.resolve([]);
    channels.resolve([]);
    expect(await pending).toMatchObject({ ok: true, groups: [] });
  });

  it('logs nothing when RUNSHEET_PERF_LOG is unset', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    delete process.env.RUNSHEET_PERF_LOG;
    try {
      jest.mocked(rockGet).mockResolvedValue([] as never);
      jest.mocked(fetchGrowSchedules).mockResolvedValue([]);
      await listServices();
      expect(infoSpy).not.toHaveBeenCalled();
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('times the services list with its label only when RUNSHEET_PERF_LOG=1', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    process.env.RUNSHEET_PERF_LOG = '1';
    try {
      jest.mocked(rockGet).mockResolvedValue([] as never);
      jest.mocked(fetchGrowSchedules).mockResolvedValue([]);

      await listServices();

      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(String(infoSpy.mock.calls[0][0])).toMatch(/^\[perf\] services-list \d+ms$/);
    } finally {
      delete process.env.RUNSHEET_PERF_LOG;
      infoSpy.mockRestore();
    }
  });
});
