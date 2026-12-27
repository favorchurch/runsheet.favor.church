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
import { bustRockObjectCache, readRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { rockDelete, rockGet, rockPatch, rockPost, rockPut } from './rockFetch';

const caller = (writes?: boolean) => ({ personId: 1, personIds: [1], writes }) as CallerSession;
const WRITES: [string, () => Promise<unknown>][] = [
  ['POST', () => rockPost('/Things', {})],
  ['PATCH', () => rockPatch('/Things/1', {})],
  ['PUT', () => rockPut('/Things/1')],
  ['DELETE', () => rockDelete('/Things/1')],
];

describe('rockFetch for a caller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(async () => new Response('', { status: 200 })) as any;
  });

  it.each(WRITES)('refuses a %s in the read lane before signing in or touching a cache', async (_method, write) => {
    await expect(runAsCaller(caller(), write)).rejects.toThrow('Rock writes are not available on this path.');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(assertAuthenticated).not.toHaveBeenCalled();
    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(bustRockObjectCache).not.toHaveBeenCalled();
  });

  it.each(WRITES)('sends a %s in the write lane', async (method, write) => {
    await runAsCaller(caller(true), write);
    const sent = jest.mocked(global.fetch).mock.calls;
    expect(sent).toHaveLength(1);
    expect(sent[0][1]?.method).toBe(method);
  });

  it('reads in the read lane', async () => {
    await expect(runAsCaller(caller(), () => rockGet('/Things'))).resolves.toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
