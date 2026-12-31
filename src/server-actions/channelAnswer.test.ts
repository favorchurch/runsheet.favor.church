import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf, viewerOf } from '@/lib/v3/services/testSessions';
import { duplicateService } from '@/v3/actions/server/duplicateService';
import { createServiceRunsheetInternal } from './internal/createServiceRunsheet';
import { rockCreateEventRunsheets } from './rockCreateEventRunsheets';
import { rockGetRunsheetDetails } from './rockGetRunsheetDetails';

jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn(async () => undefined) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({ readRockObjectCache: jest.fn(async () => ({ hit: false })), writeRockObjectCache: jest.fn(), bustRockObjectCache: jest.fn() }));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn(), revalidatePath: jest.fn() }));
jest.mock('./rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn(async () => ({})) }));

const MINE = { Id: 42, Name: 'MNL Example // December 20, 2026 // 10AM', ContentChannelTypeId: 13, Description: 'MY SUBTITLE', ForeignKey: '09:00:00' };
const OTHER = { ...MINE, Id: 43, Name: 'MNL Other // December 13, 2026 // 4PM', Description: 'OTHER SUBTITLE' };
const TEMPLATE = { Id: 5, Name: 'MNL // Runsheet Master Template', ContentChannelTypeId: 13 };
const FAILED = { success: false, error: 'Failed to fetch runsheet details' };

type Answer = { body: unknown; status?: number };
let reads: string[];
let writes: Array<{ method: string; path: string; body: any }>;
const originalFetch = global.fetch;

/** Rock at the HTTP boundary. `answer` may override one GET; everything else is a small healthy Rock. */
function installRock(answer: (path: string, filter: string) => Answer | null = () => null) {
  reads = [];
  writes = [];
  let nextId = 900;
  global.fetch = jest.fn(async (url: any, init: any) => {
    const u = new URL(String(url));
    const path = u.pathname.replace(/^.*\/api/, '');
    const filter = u.searchParams.get('$filter') ?? '';
    if (init.method !== 'GET') {
      writes.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null });
      return new Response(init.method === 'POST' ? String(nextId++) : '');
    }
    reads.push(path);
    const given = answer(path, filter);
    if (given) return new Response(typeof given.body === 'string' ? given.body : JSON.stringify(given.body), { status: given.status ?? 200 });
    if (path === '/ContentChannels/42') return new Response(JSON.stringify(MINE));
    if (path === '/ContentChannels/5') return new Response(JSON.stringify(TEMPLATE));
    const one = path.match(/^\/ContentChannels\/(\d+)$/);
    if (one) return new Response(JSON.stringify({ ...MINE, Id: Number(one[1]), ItemsManuallyOrdered: true }));
    if (path === '/ContentChannels' && filter.includes('Master Template')) return new Response('[{"Id":5}]');
    return new Response('[]');
  }) as any;
}
const channelPosts = () => writes.filter((write) => write.method === 'POST' && write.path === '/ContentChannels');
const activityTitles = () => writes.filter((write) => write.method === 'POST' && write.path === '/ContentChannelItems').map((write) => write.body.Title);

