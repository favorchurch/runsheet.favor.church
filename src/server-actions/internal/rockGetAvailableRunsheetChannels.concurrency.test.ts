import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const growSession = {
  rolesMap: { growEditor: ['grow-1'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
};

describe('rockGetAvailableRunsheetChannels read concurrency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue(growSession as any);
  });

  it('issues the channel read and the Grow schedule read before either one answers', async () => {
    const channels = deferred<unknown>();
    const schedules = deferred<any[]>();
    jest.mocked(rockGet).mockReturnValue(channels.promise as any);
    jest.mocked(fetchGrowSchedules).mockReturnValue(schedules.promise as any);

    const pending = rockGetAvailableRunsheetChannels(false);
    // Let the action run up to its first unresolved await.
    await new Promise((resolve) => setImmediate(resolve));

    expect(rockGet).toHaveBeenCalledTimes(1);
    expect(fetchGrowSchedules).toHaveBeenCalledTimes(1);

    schedules.resolve([{ id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: '', effectiveEndDate: null }]);
    channels.resolve([{ Id: 31, Name: 'MNL Grow - Bible Essentials // October 4, 2099 // 7PM' }]);
    const res = await pending;

    expect(res.success).toBe(true);
    expect(res.channels.map((c) => c.id)).toEqual([31]);
  });

  it('does not read Grow schedules for a user without a Grow role', async () => {
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['editor-1'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);
    jest.mocked(rockGet).mockResolvedValue([] as any);

    const res = await rockGetAvailableRunsheetChannels(false);

    expect(res.success).toBe(true);
    expect(fetchGrowSchedules).not.toHaveBeenCalled();
  });

  it('times the channel list with label and duration only when RUNSHEET_PERF_LOG=1', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    process.env.RUNSHEET_PERF_LOG = '1';
    try {
      jest.mocked(rockGet).mockResolvedValue([] as any);
      jest.mocked(fetchGrowSchedules).mockResolvedValue([]);

      await rockGetAvailableRunsheetChannels(false);

      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(String(infoSpy.mock.calls[0][0])).toMatch(/^\[perf\] channel-list \d+ms$/);
    } finally {
      delete process.env.RUNSHEET_PERF_LOG;
      infoSpy.mockRestore();
    }
  });

  it('fails the whole list when either read fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(rockGet).mockResolvedValue([] as any);
    jest.mocked(fetchGrowSchedules).mockRejectedValue(new Error('schedules down'));

    const res = await rockGetAvailableRunsheetChannels(false);

    expect(res).toEqual({ success: false, channels: [], error: 'Failed to fetch runsheet channels' });
    errorSpy.mockRestore();
  });
});
