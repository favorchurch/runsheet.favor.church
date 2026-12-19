import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { POLL_ACCESS, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { readLiveNavigation } from './readLiveNavigation';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/runsheetAuthorization', () => ({ assertRunsheetViewAccess: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  requireV3ChannelViewAccess: jest.fn(), POLL_ACCESS: { cachedGrowSchedules: true, cachedChannelName: true },
}));
jest.mock('@/server-actions/v3/internal/liveWindowSource', () => ({ readLiveWindow: jest.fn() }));

const list = jest.mocked(rockGet);
const gate = jest.mocked(assertRunsheetViewAccess);
const authorize = jest.mocked(requireV3ChannelViewAccess);
const window = jest.mocked(readLiveWindow);
const manila = { Id: 1, Name: 'MNL Crowne // December 20, 2026 // 10AM' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-20T02:30:00Z'));
  gate.mockReturnValue({ allowed: true });
  jest.mocked(getRockSession).mockResolvedValue({} as never);
});
afterEach(() => jest.useRealTimers());

it('checks the same-campus dated channel and never loads a window for a denied service', async () => {
  list.mockResolvedValueOnce([
    manila,
    { ...manila, Id: 2 },
    { ...manila, Id: 4, Name: 'BNE // December 20, 2026 // 10AM' },
    { ...manila, Id: 5, Name: 'MNL // December 21, 2026 // 10AM' },
  ]);
  const allowed = { allowed: true, channelName: manila.Name, canEdit: false, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  authorize.mockResolvedValueOnce(allowed).mockResolvedValueOnce({ allowed: false, error: 'No access', notFound: true });
  window.mockResolvedValue({ start: 600, end: 660 });

  expect((await readLiveNavigation('MNL')).map((service) => service.id)).toEqual([1]);
  expect(authorize.mock.calls).toEqual([[1, POLL_ACCESS], [2, POLL_ACCESS]]);
  expect(window.mock.calls).toEqual([[1, 'MNL', allowed]]);
});

it('shows no live services, not a server error, once the session has signed out', async () => {
  jest.mocked(getRockSession).mockRejectedValueOnce(new Error('FORBIDDEN'));
  await expect(readLiveNavigation('MNL')).resolves.toEqual([]);
  expect(list).not.toHaveBeenCalled();
});

it('does not look up any channels when campus input is invalid', async () => {
  await expect(readLiveNavigation('OTHER' as never)).resolves.toEqual([]);
  expect(list).not.toHaveBeenCalled();
  expect(window).not.toHaveBeenCalled();
});

it('finds today’s service beyond 200 newer channels and stops after the last page', async () => {
  list.mockResolvedValueOnce(Array.from({ length: 200 }, (_, index) => ({
    Id: 202 - index, Name: 'MNL Crowne // January 3, 2027 // 10AM',
  }))).mockResolvedValueOnce([manila]);
  authorize.mockResolvedValueOnce({
    allowed: true, channelName: manila.Name, canEdit: false, session: {} as never,
    actor: { personId: 1, displayName: 'Demo' },
  });
  window.mockResolvedValue({ start: 600, end: 660 });
  expect((await readLiveNavigation('MNL')).map(({ id }) => id)).toEqual([1]);
  expect(list).toHaveBeenCalledTimes(2);
  expect(list.mock.calls[1][1]).toMatchObject({ $filter: 'ContentChannelTypeId eq 13 and Id lt 3' });
  expect(authorize).toHaveBeenCalledTimes(1);
});

it('does not enumerate Rock channels without runsheet access', async () => {
  gate.mockReturnValueOnce({ allowed: false, error: 'No access' });
  await expect(readLiveNavigation('MNL')).resolves.toEqual([]);
  expect(list).not.toHaveBeenCalled();
});

it('distinguishes a denied channel from an uncertain authorization check', async () => {
  list.mockResolvedValueOnce([manila]).mockResolvedValueOnce([manila]);
  authorize.mockResolvedValueOnce({ allowed: false, error: 'No access', notFound: true })
    .mockResolvedValueOnce({ allowed: false, error: 'Could not verify access' });
  await expect(readLiveNavigation('MNL')).resolves.toEqual([]);
  await expect(readLiveNavigation('MNL')).rejects.toThrow('Could not verify live service windows.');
  expect(window).not.toHaveBeenCalled();
});

it('rejects an uncertain empty result when a window read fails transiently', async () => {
  list.mockResolvedValueOnce([manila]);
  authorize.mockResolvedValueOnce({
    allowed: true, channelName: manila.Name, canEdit: false, session: {} as never,
    actor: { personId: 1, displayName: 'Demo' },
  });
  window.mockRejectedValueOnce(new Error('Rock timed out'));
  await expect(readLiveNavigation('MNL')).rejects.toThrow('Could not verify live service windows.');
});

it('checks authorization uncached after fresh channel metadata does not match', async () => {
  list.mockResolvedValueOnce([manila]);
  const authorized = {
    allowed: true, channelName: manila.Name, canEdit: false, session: {} as never,
    actor: { personId: 1, displayName: 'Demo' },
  } as const;
  authorize.mockResolvedValueOnce(authorized)
    .mockResolvedValueOnce({ allowed: false, error: 'No access', notFound: true });
  window.mockResolvedValueOnce(null);

  await expect(readLiveNavigation('MNL')).resolves.toEqual([]);
  expect(authorize.mock.calls).toEqual([[1, POLL_ACCESS], [1]]);
  expect(window).toHaveBeenCalledTimes(1);
});

it('rejects the whole overlapping window set if one relevant service cannot be verified', async () => {
  const later = { Id: 2, Name: 'MNL Crowne // December 20, 2026 // 10:15AM' };
  list.mockResolvedValueOnce([manila, later]);
  authorize.mockImplementationOnce(async () => ({
    allowed: true, channelName: manila.Name, canEdit: false, session: {} as never,
    actor: { personId: 1, displayName: 'Demo' },
  })).mockImplementationOnce(async () => ({
    allowed: true, channelName: later.Name, canEdit: false, session: {} as never,
    actor: { personId: 1, displayName: 'Demo' },
  }));
  window.mockResolvedValueOnce({ start: 600, end: 660 }).mockRejectedValueOnce(new Error('Rock timed out'));

  await expect(readLiveNavigation('MNL')).rejects.toThrow('Could not verify live service windows.');
  expect(window).toHaveBeenCalledTimes(2);
});
