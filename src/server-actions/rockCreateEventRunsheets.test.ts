import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { rockCreateServiceRunsheet } from './rockCreateServiceRunsheet';
import { createServiceRunsheetInternal } from './internal/createServiceRunsheet';
import { duplicateServiceRunsheetInternal } from './internal/duplicateServiceRunsheet';
import { rockGetRunsheetDetails } from './rockGetRunsheetDetails';
import { assertRunsheetEditAccess } from './runsheetAuthorization';
import { eventSessionGuid } from '@/lib/eventRunsheetIdentity';
import { masterTemplateName } from '@/lib/runsheetTemplate';
import { rockCreateEventRunsheets, type RockCreateEventRunsheetsInput } from './rockCreateEventRunsheets';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
  rockPut: jest.fn(),
}));
// Pass-through spies: the real create, duplicate and details actions run
// against the fake Rock below; the spies only record how they were called.
jest.mock('./internal/createServiceRunsheet', () => {
  const actual = jest.requireActual<typeof import('./internal/createServiceRunsheet')>('./internal/createServiceRunsheet');
  return { ...actual, createServiceRunsheetInternal: jest.fn(actual.createServiceRunsheetInternal) };
});
jest.mock('./internal/duplicateServiceRunsheet', () => {
  const actual = jest.requireActual<typeof import('./internal/duplicateServiceRunsheet')>('./internal/duplicateServiceRunsheet');
  return { ...actual, duplicateServiceRunsheetInternal: jest.fn(actual.duplicateServiceRunsheetInternal) };
});
jest.mock('./runsheetAuthorization', () => {
  const actual = jest.requireActual<typeof import('./runsheetAuthorization')>('./runsheetAuthorization');
  return { ...actual, assertRunsheetEditAccess: jest.fn(actual.assertRunsheetEditAccess) };
});
jest.mock('./rockGetRunsheetDetails', () => {
  const actual = jest.requireActual<typeof import('./rockGetRunsheetDetails')>('./rockGetRunsheetDetails');
  return { ...actual, rockGetRunsheetDetails: jest.fn(actual.rockGetRunsheetDetails) };
});

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const mockPost = jest.mocked(rockPost);
const mockPatch = jest.mocked(rockPatch);
const mockDelete = jest.mocked(rockDelete);
const mockPut = jest.mocked(rockPut);
const mockCreate = jest.mocked(createServiceRunsheetInternal);
const mockDuplicate = jest.mocked(duplicateServiceRunsheetInternal);
const mockDetails = jest.mocked(rockGetRunsheetDetails);
const mockEditGate = jest.mocked(assertRunsheetEditAccess);

/** In-memory Rock: runsheet channels plus a log of every write. */
interface FakeChannel {
  Id: number;
  Name: string;
  ContentChannelTypeId: number;
  Description?: string;
  ForeignId?: string | number | null;
  Guid?: string;
  ForeignGuid?: string;
  ItemsManuallyOrdered: boolean;
}
let channels: Map<number, FakeChannel>;
let nextId: number;

function seedChannel(name: string): number {
  const id = nextId++;
  channels.set(id, { Id: id, Name: name, ContentChannelTypeId: 13, ItemsManuallyOrdered: true });
  return id;
}

function channelNames(): string[] {
  return [...channels.values()].map((c) => c.Name);
}

function writeUrls(): string[] {
  return [mockPost, mockPatch, mockDelete, mockPut].flatMap((m) => m.mock.calls.map((c) => String(c[0])));
}

function channelPosts(): Array<Record<string, unknown>> {
  return mockPost.mock.calls.filter((c) => c[0] === '/ContentChannels').map((c) => c[1] as Record<string, unknown>);
}

