import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
  bustRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));
import { fetchGlobalSchedules, fetchGlobalScheduleIds } from './rockGlobalSchedules';

describe('list responses', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  it.each(['', 'not json', 'null', '{}', '"text"'].flatMap((body) => ['/Categories','/Schedules'].map((path) => [body, path])))('rejects %j from %s', async (body, path) => {
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      const current = new URL(String(input)).pathname.replace(/^\/api/, '');
      return new Response(current === path ? body : JSON.stringify([{ Id: 644, ParentCategoryId: 171 }]));
    }) as typeof fetch;
    if (path === '/Categories') await expect(fetchGlobalSchedules()).rejects.toThrow('invalid list for /Categories');
    if (path === '/Schedules') await expect(fetchGlobalSchedules()).rejects.toThrow('invalid list for /Schedules');
    await expect(fetchGlobalScheduleIds()).rejects.toThrow(`invalid list for ${path}`);
  });
  it('accepts empty lists', async () => {
    global.fetch = jest.fn(async () => new Response('[]')) as typeof fetch;
    await expect(fetchGlobalSchedules()).resolves.toEqual([]);
    await expect(fetchGlobalScheduleIds()).resolves.toEqual(new Set());
  });
});
