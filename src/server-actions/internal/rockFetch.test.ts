import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({
  assertAuthenticated: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
  bustRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));

import { assertAuthenticated } from '@/auth0-hooks/server/assertAuthenticated';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { revalidateTag } from 'next/cache';
import { bustRockObjectCache, readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { rockDelete, rockGet, rockGetPublic, rockPatch, rockPost, rockPut } from './rockFetch';

const caller = { personId: 1, personIds: [1] } as CallerSession;
const WRITES: [string, () => Promise<unknown>][] = [
  ['POST', () => rockPost('/Things', {})],
  ['PATCH', () => rockPatch('/Things/1', {})],
  ['PUT', () => rockPut('/Things/1')],
  ['DELETE', () => rockDelete('/Things/1')],
];

describe('rockFetch for a caller', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
    global.fetch = jest.fn(async () => new Response('', { status: 200 })) as any;
  });

  it.each(WRITES)('refuses a %s in the read lane before signing in or touching a cache', async (_method, write) => {
    await expect(runAsCaller(caller, write)).rejects.toThrow('Rock writes are not available on this path.');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(assertAuthenticated).not.toHaveBeenCalled();
    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(bustRockObjectCache).not.toHaveBeenCalled();
  });

  it.each(WRITES)('sends a %s in the write lane', async (method, write) => {
    await runAsCaller(caller, write, { writes: true });
    const sent = jest.mocked(global.fetch).mock.calls;
    expect(sent).toHaveLength(1);
    expect(sent[0][1]?.method).toBe(method);
  });

  it.each(WRITES)('clears both caches after a %s that Rock answers with no body, and answers null', async (_method, write) => {
    global.fetch = jest.fn(async () => new Response(null, { status: 204 })) as any;
    await expect(write()).resolves.toBeNull();
    expect(bustRockObjectCache).toHaveBeenCalledTimes(1);
    expect(jest.mocked(revalidateTag).mock.calls).toEqual([['rock:things'], ['rock:all']]);
  });

  it('clears no cache after a read that Rock answers with no body', async () => {
    await expect(rockGet('/Things')).resolves.toBeNull();
    expect(bustRockObjectCache).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each(['', 'not json', 'null', '{}', '"text"'])('validates list responses without caching %j', async (body) => {
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
    global.fetch = jest.fn(async () => new Response(body)) as any;
    await expect(rockGet('/Things', { secret: 'query' }, false, { mustBeList: true })).rejects.toThrow('invalid list for /Things');
    expect(writeRockObjectCache).not.toHaveBeenCalled();
  });

  it.each(['', 'not json', 'null', '{}', '"text"'])('validates public list responses without caching %j', async (body) => {
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
    global.fetch = jest.fn(async () => new Response(body)) as any;
    await expect(rockGetPublic('/Things', undefined, true, { mustBeList: true })).rejects.toThrow('invalid list for /Things');
    expect(writeRockObjectCache).not.toHaveBeenCalled();
    global.fetch = jest.fn(async () => new Response('[]')) as any;
    await expect(rockGetPublic('/Things', undefined, true, { mustBeList: true })).resolves.toEqual([]);
  });

  it('retries an invalid stored answer without Next cache and uses the fresh list', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(new Response('null') as never)
      .mockResolvedValueOnce(new Response('[1]') as never) as any;
    await expect(rockGet('/Things', undefined, false, { mustBeList: true })).resolves.toEqual([1]);
    const calls = jest.mocked(global.fetch).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][1]?.next).toBeDefined();
    expect(calls[1][1]).toMatchObject({ cache: 'no-store', signal: expect.any(AbortSignal) });
    expect(calls[1][1]?.next).toBeUndefined();
    expect(calls[1][1]?.signal).not.toBe(calls[0][1]?.signal);
    expect(writeRockObjectCache).toHaveBeenCalledWith('/Things', 'GET', undefined, [1]);
  });

  it('retries each invalid stored answer and never caches a failed fresh read', async () => {
    global.fetch = jest.fn(async () => new Response('null')) as any;
    for (let i = 0; i < 2; i++) {
      await expect(rockGet('/Things', undefined, false, { mustBeList: true })).rejects.toThrow('invalid list');
    }
    expect(global.fetch).toHaveBeenCalledTimes(4);
    expect(jest.mocked(global.fetch).mock.calls[3][1]?.cache).toBe('no-store');
    expect(writeRockObjectCache).not.toHaveBeenCalled();
  });

  it('does not retry an invalid no-store read and propagates a retry HTTP error', async () => {
    global.fetch = jest.fn(async () => new Response('null')) as any;
    await expect(rockGet('/Things', undefined, true, { mustBeList: true })).rejects.toThrow('invalid list');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    global.fetch = jest.fn().mockResolvedValueOnce(new Response('null') as never)
      .mockResolvedValueOnce(new Response('error', { status: 500 }) as never) as any;
    await expect(rockGet('/Things', undefined, false, { mustBeList: true })).rejects.toMatchObject({ status: 500 });
  });

  it('does not retry a list read after an HTTP error', async () => {
    global.fetch = jest.fn(async () => new Response('error', { status: 500 })) as any;
    await expect(rockGet('/Things', undefined, false, { mustBeList: true })).rejects.toMatchObject({ status: 500 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(jest.mocked(global.fetch).mock.calls[0][1]?.next).toBeDefined();
  });

  it('ignores a non-list cached value when a list is required', async () => {
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: true, value: null });
    global.fetch = jest.fn(async () => new Response('[]')) as any;
    await expect(rockGet('/Things', undefined, false, { mustBeList: true })).resolves.toEqual([]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('preserves non-list responses without the option', async () => {
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
    global.fetch = jest.fn(async () => new Response('not json')) as any;
    await expect(rockGet('/Things')).resolves.toBe('not json');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['/Attendances', () => rockPut('/Attendances/ScheduledPersonDecline', { attendanceId: 1 })],
    ['/AttendanceOccurrences', () => rockPost('/AttendanceOccurrences', {})],
  ])('purges the shared roster when a write to %s fails, answered or not, and for no other failure', async (path, write) => {
    const roster = [['rock:attendances'], ['rock:attendanceoccurrences']];
    for (const fail of [async () => new Response('busy', { status: 500 }), async () => { throw new Error('timed out'); }]) {
      global.fetch = jest.fn(fail) as any;
      jest.mocked(revalidateTag).mockClear();
      await expect(write()).rejects.toThrow();
      expect(jest.mocked(revalidateTag).mock.calls).toEqual(roster);
      jest.mocked(revalidateTag).mockClear();
      await expect(rockGet(path)).rejects.toThrow();
      await expect(rockPut('/Things/1')).rejects.toThrow();
      expect(revalidateTag).not.toHaveBeenCalled();
    }
  });

  it('reads in the read lane', async () => {
    await expect(runAsCaller(caller, () => rockGet('/Things'))).resolves.toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('bypasses Redis and Next data caches for GET and rockGetPublic when fresh is on', async () => {
    global.fetch = jest.fn(async () => new Response('[{"Id":1}]', { status: 200 })) as any;

    await runAsCaller(caller, () => rockGet('/Things'), { fresh: true });
    await runAsCaller(caller, () => rockGetPublic('/Things'), { fresh: true });

    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(writeRockObjectCache).not.toHaveBeenCalled();
    const calls = jest.mocked(global.fetch).mock.calls;
    expect(calls).toHaveLength(2);
    for (const [, init] of calls) {
      expect(init?.cache).toBe('no-store');
      expect(init?.next).toBeUndefined();
    }
  });

  it('reads the new value with fresh on and the cached value with fresh off without clearing cache', async () => {
    const cache = new Map<string, unknown>();
    jest.mocked(readRockObjectCache).mockImplementation(async (url) =>
      cache.has(url) ? { hit: true, value: cache.get(url) } : { hit: false },
    );
    jest.mocked(writeRockObjectCache).mockImplementation(async (url, _method, _params, value) => {
      cache.set(url, value);
    });

    let current = { Id: 1, Name: 'First' };
    global.fetch = jest.fn(async () => new Response(JSON.stringify(current), { status: 200 })) as any;

    await expect(runAsCaller(caller, () => rockGet('/Things/1'))).resolves.toEqual({ Id: 1, Name: 'First' });
    current = { Id: 1, Name: 'Second' };

    await expect(runAsCaller(caller, () => rockGet('/Things/1'), { fresh: false })).resolves.toEqual({ Id: 1, Name: 'First' });
    await expect(runAsCaller(caller, () => rockGet('/Things/1'), { fresh: true })).resolves.toEqual({ Id: 1, Name: 'Second' });
    expect(cache.get('/Things/1')).toEqual({ Id: 1, Name: 'First' });
    expect(bustRockObjectCache).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('bypasses Redis and Next data caches when noCache is true even with fresh off', async () => {
    global.fetch = jest.fn(async () => new Response('[{"Id":1}]', { status: 200 })) as any;

    await runAsCaller(caller, () => rockGet('/Things', undefined, true), { fresh: false });

    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(writeRockObjectCache).not.toHaveBeenCalled();
    const [, init] = jest.mocked(global.fetch).mock.calls[0];
    expect(init?.cache).toBe('no-store');
    expect(init?.next).toBeUndefined();
  });

  it('keeps concurrent callers with different fresh settings apart', async () => {
    const cache = new Map<string, unknown>([['/Things/1', { version: 'cached' }]]);
    jest.mocked(readRockObjectCache).mockImplementation(async (url) =>
      cache.has(url) ? { hit: true, value: cache.get(url) } : { hit: false },
    );
    global.fetch = jest.fn(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      return new Response(JSON.stringify({ version: 'live' }), { status: 200 });
    }) as any;

    const [freshResult, cachedResult] = await Promise.all([
      runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () => rockGet('/Things/1'), { fresh: true }),
      runAsCaller({ personId: 2, personIds: [2] } as CallerSession, () => rockGet('/Things/1'), { fresh: false }),
    ]);

    expect(freshResult).toEqual({ version: 'live' });
    expect(cachedResult).toEqual({ version: 'cached' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [, init] = jest.mocked(global.fetch).mock.calls[0];
    expect(init?.cache).toBe('no-store');
    expect(init?.next).toBeUndefined();
  });

  it('still uses Redis and Next data caches when fresh is off', async () => {
    global.fetch = jest.fn(async () => new Response('[{"Id":1}]', { status: 200 })) as any;

    await runAsCaller(caller, () => rockGet('/Things'), { fresh: false });

    expect(readRockObjectCache).toHaveBeenCalledTimes(1);
    expect(writeRockObjectCache).toHaveBeenCalledTimes(1);
    const [, init] = jest.mocked(global.fetch).mock.calls[0];
    expect(init?.cache).toBeUndefined();
    expect(init?.next).toMatchObject({ tags: ['rock:things', 'rock:all'] });
  });
});
