import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
  bustRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));
import { fetchGrowSchedules } from './rockGrowSchedules';

describe('list responses', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  it.each(['', 'not json', 'null', '{}', '"text"'])('rejects %j from /Schedules', async (body) => {
    global.fetch = jest.fn(async () => new Response(body)) as typeof fetch;
    await expect(fetchGrowSchedules()).rejects.toThrow('invalid list for /Schedules');
  });
  it('accepts empty lists', async () => {
    global.fetch = jest.fn(async () => new Response('[]')) as typeof fetch;
    await expect(fetchGrowSchedules()).resolves.toEqual([]);
  });
});
