import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { rockEnsureRunsheetTemplate } from './rockEnsureRunsheetTemplate';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn(async () => ({})) }));
jest.mock('./runsheetAuthorization', () => ({ assertRunsheetEditAccess: jest.fn(async () => ({ allowed: true })) }));
jest.mock('./rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn(async () => ({ success: true })) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({ readRockObjectCache: jest.fn(async () => ({ hit: false })), writeRockObjectCache: jest.fn(), bustRockObjectCache: jest.fn() }));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn(), revalidatePath: jest.fn() }));

describe('template list read', () => {
  let quiet: { mockRestore: () => void };
  beforeEach(() => { quiet = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { quiet.mockRestore(); });
  async function run(body: string, status = 200) {
    const fetcher = jest.fn(async (_url: any, init: any) => new Response(init.method === 'POST' ? '42' : body, { status: init.method === 'POST' ? 200 : status }));
    global.fetch = fetcher as any;
    const result = await rockEnsureRunsheetTemplate('MNL');
    return { result, reads: fetcher.mock.calls.filter((call: any[]) => call[1].method === 'GET').length, posts: fetcher.mock.calls.filter((call: any[]) => call[1].method === 'POST') };
  }
  it.each([['empty', ''], ['invalid', 'not json'], ['null', 'null'], ['object', '{}'], ['string', '"text"']])('stops on %s', async (_label, body) => {
    const failed = await run('error', 500);
    const actual = await run(body);
    expect(actual.reads).toBeGreaterThanOrEqual(1);
    expect(actual.reads).toBeLessThanOrEqual(2);
    expect(actual.result).toEqual(failed.result);
    expect(actual.posts).toHaveLength(0);
  });
  it('creates on an empty list', async () => {
    const actual = await run('[]');
    expect(actual.result).toEqual({ success: true, id: 42 });
    expect(actual.posts).toHaveLength(1);
  });
});

jest.mock('./rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn(async () => ({ success: true, data: { items: [] } })) }));
jest.mock('./rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn(async () => ({})) }));
import { createServiceRunsheetInternal } from './internal/createServiceRunsheet';

describe('service runsheet list read', () => {
  async function run(body: string, status = 200) {
    const fetcher = jest.fn(async (_url: any, init: any) => new Response(init.method === 'POST' ? '42' : String(_url).includes('Master') ? '[{"Id":1}]' : body, { status: init.method === 'POST' || String(_url).includes('Master') ? 200 : status }));
    global.fetch = fetcher as any;
    const result = await createServiceRunsheetInternal('MNL Example // January 1, 2027 // 9AM', 13, undefined, { skipIfExists: true });
    return { result, reads: fetcher.mock.calls.filter((call: any[]) => call[1].method === 'GET' && !String(call[0]).includes('Master')).length, posts: fetcher.mock.calls.filter((call: any[]) => call[1].method === 'POST') };
  }
  it.each([['empty', ''], ['invalid', 'not json'], ['null', 'null'], ['object', '{}'], ['string', '"text"']])('stops on %s', async (_label, body) => {
    const failed = await run('error', 500);
    const actual = await run(body);
    expect(actual.reads).toBe(1);
    expect(actual.result).toEqual(failed.result);
    expect(actual.posts).toHaveLength(0);
  });
  it('creates on an empty list', async () => {
    const actual = await run('[]');
    expect(actual.result).toMatchObject({ success: true, id: 42 });
    expect(actual.posts).toHaveLength(1);
  });
});

jest.mock('./v3/services/createLease', () => ({ claimLease: jest.fn(async () => ({ status: 'held', lease: { renew: async () => 'ok', release: async () => {} } })) }));
jest.mock('./rockCreateServiceRunsheet', () => ({ rockCreateServiceRunsheet: jest.fn(async () => ({ success: true, id: 7001 })) }));
import { createService } from './v3/services/createService';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf } from '@/lib/v3/services/testSessions';

describe('new service list reads', () => {
  async function run(target: 'channels' | 'schedules', body: string, status = 200) {
    jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
    const fetcher = jest.fn(async (url: any, init: any) => {
      const match = target === 'channels' ? String(url).includes('/ContentChannels') : String(url).includes('/Schedules');
      return new Response(init.method === 'POST' ? '901' : match ? body : '[]', { status: init.method === 'POST' || !match ? 200 : status });
    });
    global.fetch = fetcher as any;
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: { name: 'Example Service', repeats: 'once', startTime: '18:00', endTime: '19:30' } });
    const reads = fetcher.mock.calls.filter((call: any[]) => call[1].method === 'GET' && String(call[0]).includes(target === 'channels' ? '/ContentChannels' : '/Schedules')).length;
    return { result, reads, posts: fetcher.mock.calls.filter((call: any[]) => call[1].method === 'POST') };
  }
  it.each(['channels', 'schedules'] as const)('stops on malformed %s', async (target) => {
    const failed = await run(target, 'error', 500);
    for (const body of ['', 'not json', 'null', '{}', '"text"']) {
      const actual = await run(target, body);
      expect(actual.reads).toBe(1);
      expect(actual.result).toEqual(failed.result);
      expect(actual.posts).toHaveLength(0);
    }
  });
  it('creates a schedule on empty lists', async () => {
    const actual = await run('channels', '[]');
    expect(actual.result).toMatchObject({ ok: true, scheduleCreated: true });
    expect(actual.posts).toHaveLength(1);
  });
});

jest.mock('./v3/global/rockGlobalSchedules', () => ({
  ...jest.requireActual<typeof import('./v3/global/rockGlobalSchedules')>('./v3/global/rockGlobalSchedules'),
  fetchGlobalSchedules: jest.fn(async () => [{ id: 1, name: 'Example', categoryId: 644, iCalendarContent: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T180000\r\nEND:VEVENT\r\nEND:VCALENDAR', weeklyTimeOfDay: null, effectiveStartDate: null, effectiveEndDate: null }]),
}));
import { createGlobalRunsheet } from './v3/global/createGlobalRunsheet';
import { globalEditor } from '@/lib/v3/services/testSessions';

describe('global list reads', () => {
  async function run(target: 'guid' | 'title' | 'recovery', body: string, status = 200) {
    jest.mocked(getRockSession).mockResolvedValue({ ...globalEditor, personId: 1 } as never);
    let guidReads = 0;
    let hits = 0;
    let posts = 0;
    global.fetch = jest.fn(async (url: any, init: any) => {
      if (init.method === 'POST') {
        posts++;
        return new Response(target === 'recovery' ? 'error' : '42', { status: target === 'recovery' ? 500 : 200 });
      }
      const filter = new URL(String(url)).searchParams.get('$filter') || '';
      const guid = filter.includes('Guid eq');
      if (guid) guidReads++;
      const hit = target === 'guid' ? guid : target === 'title' ? !guid : guid && guidReads === 2;
      if (hit) { hits++; return new Response(body, { status }); }
      return new Response('[]');
    }) as any;
    const result = await createGlobalRunsheet({ scheduleId: 1, date: '2026-12-24', startFrom: { kind: 'empty' } });
    return { result, hits, posts };
  }
  it.each(['guid', 'title'] as const)('%s stops for invalid lists', async (target) => {
    const failed = await run(target, 'error', 500);
    expect(failed.hits).toBe(1);
    for (const body of ['', 'not json', 'null', '{}', '"text"']) {
      const actual = await run(target, body);
      expect(actual.hits).toBe(1);
      expect(actual.result).toEqual(failed.result);
      expect(actual.posts).toBe(0);
    }
  });
  it('creates from empty lists', async () => {
    const actual = await run('guid', '[]');
    expect(actual.result).toMatchObject({ ok: true });
    expect(actual.posts).toBe(1);
  });
  it.each(['', 'not json', 'null', '{}', '"text"'])('fails after a failed POST and unusable recovery %s', async (body) => {
    const failed = await run('recovery', 'error', 500);
    const actual = await run('recovery', body);
    expect(actual.hits).toBe(1);
    expect(actual.result).toEqual(failed.result);
    expect(actual.result).toMatchObject({ ok: false });
    expect(actual.posts).toBe(1);
  });
});

import { rockCreateEventRunsheets } from './rockCreateEventRunsheets';

describe('event list reads', () => {
  async function run(target: 'date' | 'recent' | 'guid' | 'recovery', body: string, status = 200) {
    jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
    let hits = 0;
    let posts = 0;
    global.fetch = jest.fn(async (url: any, init: any) => {
      const u = new URL(String(url));
      if (init.method === 'POST') {
        posts++;
        return new Response(target === 'recovery' ? 'error' : '42', { status: target === 'recovery' ? 500 : 200 });
      }
      if (init.method !== 'GET') return new Response('');
      const filter = u.searchParams.get('$filter') || '';
      const guid = filter.includes('Guid eq');
      const hit = target === 'date' ? filter.includes('substringof(') : target === 'recent' ? u.searchParams.get('$orderby') === 'Id desc' : target === 'guid' ? guid : guid && posts > 0;
      if (hit) { hits++; return new Response(body, { status }); }
      return new Response(filter.includes('Master') ? '[{"Id":1}]' : '[]');
    }) as any;
    const result = await rockCreateEventRunsheets({ campus: 'MNL', title: 'Example Night', date: '2026-12-20', sessionTimes: ['7PM'] });
    return { result, hits, posts };
  }
  it.each(['date', 'recent', 'guid'] as const)('%s stops on malformed list', async (target) => {
    const failed = await run(target, 'error', 500);
    expect(failed.hits).toBe(1);
    for (const body of ['', 'not json', 'null', '{}', '"text"']) {
      const actual = await run(target, body);
      expect(actual.hits).toBe(1);
      expect(actual.result).toEqual(failed.result);
      expect(actual.posts).toBe(0);
    }
  });
  it('creates on empty lists', async () => {
    const actual = await run('date', '[]');
    expect(actual.result).toMatchObject({ success: true });
    expect(actual.posts).toBe(1);
  });
  it.each(['', 'not json', 'null', '{}', '"text"'])('stops after failed POST and unusable recovery %s', async (body) => {
    const failed = await run('recovery', 'error', 500);
    const actual = await run('recovery', body);
    expect(actual.hits).toBe(1);
    expect(actual.result).toEqual(failed.result);
    expect(actual.result).toMatchObject({ success: false });
    expect(actual.posts).toBe(1);
  });
});
