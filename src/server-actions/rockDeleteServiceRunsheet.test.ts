import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { rockDelete, rockGet } from '@/server-actions/internal/rockFetch';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE } from '@/server-actions/internal/writeLock';
import { fakeRedis } from '@/server-actions/v3/plan/__fixtures__/fakeRedis';
import { rockDeleteServiceRunsheet } from './rockDeleteServiceRunsheet';

jest.mock('@/server-actions/internal/redisClient', () =>
  jest.requireActual<typeof import('@/server-actions/v3/plan/__fixtures__/fakeRedis')>('@/server-actions/v3/plan/__fixtures__/fakeRedis').fakeRedisClient,
);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockDelete: jest.fn() }));
jest.mock('@/v3/actions/server/invalidateService', () => ({ invalidateServiceCaches: jest.fn() }));

const CHANNEL = 42;
const KEY = `runsheet:v3:field:${CHANNEL}:0:section-change`;
const editor = {
  rolesMap: { editor: ['7001'], viewer: ['7001'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
} as any;
const assistant: CallerSession = { ...editor, personId: 1, personIds: [1] };

const requests = fakeRedis.log;
const writes = () => requests.filter((request) => request.startsWith('DELETE '));
const FULL_DELETE = [
  `GET /ContentChannels/${CHANNEL}`,
  'GET /ContentChannelItems',
  'DELETE /ContentChannelItems/1',
  'DELETE /ContentChannelItems/2',
  `DELETE /ContentChannels/${CHANNEL}`,
];
/** With Redis, everything after the access check happens under the lock. */
const LOCKED_DELETE = [FULL_DELETE[0], `lock ${KEY}`, ...FULL_DELETE.slice(1), `unlock ${KEY}`];
const rockRequests = () => requests.filter((entry) => !/^(un)?lock /.test(entry));
const tick = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  fakeRedis.reset();
  fakeRedis.enabled = false;
  jest.mocked(getRockSession).mockResolvedValue(editor);
  jest.mocked(rockGet).mockImplementation((async (url: string) => {
    requests.push(`GET ${url}`);
    return url === '/ContentChannelItems'
      ? [{ Id: 1 }, { Id: 2 }]
      : { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 };
  }) as any);
  jest.mocked(rockDelete).mockImplementation((async (url: string) => {
    requests.push(`DELETE ${url}`);
  }) as any);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each([
  ['with Redis', true],
  ['without Redis', false],
])('the runsheet lock %s', (_label, enabled) => {
  beforeEach(() => {
    fakeRedis.enabled = enabled;
  });

  it('deletes under a free lock and lets it go', async () => {
    await expect(rockDeleteServiceRunsheet(CHANNEL)).resolves.toEqual({ success: true });

    expect(requests).toEqual(enabled ? LOCKED_DELETE : FULL_DELETE);
    const after = await acquireFieldLock(CHANNEL, 0, 'section-change');
    expect(after).not.toBeNull();
    await after?.();
  });

  it('lets the lock go when a delete fails part way', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(rockDelete).mockRejectedValueOnce(new Error('Rock API error: 500') as never);

    await expect(rockDeleteServiceRunsheet(CHANNEL)).resolves.toEqual({
      success: false,
      error: 'Failed to delete runsheet. Some rows may have been removed; please try deleting again.',
    });
    const after = await acquireFieldLock(CHANNEL, 0, 'section-change');
    expect(after).not.toBeNull();
    await after?.();
  });

  it('waits while Save holds the lock', async () => {
    const save = (await acquireFieldLock(CHANNEL, 0, 'section-change'))!;

    const pending = rockDeleteServiceRunsheet(CHANNEL);
    await tick();
    expect(writes()).toEqual([]);

    await save();
    await expect(pending).resolves.toEqual({ success: true });
    expect(rockRequests()).toEqual(FULL_DELETE);
  });

  it('keeps Save waiting until it has finished', async () => {
    let finish = () => {};
    jest.mocked(rockDelete).mockImplementation((async (url: string) => {
      if (url === `/ContentChannels/${CHANNEL}`) await new Promise<void>((resolve) => (finish = resolve));
      requests.push(`DELETE ${url}`);
    }) as any);
    const pending = rockDeleteServiceRunsheet(CHANNEL);
    await tick();

    let saveLocked = false;
    const save = acquireFieldLock(CHANNEL, 0, 'section-change').then((lock) => {
      saveLocked = true;
      return lock;
    });
    await tick();
    expect(saveLocked).toBe(false);

    finish();
    const lock = await save;
    expect(lock).not.toBeNull();
    expect(rockRequests()).toEqual(FULL_DELETE);
    await lock?.();
    await expect(pending).resolves.toEqual({ success: true });
  });

  it('writes nothing and says why when the lock stays held', async () => {
    const save = (await acquireFieldLock(CHANNEL, 0, 'section-change'))!;
    jest.useFakeTimers();

    const pending = rockDeleteServiceRunsheet(CHANNEL);
    await jest.advanceTimersByTimeAsync(6000);

    await expect(pending).resolves.toEqual({ success: false, error: WRITE_LOCK_BUSY_MESSAGE });
    expect(writes()).toEqual([]);
    await save();
  });
});

describe('a caller who may not write', () => {
  beforeEach(() => {
    fakeRedis.enabled = true;
  });

  it('is refused before any lock or request', async () => {
    const result = await runAsCaller(assistant, () => rockDeleteServiceRunsheet(CHANNEL));

    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(requests).toEqual([]);
  });

  it('is not told a runsheet that is already gone was deleted', async () => {
    jest.mocked(rockGet).mockRejectedValue(new Error('Rock API error: 404 Not Found'));

    const result = await runAsCaller(assistant, () => rockDeleteServiceRunsheet(CHANNEL));

    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    await expect(rockDeleteServiceRunsheet(CHANNEL)).resolves.toEqual({ success: true });
  });
});

describe('with Redis down', () => {
  beforeEach(() => {
    Object.assign(fakeRedis, { enabled: true, down: true });
  });

  it('still deletes for the website, sending the same requests', async () => {
    await expect(rockDeleteServiceRunsheet(CHANNEL)).resolves.toEqual({ success: true });

    expect(requests).toEqual(FULL_DELETE);
  });

  it('refuses an assistant and writes nothing', async () => {
    const result = await runAsCaller(assistant, () => rockDeleteServiceRunsheet(CHANNEL), { writes: true });

    expect(result).toEqual({ success: false, error: WRITE_LOCK_UNAVAILABLE_MESSAGE });
    expect(writes()).toEqual([]);
  });
});
