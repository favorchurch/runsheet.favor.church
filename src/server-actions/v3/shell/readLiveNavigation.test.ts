import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { POLL_ACCESS, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { readLiveNavigation } from './readLiveNavigation';

jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  requireV3ChannelViewAccess: jest.fn(), POLL_ACCESS: { cachedGrowSchedules: true, cachedChannelName: true },
}));
jest.mock('@/server-actions/v3/internal/liveWindowSource', () => ({ readLiveWindow: jest.fn() }));

const list = jest.mocked(rockGetAvailableRunsheetChannels);
const authorize = jest.mocked(requireV3ChannelViewAccess);
const window = jest.mocked(readLiveWindow);
const manila = { id: 1, name: 'MNL Crowne // December 20, 2026 // 10AM', time: '10AM' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-20T02:30:00Z'));
});
afterEach(() => jest.useRealTimers());

it('checks the same-campus dated channel and never loads a window for denied or renamed services', async () => {
  list.mockResolvedValue({ success: true, channels: [
    manila,
    { ...manila, id: 2 },
    { ...manila, id: 3 },
    { ...manila, id: 4, name: 'BNE // December 20, 2026 // 10AM' },
    { ...manila, id: 5, name: 'MNL // December 21, 2026 // 10AM' },
  ] });
  const allowed = { allowed: true, channelName: manila.name, canEdit: false, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  authorize.mockResolvedValueOnce(allowed).mockResolvedValueOnce({ allowed: false, error: 'No access' })
    .mockResolvedValueOnce({ ...allowed, channelName: 'Another service' });
  window.mockResolvedValue({ start: 600, end: 660 });

  expect((await readLiveNavigation('MNL')).map((service) => service.id)).toEqual([1]);
  expect(authorize.mock.calls).toEqual([[1, POLL_ACCESS], [2, POLL_ACCESS], [3, POLL_ACCESS]]);
  expect(window.mock.calls).toEqual([[1, 'MNL', allowed]]);
});

it('does not look up any channels when campus input is invalid', async () => {
  await expect(readLiveNavigation('OTHER' as never)).resolves.toEqual([]);
  expect(list).not.toHaveBeenCalled();
  expect(window).not.toHaveBeenCalled();
});
