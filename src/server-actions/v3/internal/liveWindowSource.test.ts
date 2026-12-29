import { unstable_cache } from 'next/cache';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { loadChannelWindow, readLiveWindow, serviceWindowFromTimingRows } from './liveWindowSource';

jest.mock('server-only', () => ({}));
jest.mock('next/cache', () => ({ unstable_cache: jest.fn((fn: unknown) => fn) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGetPublic: jest.fn() }));

const name = 'MNL Crowne // December 20, 2026 // 10AM';
const rock = jest.mocked(rockGetPublic);

beforeEach(() => { rock.mockReset(); });

it('derives the same start and end without loading roster, notes, people, or a full plan', async () => {
  const access = { allowed: true, channelName: name, canEdit: true, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  rock.mockResolvedValueOnce({ Name: name, ForeignKey: '9:30:00 AM', ContentChannelTypeId: 13 });
  rock.mockResolvedValueOnce([
    { Id: 1, Title: 'Welcome', AttributeValues: { DURATION: { Value: '15' } } },
    { Id: 2, Title: 'Fall back title', AttributeValues: { ACTIVITYTITLE: { Value: 'Roster: Captain' }, DURATION: { Value: '60' } } },
    { Id: 3, Title: 'Song', AttributeValues: { DURATION: { Value: '5.5' } } },
    { Id: 4, Title: 'Closing', AttributeValues: { DURATION: { Value: '-8' } } },
  ]);
  expect(await readLiveWindow(42, 'MNL', access)).toEqual({ start: 570, end: 590.5 });
  expect(rock.mock.calls.map(([path]) => path)).toEqual(['/ContentChannels/42', '/ContentChannelItems']);
});

it('refuses a runsheet of another campus before reading anything', async () => {
  const access = { allowed: true, channelName: name, canEdit: true, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  await expect(readLiveWindow(42, 'BNE', access)).resolves.toBeNull();
  expect(rock).not.toHaveBeenCalled();
});

it('reads the window of a runsheet with no campus, uncached, only under the authorized name', async () => {
  const global = 'Global Prayer Night // December 20, 2026 // 6PM';
  jest.mocked(unstable_cache).mockClear();
  rock.mockResolvedValueOnce({ Name: global, ContentChannelTypeId: 13 });
  rock.mockResolvedValueOnce([{ Id: 1, Title: 'Welcome', AttributeValues: { DURATION: { Value: '30' } } }]);
  await expect(loadChannelWindow(42, global)).resolves.toEqual({ start: 1020, end: 1050 });
  expect(unstable_cache).not.toHaveBeenCalled();
  rock.mockResolvedValueOnce({ Name: global, ContentChannelTypeId: 13 });
  await expect(loadChannelWindow(42, name)).resolves.toBeNull();
});

it('fails on an answer with another Id, and asks Rock for the Id to compare', async () => {
  rock.mockResolvedValueOnce({ Id: 43, Name: name, ContentChannelTypeId: 13 });
  await expect(loadChannelWindow(42, name)).rejects.toThrow('Invalid Rock response: /ContentChannels/42');
  expect(rock).toHaveBeenCalledTimes(1);
  expect((rock.mock.calls[0][1] as { $select: string }).$select.split(',')).toContain('Id');
  rock.mockResolvedValueOnce({ Id: 42, Name: name, ContentChannelTypeId: 13 }).mockResolvedValueOnce([]);
  await expect(loadChannelWindow(42, name)).resolves.not.toBeNull();
  rock.mockResolvedValueOnce(null);
  await expect(loadChannelWindow(42, name)).resolves.toBeNull();
});

it('does not give empty sheets a running period', () => {
  expect(serviceWindowFromTimingRows({ Name: name }, [])).toEqual({ start: 540, end: 540 });
});

it('does not request timing rows when fresh metadata no longer matches the authorized name', async () => {
  const access = { allowed: true, channelName: name, canEdit: false, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  rock.mockResolvedValueOnce({
    Name: 'MNL Another Service // December 20, 2026 // 10AM',
    ForeignKey: '9:30:00 AM',
    ContentChannelTypeId: 13,
  });
  await expect(readLiveWindow(42, 'MNL', access)).resolves.toBeNull();
  expect(rock.mock.calls.map(([path]) => path)).toEqual(['/ContentChannels/42']);
});