beforeEach(() => {
  jest.mocked(getRockSession).mockResolvedValue({ ...editorOf('MNL'), personId: 1 } as never);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('runsheet details', () => {
  it('reads the runsheet that was asked for', async () => {
    installRock();
    expect(await rockGetRunsheetDetails(42)).toMatchObject({ success: true, data: { channelId: 42, name: MINE.Name, subtitle: 'MY SUBTITLE' } });
  });

  it.each([OTHER, { ...MINE, Id: '42' }, { ...MINE, Id: null }, [], 'text'])('treats answer %# like a failed request', async (body) => {
    installRock((path) => (path === '/ContentChannels/42' ? { body: JSON.stringify(body) } : null));
    expect(await rockGetRunsheetDetails(42)).toEqual(FAILED);
    expect(reads).not.toContain('/ContentChannelItems');
  });

  it('gives the same result in every kind of session', async () => {
    jest.mocked(getRockSession).mockResolvedValue({ ...viewerOf('MNL'), personId: 1 } as never);
    installRock((path) => (path === '/ContentChannels/44' ? { body: MINE } : null));
    expect(await rockGetRunsheetDetails(44)).toEqual(FAILED);
    expect(reads).not.toContain('/ContentChannelItems');
  });

  it('accepts an answer without an Id and keeps the id that was asked for', async () => {
    const { Id: _id, ...body } = MINE;
    installRock((path) => (path === '/ContentChannels/42' ? { body } : null));
    expect(await rockGetRunsheetDetails(42)).toMatchObject({ success: true, data: { channelId: 42, name: MINE.Name } });
  });

  it('still reports a 404 as not found', async () => {
    installRock((path) => (path === '/ContentChannels/42' ? { body: 'missing', status: 404 } : null));
    expect(await rockGetRunsheetDetails(42)).toEqual({ success: false, error: 'Runsheet not found.' });
  });
});

describe('duplicate service', () => {
  const name = 'MNL Example // December 27, 2026 // 10AM';

  it('writes nothing when the details answer is for another runsheet', async () => {
    let channelReads = 0;
    // The first read gets the right answer, the details read after it does not.
    installRock((path) => (path === '/ContentChannels/42' && ++channelReads > 1 ? { body: OTHER } : null));
    expect(await duplicateService({ channelId: 42, name })).toEqual(FAILED);
    expect(channelReads).toBe(2);
    expect(writes).toEqual([]);
  });

  it('copies the subtitle of the right runsheet', async () => {
    installRock();
    expect(await duplicateService({ channelId: 42, name })).toMatchObject({ success: true });
    expect(writes.map((write) => write.body?.Description).filter(Boolean)).toEqual(['MY SUBTITLE']);
  });
});

describe('new runsheet from the campus template', () => {
  const title = 'MNL Example // January 3, 2027 // 9AM';
  const NOT_READ = 'The campus template could not be read, so no runsheet was created. Please try again.';
  const row = { Id: 50, Title: 'CUSTOM TEMPLATE ROW', Order: 1, AttributeValues: {} };
  const templateItems = (answer: Answer) => (path: string, filter: string) =>
    path === '/ContentChannelItems' && filter.includes('ContentChannelId eq 5') ? answer : null;
  const unreadable: Array<[string, (path: string, filter: string) => Answer | null]> = [
    ['the template list', (path, filter) => (path === '/ContentChannels' && filter.includes('Master Template') ? { body: 'error', status: 500 } : null)],
    ['the template', (path) => (path === '/ContentChannels/5' ? { body: OTHER } : null)],
    ['its activities', templateItems({ body: 'error', status: 500 })],
    ['its activities as a list', templateItems({ body: {} })],
  ];

  it.each(unreadable)('creates nothing when Rock cannot give %s', async (_label, answer) => {
    installRock(answer);
    expect(await createServiceRunsheetInternal(title, 13)).toEqual({ success: false, error: NOT_READ });
    expect(writes).toEqual([]);
  });

  it.each(unreadable)('tells the person for each event session when Rock cannot give %s', async (_label, answer) => {
    installRock(answer);
    const result = await rockCreateEventRunsheets({ campus: 'MNL', title: 'Example Night', date: '2026-12-20', sessionTimes: ['7PM'] });
    expect(result).toMatchObject({ success: false, sessions: [{ status: 'failed', error: NOT_READ }] });
    expect(writes).toEqual([]);
  });

  it('copies the template activities', async () => {
    installRock(templateItems({ body: [row] }));
    expect(await createServiceRunsheetInternal(title, 13)).toMatchObject({ success: true });
    expect(channelPosts()).toHaveLength(1);
    expect(activityTitles()).toEqual(['CUSTOM TEMPLATE ROW']);
  });

  it('uses the built-in activities for an empty template', async () => {
    installRock(templateItems({ body: [] }));
    expect(await createServiceRunsheetInternal(title, 13)).toMatchObject({ success: true });
    expect(channelPosts()).toHaveLength(1);
    expect(activityTitles().length).toBeGreaterThan(1);
  });
});
