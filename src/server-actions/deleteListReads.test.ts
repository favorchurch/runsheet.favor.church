import { rockDeleteServiceRunsheet } from './rockDeleteServiceRunsheet';
import { createGlobalRunsheet } from './v3/global/createGlobalRunsheet';
import { globalEditor } from '@/lib/v3/services/testSessions';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn(async () => ({ ...globalEditor, personId: 1 })) }));
jest.mock('./runsheetAuthorization', () => ({ assertRunsheetEditAccess: jest.fn(async () => ({ allowed: true })) }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false }));
const release = jest.fn(async () => {});
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: jest.fn(async () => release) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({ readRockObjectCache: jest.fn(async () => ({ hit: false })), writeRockObjectCache: jest.fn(), bustRockObjectCache: jest.fn() }));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn(), revalidatePath: jest.fn() }));
jest.mock('./v3/global/rockGlobalSchedules', () => ({
  ...jest.requireActual<typeof import('./v3/global/rockGlobalSchedules')>('./v3/global/rockGlobalSchedules'),
  fetchGlobalSchedules: jest.fn(async () => [{ id: 1, name: 'Example', categoryId: 644, iCalendarContent: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T180000\r\nEND:VEVENT\r\nEND:VCALENDAR', weeklyTimeOfDay: null, effectiveStartDate: null, effectiveEndDate: null }]),
}));

const originalFetch = global.fetch;
beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); release.mockClear(); });
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

async function run(target: 'delete' | 'rollback', body: string, status = 200) {
  let reads = 0;
  let guidReads = 0;
  const deletes: string[] = [];
  global.fetch = jest.fn(async (url: any, init: any) => {
    const path = new URL(String(url)).pathname;
    if (init.method === 'DELETE') { deletes.push(path); return new Response(''); }
    if (path.endsWith('/ContentChannelItems')) { reads++; return new Response(body, { status }); }
    if (init.method === 'POST') return new Response('"bad"');
    if (String(url).includes('Guid+eq') || String(url).includes('Guid%20eq')) {
      guidReads++;
      if (guidReads === 2) return new Response('[{"Id":42,"Name":"Example"}]');
    }
    return new Response('[]');
  }) as any;
  const result = target === 'delete' ? await rockDeleteServiceRunsheet(42) : await createGlobalRunsheet({ scheduleId: 1, date: '2026-12-24', startFrom: { kind: 'empty' } });
  return { result, reads, deletes };
}

describe.each(['delete', 'rollback'] as const)('%s list', (target) => {
  it.each(['', 'not json', 'null', '{}', '"text"'])('stops on unusable body %s', async (body) => {
    const failed = await run(target, 'error', 500);
    const actual = await run(target, body);
    expect(failed.reads).toBe(1);
    expect(actual.reads).toBe(1);
    expect(actual.result).toEqual(failed.result);
    expect(actual.deletes).toEqual([]);
    if (target === 'delete') expect(release).toHaveBeenCalledTimes(2);
  });
  it.each([['[]', ['/ContentChannels/42']], ['[{"Id":10},{"Id":11}]', ['/ContentChannelItems/10', '/ContentChannelItems/11', '/ContentChannels/42']]])('deletes rows before channel for %s', async (body, paths) => {
    const actual = await run(target, body);
    expect(actual.reads).toBe(1);
    expect(actual.deletes.map(p => p.replace(/^.*(?=\/ContentChannel)/, ''))).toEqual(paths);
  });
});

import { rockCreateEventRunsheets } from './rockCreateEventRunsheets';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf } from '@/lib/v3/services/testSessions';
import { rockGetRunsheetDetails } from './rockGetRunsheetDetails';
import { duplicateServiceRunsheetInternal } from './internal/duplicateServiceRunsheet';
const sourceItems = [{ id: 7, title: 'Example item', order: 1 }];
jest.mock('./rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn(async () => ({ success: true, data: { items: sourceItems, columns: [] } })) }));
jest.mock('./internal/duplicateServiceRunsheet', () => ({ duplicateServiceRunsheetInternal: jest.fn(async () => ({ success: true, id: 43 })) }));

async function eventRun(body: string, later: boolean, status = 200) {
  jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
  jest.mocked(rockGetRunsheetDetails).mockClear();
  jest.mocked(duplicateServiceRunsheetInternal).mockClear();
  let reads = 0;
  let posts = 0;
  global.fetch = jest.fn(async (url: any, init: any) => {
    const u = new URL(String(url));
    if (init.method === 'POST') { posts++; return new Response('42'); }
    if (u.pathname.endsWith('/ContentChannels/42')) {
      reads++;
      if (later && reads === 1) return new Response('{"Id":42,"ForeignId":1}');
      return new Response(body, { status });
    }
    if (u.pathname.endsWith('/ContentChannels') && (u.searchParams.get('$filter') || '').includes('substringof(')) return new Response('[{"Id":42,"Name":"MNL Example Night // December 20, 2026 // 7PM"}]');
    return new Response('[]');
  }) as any;
  const promise = rockCreateEventRunsheets({ campus: 'MNL', title: 'Example Night', date: '2026-12-20', sessionTimes: ['7PM', '9PM'], copyFromFirst: true });
  await jest.runAllTimersAsync();
  const result = await promise;
  return { result, reads, posts, details: jest.mocked(rockGetRunsheetDetails).mock.calls.length, copies: jest.mocked(duplicateServiceRunsheetInternal).mock.calls.slice() };
}

describe.each([false, true])('source read after wait: %s', (later) => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it.each(['', 'not json', 'null', '[]', '"text"', '{"Id":43}'])('stops on unusable source %s', async body => {
    const failed = await eventRun('error', later, 500);
    const actual = await eventRun(body, later);
    expect(actual.reads).toBe(later ? 2 : 1);
    expect(actual.result).toEqual(failed.result);
    expect(actual.posts).toBe(0);
    expect(actual.details).toBe(0);
    expect(actual.copies).toHaveLength(0);
  });
  it.each([null, 0])('copies when the fill marker is %s', async marker => {
    const actual = await eventRun(JSON.stringify({ Id: 42, ForeignId: marker }), later);
    expect(actual.reads).toBeGreaterThanOrEqual(later ? 2 : 1);
    expect(actual.details).toBeGreaterThanOrEqual(1);
    expect(actual.copies).toHaveLength(1);
    expect(actual.copies[0][3]).toEqual(sourceItems);
    expect(actual.result.success).toBe(true);
  });
});
