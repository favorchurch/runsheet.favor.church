import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
  bustRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));
import { fetchKidsScheduleIds } from './rockKidsSchedules';

describe('list responses', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  it.each(['', 'not json', 'null', '{}', '"text"'].flatMap((body) => ['/Categories','/Schedules'].map((path) => [body, path])))('rejects %j from %s', async (body, path) => {
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      const current = new URL(String(input)).pathname.replace(/^\/api/, '');
      return new Response(current === path ? body : JSON.stringify([{ Id: 644, ParentCategoryId: 171 }]));
    }) as typeof fetch;
    if (path === '/Categories') await expect(fetchKidsScheduleIds()).rejects.toThrow('invalid list for /Categories');
    if (path === '/Schedules') await expect(fetchKidsScheduleIds()).rejects.toThrow('invalid list for /Schedules');
  });
  it('accepts empty lists', async () => {
    global.fetch = jest.fn(async () => new Response('[]')) as typeof fetch;
    await expect(fetchKidsScheduleIds()).resolves.toEqual(new Set());
  });
});
