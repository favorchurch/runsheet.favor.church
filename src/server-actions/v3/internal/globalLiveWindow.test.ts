import { unstable_cache } from 'next/cache';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { readGlobalLiveWindow } from './globalLiveWindow';

jest.mock('next/cache', () => ({ unstable_cache: jest.fn((fn: unknown) => fn) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGetPublic: jest.fn() }));

const title = 'Global Prayer Night // December 27, 2026 // 6PM';
const rock = jest.mocked(rockGetPublic);
const cache = jest.mocked(unstable_cache);
const access = (channelName: string) =>
  ({ allowed: true, channelName, canEdit: false, session: {} as never, actor: { personId: 1, displayName: 'Demo' } }) as const;

function answer() {
  rock.mockResolvedValueOnce({ Name: title, ContentChannelTypeId: 13 });
  rock.mockResolvedValueOnce([{ Id: 1, Title: 'Welcome', AttributeValues: { DURATION: { Value: '30' } } }]);
}

beforeEach(() => {
  rock.mockReset();
  cache.mockClear();
});

it('reads a Global window in Manila time, cached under its own key and the channel’s tag', async () => {
  answer();
  await expect(readGlobalLiveWindow(42, access(title))).resolves.toEqual({ start: 1020, end: 1050 });
  expect(cache).toHaveBeenCalledWith(expect.any(Function), ['v3-global-live-window'], expect.objectContaining({ tags: [expect.stringContaining('42')] }));
});

it('takes a Global title and no other, before reading anything', async () => {
  for (const name of ['MNL Crowne // December 27, 2026 // 10AM', 'MNL Global Night // December 27, 2026 // 6PM', 'Prayer Night // December 27, 2026']) {
    await expect(readGlobalLiveWindow(42, access(name))).resolves.toBeNull();
  }
  expect(rock).not.toHaveBeenCalled();
  expect(cache).not.toHaveBeenCalled();
});

it('goes past the cache for a fresh read', async () => {
  answer();
  const caller = { personId: 1, personIds: [1] } as CallerSession;
  await expect(runAsCaller(caller, () => readGlobalLiveWindow(42, access(title)), { fresh: true })).resolves.toEqual({ start: 1020, end: 1050 });
  expect(cache).not.toHaveBeenCalled();
});