function installFakeRock() {
  channels = new Map();
  nextId = 1000;

  mockGet.mockImplementation((async (url: string, params?: Record<string, unknown>) => {
    const one = url.match(/^\/ContentChannels\/(\d+)$/);
    if (one) {
      const channel = channels.get(Number(one[1]));
      if (!channel) throw new Error('Rock API error: 404 Not Found');
      return { ...channel };
    }
    if (url === '/ContentChannels') {
      const filter = String(params?.$filter ?? '');
      const exact = filter.match(/Name eq '((?:[^']|'')*)'/);
      const guid = filter.match(/Guid eq guid'([^']+)'/);
      const contains = filter.match(/substringof\('((?:[^']|'')*)', Name\)/);
      let rows = [...channels.values()].filter((c) => c.ContentChannelTypeId === 13);
      if (guid) rows = rows.filter((c) => c.Guid === guid[1]);
      if (exact) rows = rows.filter((c) => c.Name === exact[1].replace(/''/g, "'"));
      if (contains) rows = rows.filter((c) => c.Name.includes(contains[1].replace(/''/g, "'")));
      if (String(params?.$orderby ?? '').includes('desc')) rows.sort((a, b) => b.Id - a.Id);
      if (typeof params?.$top === 'number') rows = rows.slice(0, params.$top);
      return rows.map((c) => ({ ...c }));
    }
    return [];
  }) as any);

  mockPost.mockImplementation((async (url: string, body: any) => {
    const id = nextId++;
    if (url === '/ContentChannels') {
      if (body.Guid && [...channels.values()].some((c) => c.Guid === body.Guid)) throw new Error('Rock 500');
      channels.set(id, { Id: id, Name: body.Name, ContentChannelTypeId: body.ContentChannelTypeId, ItemsManuallyOrdered: true, Guid: body.Guid, ForeignGuid: body.ForeignGuid, Description: body.Description, ForeignId: body.ForeignId });
    }
    return id;
  }) as any);

  mockPatch.mockImplementation((async (url: string, body: any) => {
    const one = url.match(/^\/ContentChannels\/(\d+)$/);
    const channel = one ? channels.get(Number(one[1])) : undefined;
    if (channel) Object.assign(channel, body);
    return null;
  }) as any);
  mockDelete.mockResolvedValue(null as any);
  mockPut.mockResolvedValue(null as any);
}

function principal(opts: { view: string[]; edit: string[]; editor: boolean }) {
  return {
    rolesMap: opts.editor ? { editor: ['e'], viewer: ['e'] } : { viewer: ['v'] },
    access: { runsheetCampuses: opts.view, runsheetEditCampuses: opts.edit },
  } as any;
}
const MNL_EDITOR = principal({ view: ['MNL'], edit: ['MNL'], editor: true });
const BNE_EDITOR = principal({ view: ['BNE'], edit: ['BNE'], editor: true });
const MNL_VIEWER = principal({ view: ['MNL'], edit: [], editor: false });

const EVENT: RockCreateEventRunsheetsInput = {
  campus: 'MNL',
  title: 'Leaders Night',
  date: '2026-12-20',
  sessionTimes: ['7PM', '9PM'],
  venue: 'Podium Hall',
};
const TITLE_7PM = 'MNL Leaders Night // December 20, 2026 // 7PM';
const TITLE_9PM = 'MNL Leaders Night // December 20, 2026 // 9PM';

const FORBIDDEN_WRITE = /^\/(Schedules|EventItems|EventItemOccurrences|EventCalendarItems|EventCalendars|Registration\w*)\b|rsvp/i;

