import { rockDeleteServiceRunsheet } from './rockDeleteServiceRunsheet';
import { createGlobalRunsheet } from './v3/global/createGlobalRunsheet';
import { globalEditor, editorOf } from '@/lib/v3/services/testSessions';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockCreateEventRunsheets } from './rockCreateEventRunsheets';
import { duplicateServiceRunsheetInternal } from './internal/duplicateServiceRunsheet';
import { duplicateService } from '@/v3/actions/server/duplicateService';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn(async () => ({ ...globalEditor, personId: 1 })) }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false }));
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: jest.fn(async () => async () => {}) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({ readRockObjectCache: jest.fn(async () => ({ hit: false })), writeRockObjectCache: jest.fn(), bustRockObjectCache: jest.fn() }));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn(), revalidatePath: jest.fn() }));
jest.mock('./v3/global/rockGlobalSchedules', () => ({
  ...jest.requireActual<typeof import('./v3/global/rockGlobalSchedules')>('./v3/global/rockGlobalSchedules'),
  fetchGlobalSchedules: jest.fn(async () => [{ id: 1, name: 'Example', categoryId: 644, iCalendarContent: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T180000\r\nEND:VEVENT\r\nEND:VCALENDAR', weeklyTimeOfDay: null, effectiveStartDate: null, effectiveEndDate: null }]),
}));
jest.mock('./internal/createServiceRunsheet', () => ({ createServiceRunsheetInternal: jest.fn(async () => { await fetch('https://example.test/ContentChannels', { method: 'POST' }); return { success: true, id: 42 }; }) }));
jest.mock('./internal/duplicateServiceRunsheet', () => ({ duplicateServiceRunsheetInternal: jest.fn(async () => { await fetch('https://example.test/ContentChannels', { method: 'POST' }); return { success: true, id: 43 }; }) }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ ...jest.requireActual('@/server-actions/v3/internal/channelAccess'), requireV3ChannelViewAccess: jest.fn(async () => ({ allowed: true })) }));
jest.mock('@/server-actions/rockDuplicateServiceRunsheet', () => ({ rockDuplicateServiceRunsheet: jest.fn(async () => { await fetch('https://example.test/ContentChannels', { method: 'POST' }); return { success: true, id: 43 }; }) }));
const originalFetch = global.fetch;
beforeEach(() => { jest.mocked(getRockSession).mockResolvedValue({ ...globalEditor, personId: 1 } as never); jest.spyOn(console, 'error').mockImplementation(() => {}); jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

async function run(target: 'channel' | 'delete' | 'rollback', body: string, status = 200) {
  let guidReads = 0;
  let deletes = 0;
  let posts = 0;
  global.fetch = jest.fn(async (url: any, init: any) => {
    const path = new URL(String(url)).pathname;
    if (init.method === 'DELETE') { deletes++; return new Response(''); }
    if (init.method === 'POST') { posts++; return new Response('"bad"'); }
    if (path.endsWith('/ContentChannels/42')) return target === 'channel' ? new Response(body, { status }) : new Response('{"Id":42,"Name":"MNL Example // December 20, 2026 // 7PM","ContentChannelTypeId":13}');
    if (path.endsWith('/ContentChannelItems')) return target !== 'channel' ? new Response(body, { status }) : new Response('[]');
    if (String(url).includes('Guid+eq') || String(url).includes('Guid%20eq')) {
      guidReads++;
      if (guidReads === 2) return new Response('[{"Id":42,"Name":"Example"}]');
    }
    return new Response('[]');
  }) as any;
  const result = target === 'rollback' ? await createGlobalRunsheet({ scheduleId: 1, date: '2026-12-24', startFrom: { kind: 'empty' } }) : await rockDeleteServiceRunsheet(42);
  return { result, deletes, posts };
}

describe('channel authorization read', () => {
  it.each(['', 'not json', 'null', '[]', '{}', '{"Id":43,"ContentChannelTypeId":13}'])('rejects %s like a 500', async body => {
    const failed = await run('channel', 'error', 500);
    const actual = await run('channel', body);
    expect(actual).toEqual(failed);
    expect(actual.result).toMatchObject({ success: false });
    expect(actual.deletes).toBe(0);
    expect(actual.posts).toBe(0);
  });
  it('accepts a genuine 404 as already deleted', async () => {
    const actual = await run('channel', 'missing', 404);
    expect(actual.result).toEqual({ success: true });
    expect(actual.deletes).toBe(0);
    expect(actual.posts).toBe(0);
  });
  it('accepts a channel response with no Id', async () => {
    const actual = await run('channel', '{"Name":"MNL Example // December 20, 2026 // 7PM","ContentChannelTypeId":13}');
    expect(actual.result).toEqual({ success: true });
    expect(actual.deletes).toBe(1);
    expect(actual.posts).toBe(0);
  });
});

describe.each(['delete', 'rollback'] as const)('%s rows', target => {
  it.each(['', 'not json', 'null', '{}'])('rejects malformed list %s', async body => {
    const failed = await run(target, 'error', 500);
    const actual = await run(target, body);
    expect(actual).toEqual(failed);
    expect(actual.deletes).toBe(0);
    expect(actual.posts).toBe(target === 'rollback' ? 1 : 0);
  });
  it('deletes the channel for an empty list', async () => {
    const actual = await run(target, '[]');
    expect(actual.deletes).toBe(1);
  });
  it.each(['{}', '{"Id":0}', '{"Id":"10"}', 'null'])('rejects invalid row %s before deleting a good row', async row => {
    const failed = await run(target, 'error', 500);
    const actual = await run(target, `[{"Id":10},${row}]`);
    expect(actual).toEqual(failed);
    expect(actual.deletes).toBe(0);
  });
});

async function runCopy(target: string, body: string, status: number, existing: boolean, sessionTimes = ['7PM', '9PM']) {
  jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
  let posts = 0, deletes = 0;
  jest.mocked(duplicateServiceRunsheetInternal).mockClear();
  global.fetch = jest.fn(async (url: any, init: any) => {
    const u = new URL(String(url));
    if (init.method === 'POST') { posts++; return new Response('42'); }
    if (init.method === 'DELETE') { deletes++; return new Response(''); }
    if (u.pathname.endsWith('/ContentChannels/42')) return new Response(JSON.stringify({ Id: 42, Name: 'MNL Example Night // December 20, 2026 // 7PM', ContentChannelTypeId: 13, ForeignId: 0 }));
    if (u.pathname.endsWith('/' + target)) return new Response(body, { status });
    if (existing && u.pathname.endsWith('/ContentChannels') && (u.searchParams.get('$filter') || '').includes('substringof(')) return new Response('[{"Id":42,"Name":"MNL Example Night // December 20, 2026 // 7PM"}]');
    return new Response('[]');
  }) as any;
  const result = await rockCreateEventRunsheets({ campus: 'MNL', title: 'Example Night', date: '2026-12-20', sessionTimes, copyFromFirst: true });
  return { result, posts, deletes, copies: jest.mocked(duplicateServiceRunsheetInternal).mock.calls.slice() };
}

it('does not create later sessions when the seed cannot be read', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const actual = await runCopy('Attributes', 'error', 500, false, ['7PM', '9PM', '11PM']);
  expect(actual.result.sessions.filter(s => s.status === 'created')).toHaveLength(1);
  expect(actual.result.sessions.filter(s => s.status === 'failed')).toHaveLength(2);
  expect(actual.posts).toBe(1);
  expect(actual.deletes).toBe(0);
});

it('reports success when every session already exists and the first cannot be read', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const actual = await runCopy('ContentChannelItems', '', 200, true, ['7PM']);
  expect(actual.result.success).toBe(true);
  expect(actual.result.sessions).toEqual([expect.objectContaining({ status: 'existing', id: 42 })]);
  expect(actual.posts).toBe(0);
  expect(actual.deletes).toBe(0);
});

describe.each(['Attributes', 'ContentChannelItems'])('%s source list', target => {
  it.each([true, false])('rejects unusable responses with existing=%s', async existing => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const failed = await runCopy(target, 'error', 500, existing);
    for (const body of ['', 'not json', 'null', '{}']) {
      const actual = await runCopy(target, body, 200, existing);
      expect(actual.result).toEqual(failed.result);
      expect(actual.result.sessions[0]).toEqual(expect.objectContaining({ status: existing ? 'existing' : 'created', id: 42 }));
      expect(actual.result.sessions[1]).toEqual(expect.objectContaining({ status: 'failed', error: 'The first session could not be read. Try again shortly.' }));
      expect(actual.result.sessions[1].id).toBeUndefined();
      expect(actual.posts).toBe(existing ? 0 : 1);
      expect(actual.deletes).toBe(0);
      expect(actual.copies).toHaveLength(0);
    }
  });
  it('copies a source row', async () => {
    const actual = await runCopy('ContentChannelItems', '[{"Id":7,"Title":"Example item","Order":1}]', 200, true);
    expect(actual.result.success).toBe(true);
    expect(actual.copies).toHaveLength(1);
    expect(actual.copies[0][3]).toEqual(expect.arrayContaining([expect.objectContaining({ id: 7 })]));
    expect(actual.posts).toBe(1);
    expect(actual.deletes).toBe(0);
  });
  it('copies an empty source', async () => {
    const actual = await runCopy(target, '[]', 200, true);
    expect(actual.result.success).toBe(true);
    expect(actual.copies).toHaveLength(1);
    expect(actual.copies[0][3]).toEqual([]);
    expect(actual.posts).toBe(1);
    expect(actual.deletes).toBe(0);
  });
});

async function runDuplicate(body: string, status = 200) {
  jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
  let posts = 0, deletes = 0;
  global.fetch = jest.fn(async (url: any, init: any) => {
    if (init.method === 'POST') { posts++; return new Response('43'); }
    if (init.method === 'DELETE') { deletes++; return new Response(''); }
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/ContentChannels')) return new Response(body, { status });
    if (path.endsWith('/ContentChannels/42')) return new Response('{"Id":42,"Name":"MNL Example // December 20, 2026 // 7PM","ContentChannelTypeId":13}');
    return new Response('[]');
  }) as any;
  const result = await duplicateService({ channelId: 42, name: 'MNL Example // December 30, 2026 // 11AM' });
  return { result, posts, deletes };
}
describe('duplicate list reads', () => {
  it.each(['', 'not json', 'null', '{}'])('rejects unusable list %s', async body => {
    const failed = await runDuplicate('error', 500);
    const actual = await runDuplicate(body);
    expect(actual).toEqual(failed);
    expect(actual.posts).toBe(0);
    expect(actual.deletes).toBe(0);
  });
  it('copies when the list is empty', async () => {
    const actual = await runDuplicate('[]');
    expect(actual.result).toEqual({ success: true, channelId: 43 });
    expect(actual.posts).toBe(1);
    expect(actual.deletes).toBe(0);
  });
});