describe('rockCreateEventRunsheets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    installFakeRock();
    mockSession.mockResolvedValue(MNL_EDITOR);
  });

  afterEach(() => {
    try {
      // No path may ever write Rock schedules, event items or RSVP records.
      expect(writeUrls().filter((url) => FORBIDDEN_WRITE.test(url))).toEqual([]);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('refuses a read caller before checking existing sessions', async () => {
    seedChannel(TITLE_7PM);
    seedChannel(TITLE_9PM);
    const result = await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), () => rockCreateEventRunsheets(EVENT));
    expect(result).toEqual({ success: false, sessions: [], error: 'Rock writes are not available on this path.' });
    expect(mockEditGate).toHaveBeenCalledTimes(2);
    expect(mockGet).not.toHaveBeenCalled();
    expect(writeUrls()).toEqual([]);
  });

  it('rejects a viewer before any Rock read or write', async () => {
    mockSession.mockResolvedValue(MNL_VIEWER);

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/editors/i);
    expect(writeUrls()).toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
    expect(channels.size).toBe(0);
  });

  it('rejects a BNE editor creating a MNL event before any Rock write', async () => {
    mockSession.mockResolvedValue(BNE_EDITOR);

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/campus/i);
    expect(writeUrls()).toEqual([]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('rejects an all-campus viewer whose edit scope leaves the campus out', async () => {
    // A view-everything account with no explicit MNL edit grant.
    mockSession.mockResolvedValue(principal({ view: ['ALL'], edit: ['BNE'], editor: true }));

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(writeUrls()).toEqual([]);
  });

  it('checks edit access for every session title before any Rock write', async () => {
    const titles = ['9AM', '11AM', '1PM'].map((t) => `MNL Leaders Night // December 20, 2026 // ${t}`);

    const result = await rockCreateEventRunsheets({ ...EVENT, sessionTimes: ['9AM', '11AM', '1PM'] });

    expect(result.success).toBe(true);
    const firstWrite = Math.min(...mockPost.mock.invocationCallOrder);
    for (const title of titles) {
      const idx = mockEditGate.mock.calls.findIndex((c) => c[1] === title);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(mockEditGate.mock.invocationCallOrder[idx]).toBeLessThan(firstWrite);
    }
  });

  it('writes nothing when any one session title fails the edit gate', async () => {
    mockEditGate
      .mockResolvedValueOnce({ allowed: true, channelName: 'x' })
      .mockResolvedValueOnce({ allowed: false, error: 'You are not authorized for this runsheet campus.' });

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(writeUrls()).toEqual([]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('creates one runsheet per session through the campus-template create path, venue in Description', async () => {
    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(true);
    expect(result.sessions.map((s) => [s.title, s.status])).toEqual([
      [TITLE_7PM, 'created'],
      [TITLE_9PM, 'created'],
    ]);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenCalledWith(TITLE_7PM, 13, undefined, undefined, expect.objectContaining({ guid: expect.any(String), eventId: expect.any(String), venue: 'Podium Hall' }));
    const eventPosts = channelPosts().filter((body) => body.Name === TITLE_7PM || body.Name === TITLE_9PM);
    expect(new Set(eventPosts.map((body) => body.Guid)).size).toBe(2);
    expect(new Set(eventPosts.map((body) => body.ForeignGuid)).size).toBe(1);
    expect(mockDuplicate).not.toHaveBeenCalled();

    for (const s of result.sessions) {
      const channel = channels.get(s.id!);
      expect(channel?.Name).toBe(s.title);
      expect(channel?.ContentChannelTypeId).toBe(13);
      expect(channel?.Description).toBe('Podium Hall');
    }
    // Only the two session runsheets (plus the campus master template the
    // existing create path ensures) are new channels.
    expect(channelNames().sort()).toEqual([TITLE_7PM, TITLE_9PM, masterTemplateName('MNL')].sort());
  });

  it('is idempotent: repeating the same create makes no new channel and reports the existing ids', async () => {
    const first = await rockCreateEventRunsheets(EVENT);
    const postsAfterFirst = channelPosts().length;

    const second = await rockCreateEventRunsheets(EVENT);

    expect(second.success).toBe(true);
    expect(second.sessions.map((s) => s.status)).toEqual(['existing', 'existing']);
    expect(second.sessions.map((s) => s.id)).toEqual(first.sessions.map((s) => s.id));
    expect(channelPosts()).toHaveLength(postsAfterFirst);
    expect(channelNames().filter((n) => n === TITLE_7PM)).toHaveLength(1);
  });

  it.each([
    ['blank', ''],
    ['missing', undefined],
    ['different', 'Main Auditorium'],
  ])('resubmitting with the venue %s returns the existing ids and creates nothing', async (_label, venue) => {
    const first = await rockCreateEventRunsheets(EVENT);
    const createCalls = mockCreate.mock.calls.length;
    const postsAfterFirst = channelPosts().length;

    const second = await rockCreateEventRunsheets({ ...EVENT, venue });

    expect(second.success).toBe(true);
    expect(second.sessions.map((s) => [s.title, s.status])).toEqual([
      [TITLE_7PM, 'existing'],
      [TITLE_9PM, 'existing'],
    ]);
    expect(second.sessions.map((s) => s.id)).toEqual(first.sessions.map((s) => s.id));
    expect(mockCreate).toHaveBeenCalledTimes(createCalls);
    expect(mockDuplicate).not.toHaveBeenCalled();
    expect(channelPosts()).toHaveLength(postsAfterFirst);
    // The venue stays only in Description, never in any channel name.
    expect(channelNames().some((n) => /podium|auditorium/i.test(n))).toBe(false);
    for (const s of first.sessions) expect(channels.get(s.id!)?.Description).toBe('Podium Hall');
  });

  it('treats a differently written but equal session as existing (case, spacing, 7:00 PM)', async () => {
    const existingId = seedChannel('mnl  leaders night // December 20, 2026 // 7:00 PM');

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.sessions[0]).toEqual(expect.objectContaining({ status: 'existing', id: existingId }));
    expect(result.sessions[1].status).toBe('created');
    expect(channelPosts().map((b) => b.Name)).not.toContain(TITLE_7PM);
  });

  it('still allows the same event name on another date', async () => {
    seedChannel(TITLE_7PM);

    const result = await rockCreateEventRunsheets({ ...EVENT, date: '2026-12-27', sessionTimes: ['7PM'] });

    expect(result.sessions).toEqual([
      expect.objectContaining({ status: 'created', title: 'MNL Leaders Night // December 27, 2026 // 7PM' }),
    ]);
  });

  it('collapses session times that normalize alike into one runsheet', async () => {
    const result = await rockCreateEventRunsheets({ ...EVENT, sessionTimes: ['7PM', '7:00 PM', '19:00'] });

    expect(result.sessions).toHaveLength(1);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('rejects the whole request on one invalid session time before any Rock call', async () => {
    const result = await rockCreateEventRunsheets({ ...EVENT, sessionTimes: ['7PM', 'PM'] });

    expect(result.success).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();
    expect(writeUrls()).toEqual([]);
  });

  it('rejects a title carrying another campus marker', async () => {
    const result = await rockCreateEventRunsheets({ ...EVENT, title: 'BNE Leaders Night' });

    expect(result.success).toBe(false);
    expect(writeUrls()).toEqual([]);
  });

  it('with copyFromFirst, later sessions duplicate the first session\'s items', async () => {
    const items = [
      { id: 1, title: 'Welcome', order: 1, duration: 5, attributeValues: {} },
      { id: 2, title: 'Worship', order: 2, duration: 20, attributeValues: {} },
    ];
    const columns = [{ id: 77, key: 'NOTES', name: 'Notes' }];
    mockDetails.mockImplementation((async (channelId: number) => ({
      success: true,
      data: { channelId, name: channels.get(channelId)?.Name ?? '', contentChannelTypeId: 13, columns, items },
    })) as any);

    const result = await rockCreateEventRunsheets({ ...EVENT, copyFromFirst: true });

    expect(result.success).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith(TITLE_9PM, 13, undefined, undefined, expect.objectContaining({ guid: expect.any(String), eventId: expect.any(String) }));
    expect(mockDuplicate).toHaveBeenCalledTimes(1);
    expect(mockDuplicate).toHaveBeenCalledWith(TITLE_7PM, 13, undefined, items, columns, 'Podium Hall', undefined, undefined, expect.objectContaining({ guid: expect.any(String), eventId: expect.any(String) }));
    expect(mockDetails).toHaveBeenCalledWith(result.sessions[0].id);
    expect(channels.get(result.sessions[1].id!)?.Description).toBe('Podium Hall');
  });

  it('with copyFromFirst, copies from an already existing first session', async () => {
    const firstId = seedChannel(TITLE_7PM);
    mockDetails.mockImplementation((async (channelId: number) => ({
      success: true,
      data: { channelId, name: '', contentChannelTypeId: 13, columns: [], items: [{ id: 9, title: 'Host', order: 1 }] },
    })) as any);

    const result = await rockCreateEventRunsheets({ ...EVENT, copyFromFirst: true });

    expect(result.sessions.map((s) => s.status)).toEqual(['existing', 'created']);
    expect(mockDetails).toHaveBeenCalledWith(firstId);
    expect(mockDuplicate).toHaveBeenCalledTimes(1);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('with copyFromFirst, reports a session another request created since the scan instead of duplicating it', async () => {
    let racedId = 0;
    mockDetails.mockImplementation((async (channelId: number) => {
      // An overlapping retry creates the 7PM session after this request's
      // pre-scan but before its copy step.
      if (!racedId) {
        racedId = seedChannel(TITLE_7PM);
        channels.get(racedId)!.Guid = eventSessionGuid({ campus: EVENT.campus, title: EVENT.title, date: EVENT.date, time: '7PM' });
      }
      return {
        success: true,
        data: { channelId, name: '', contentChannelTypeId: 13, columns: [], items: [{ id: 9, title: 'Host', order: 1 }] },
      };
    }) as any);

    const result = await rockCreateEventRunsheets({ ...EVENT, copyFromFirst: true });

    expect(result.sessions[0]).toEqual(expect.objectContaining({ status: 'existing', id: racedId }));
    expect(mockDuplicate).not.toHaveBeenCalled();
    expect(channelNames().filter((n) => n === TITLE_7PM)).toHaveLength(1);
  });

  it('with copyFromFirst, fails the copy when the first session cannot be read', async () => {
    const { rockGetRunsheetDetails: read } = jest.requireActual<typeof import('./rockGetRunsheetDetails')>('./rockGetRunsheetDetails');
    // Only the campus template can be read.
    mockDetails.mockImplementation(async (id) =>
      (channels.get(id)?.Name.endsWith('Runsheet Master Template') ? read(id) : { success: false, error: 'x' }) as any);

    const result = await rockCreateEventRunsheets({ ...EVENT, copyFromFirst: true });
    mockDetails.mockImplementation(read);

    expect(result.sessions.map((s) => s.status)).toEqual(['failed', 'created']);
    expect(result.sessions[0].error).toBe('The first session could not be read. Try again shortly.');
    expect(result.sessions[0].id).toBeUndefined();
    expect(channels.get(result.sessions[1].id!)?.Name).toBe(TITLE_9PM);
    expect(mockDuplicate).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('reports a failed session without hiding the ones already created', async () => {
    mockCreate.mockImplementationOnce(jest.requireActual<typeof import('./internal/createServiceRunsheet')>('./internal/createServiceRunsheet').createServiceRunsheetInternal);
    mockCreate.mockResolvedValueOnce({ success: false, error: 'Failed to create runsheet.' });

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(result.sessions.map((s) => s.status)).toEqual(['failed', 'created']);
    expect(channels.get(result.sessions[1].id!)?.Name).toBe(TITLE_9PM);
  });

  it('rejects a campus outside the edit scope even if every title gate allowed it', async () => {
    mockSession.mockResolvedValue(BNE_EDITOR);
    mockEditGate.mockResolvedValue({ allowed: true, channelName: 'x' });

    const result = await rockCreateEventRunsheets(EVENT);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/campus/i);
    expect(writeUrls()).toEqual([]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('leaves a regular Sunday create through rockCreateServiceRunsheet unchanged', async () => {
    const result = await rockCreateServiceRunsheet('MNL Sunday Service // December 20, 2026 // 9AM', 13);

    expect(result.success).toBe(true);
    expect(channelPosts()).toContainEqual({
      Name: 'MNL Sunday Service // December 20, 2026 // 9AM',
      ContentChannelTypeId: 13,
      RequiresApproval: false,
      IsIndexEnabled: true,
      EnablePersonalization: true,
      IsStructuredContent: true,
      ItemsManuallyOrdered: true,
    });
    // No event pre-scan and no subtitle write on the Sunday path.
    expect(mockGet.mock.calls.some((c) => String((c[1] as any)?.$filter ?? '').includes('substringof'))).toBe(false);
    expect(mockPatch.mock.calls.some((c) => 'Description' in ((c[1] as object) ?? {}))).toBe(false);
  });
});
