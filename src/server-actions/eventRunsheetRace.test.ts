import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createClient } from '@supabase/supabase-js';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockEnsureRunsheetTemplate } from '@/server-actions/rockEnsureRunsheetTemplate';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { eventSessionGuid } from '@/lib/eventRunsheetIdentity';
import { createFakeSupabase, type FakeSupabase } from '../../tests/mocks/supabaseFake';
import { rockCreateEventRunsheets } from './rockCreateEventRunsheets';
import { resolveEventSuggestion, suggestEvent } from './eventSuggestions';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn(), rockPatch: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockEnsureRunsheetTemplate', () => ({ rockEnsureRunsheetTemplate: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn() }));

const input = { campus: 'MNL' as const, title: 'Leaders Night', date: '2026-12-20', sessionTimes: ['7PM', '9PM'] };
const editor = { personId: 21, rolesMap: { editor: ['e'], viewer: ['e'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } } as any;
const table = 'runsheet_preview_event_suggestions';

type Channel = { Id: number; Name: string; Guid: string; ForeignGuid: string; Description?: string; ForeignId?: string | number | null; ContentChannelTypeId: number; items: any[] };
let channels: Channel[];
let db: FakeSupabase;
let beforePost: ((body: any) => Promise<void>) | undefined;
let failAfterStore: boolean;
let postFailure: Error | undefined;
let afterChannelRead: (() => void) | undefined;
let beforeGuidRead: ((guid: string) => void) | undefined;
let nextId: number;
let hideCandidateScans: boolean;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  process.env.SUPABASE_URL = 'https://supabase.test.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  process.env.SUPABASE_PREFIX = 'runsheet_preview_';
  db = createFakeSupabase({ [table]: [{ column: 'dedupe_key', where: (r) => r.status === 'pending' }] });
  jest.mocked(createClient).mockImplementation((() => db.client) as any);
  jest.mocked(getRockSession).mockResolvedValue(editor);
  channels = [];
  nextId = 1000;
  hideCandidateScans = false;
  beforePost = undefined;
  failAfterStore = false;
  postFailure = undefined;
  afterChannelRead = undefined;
  beforeGuidRead = undefined;
  jest.mocked(rockGet).mockImplementation((async (url: string, params?: Record<string, unknown>) => {
    const channelId = url.match(/^\/ContentChannels\/(\d+)$/);
    if (channelId) {
      const row = channels.find((c) => c.Id === Number(channelId[1]));
      if (!row) throw new Error('Channel not found');
      afterChannelRead?.();
      return { ...row };
    }
    if (url !== '/ContentChannels') return [];
    const filter = String(params?.$filter ?? '');
    const guid = filter.match(/(?:^|\s)Guid eq (?:guid)?'([^']+)'/i);
    if (!guid && hideCandidateScans) return [];
    if (guid) beforeGuidRead?.(guid[1]);
    let rows = [...channels];
    const foreignGuid = filter.match(/(?:^|\s)ForeignGuid eq (?:guid)?'([^']+)'/i);
    const name = filter.match(/Name eq '((?:[^']|'')*)'/);
    const contains = filter.match(/substringof\('((?:[^']|'')*)', Name\)/);
    if (guid) rows = rows.filter((c) => c.Guid.toLowerCase() === guid[1].toLowerCase());
    if (foreignGuid) rows = rows.filter((c) => c.ForeignGuid.toLowerCase() === foreignGuid[1].toLowerCase());
    if (name) rows = rows.filter((c) => c.Name === name[1].replace(/''/g, "'"));
    if (contains) rows = rows.filter((c) => c.Name.includes(contains[1].replace(/''/g, "'")));
    if (typeof params?.$top === 'number') rows = rows.slice(0, params.$top);
    // Real Rock returns only the selected fields.
    const select = typeof params?.$select === 'string' ? params.$select.split(',') : null;
    return rows.map((c) => (select ? Object.fromEntries(select.map((key) => [key, (c as any)[key]])) : { ...c }));
  }) as any);
  jest.mocked(rockPost).mockImplementation((async (url: string, body: any) => {
    if (url !== '/ContentChannels') throw new Error(`Unexpected POST ${url}`);
    if (beforePost) await beforePost(body);
    if (postFailure) throw postFailure;
    if (channels.some((c) => c.Guid === body.Guid)) throw new Error('Rock returned 500');
    const row = { ...body, Id: nextId++, items: [] } as Channel;
    channels.push(row);
    if (failAfterStore) { failAfterStore = false; throw new Error('timeout after store'); }
    return row.Id;
  }) as any);
  jest.mocked(rockPatch).mockImplementation((async (url: string, body: any) => {
    const id = Number(url.match(/^\/ContentChannels\/(\d+)$/)?.[1]);
    const row = channels.find((c) => c.Id === id);
    if (!row) throw new Error(`Unexpected PATCH ${url}`);
    Object.assign(row, body);
    return null;
  }) as any);
  jest.mocked(rockEnsureRunsheetTemplate).mockResolvedValue({ success: true, id: 99 } as any);
  jest.mocked(rockGetRosterAssignments).mockResolvedValue({ success: true } as any);
  jest.mocked(rockBulkSaveRunsheetItems).mockImplementation((async (id: number, items: any[]) => {
    const row = channels.find((c) => c.Id === id);
    if (row) row.items = items.map((item) => ({ ...item }));
    return { success: true };
  }) as any);
  jest.mocked(rockGetRunsheetDetails).mockImplementation((async (id: number) => {
    const items = id === 99 ? [{ id: 'template-1', title: 'Welcome', attributeValues: {} }, { id: 'template-2', title: 'Worship', attributeValues: {} }] : channels.find((c) => c.Id === id)?.items;
    return items ? { success: true, data: { items, columns: [] } } : { success: false };
  }) as any);
});

afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_PREFIX;
  jest.restoreAllMocks();
});

describe('event runsheet races', () => {
  it('converges simultaneous identical session sets in different orders', async () => {
    const [a, b] = await Promise.all([
      rockCreateEventRunsheets(input),
      rockCreateEventRunsheets({ ...input, sessionTimes: [...input.sessionTimes].reverse() }),
    ]);
    expect(a.success).toBe(true);
    expect(b.success).toBe(true);
    expect(channels).toHaveLength(2);
    expect(new Set(channels.map((c) => c.Guid)).size).toBe(2);
    expect(new Set(channels.map((c) => c.ForeignGuid)).size).toBe(1);
    expect(channels.every((c) => Boolean(c.Guid) && Boolean(c.ForeignGuid))).toBe(true);
    expect(new Set(a.sessions.map((s) => s.id))).toEqual(new Set(b.sessions.map((s) => s.id)));
  });

  it('converges identical sets when the first sorted session is an older channel without an event id', async () => {
    const times = ['7PM', '9PM', '10PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: a }).localeCompare(eventSessionGuid({ ...input, time: b })));
    await rockCreateEventRunsheets({ ...input, sessionTimes: [times[0]] });
    channels[0].ForeignGuid = '';
    const [a, b] = await Promise.all([
      rockCreateEventRunsheets({ ...input, sessionTimes: times }),
      rockCreateEventRunsheets({ ...input, sessionTimes: [...times].reverse() }),
    ]);
    expect(a.success && b.success).toBe(true);
    expect(channels).toHaveLength(3);
    expect(new Set(channels.slice(1).map((c) => c.ForeignGuid)).size).toBe(1);
    expect(channels[0].ForeignGuid).toBe('');
  });

  it('keeps one runsheet per session for partially overlapping submissions', async () => {
    const [a, b] = await Promise.all([
      rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM', '9PM'] }),
      rockCreateEventRunsheets({ ...input, sessionTimes: ['9PM', '10PM'] }),
    ]);
    expect(a.success && b.success).toBe(true);
    expect(channels).toHaveLength(3);
    expect(new Set(channels.map((c) => c.Guid)).size).toBe(3);
    expect(a.sessions[1].id).toBe(b.sessions[0].id);
  });

  it('fills and clears its own persisted channel after an ambiguous POST', async () => {
    failAfterStore = true;
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(true);
    expect(result.sessions[0]).toMatchObject({ status: 'existing', id: channels[0].Id });
    expect(channels).toHaveLength(1);
    expect(channels[0].items.map((row) => row.title)).toEqual(['Welcome', 'Worship']);
    expect(channels[0].ForeignId).toBeNull();
    expect(rockPatch).toHaveBeenCalledWith(`/ContentChannels/${channels[0].Id}`, { ForeignId: null });
  });

  it('refuses a later copy when a crashed writer leaves a nonzero marker', async () => {
    const first = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(first.success).toBe(true);
    channels[0].ForeignId = 987654;
    jest.mocked(rockPatch).mockClear();
    const read = deferred();
    afterChannelRead = read.resolve;
    jest.useFakeTimers();
    try {
      const retry = rockCreateEventRunsheets({ ...input, copyFromFirst: true });
      await read.promise;
      await jest.advanceTimersByTimeAsync(20_000);
      const result = await retry;
      expect(result.success).toBe(false);
      expect(result.sessions.find((s) => s.time === '9PM')).toMatchObject({
        status: 'failed', error: expect.stringMatching(/still being populated/i),
      });
      expect(channels).toHaveLength(1);
      expect(channels[0].ForeignId).toBe(987654);
      expect(rockPatch).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not take over or clear a live winner after a duplicate POST fails', async () => {
    const started = deferred();
    const release = deferred();
    jest.mocked(rockBulkSaveRunsheetItems).mockImplementation((async (id: number, items: any[]) => {
      started.resolve();
      await release.promise;
      channels.find((c) => c.Id === id)!.items = items;
      return { success: true };
    }) as any);
    const one = { ...input, sessionTimes: ['7PM'] };
    const winner = rockCreateEventRunsheets(one);
    await started.promise;
    // Exercise the duplicate POST recovery directly: normal lookup may already
    // see the row before reaching POST.
    const { postRunsheetChannel } = await import('./internal/eventChannelCreate');
    const row = channels[0];
    const loser = await postRunsheetChannel(row.Name, { guid: row.Guid, eventId: row.ForeignGuid, fillToken: row.ForeignId === 123 ? 124 : 123 });
    expect(loser).toMatchObject({ existing: true, id: row.Id });
    expect(Number(row.ForeignId)).toBeGreaterThan(0);
    expect(row.items).toHaveLength(0);
    expect(rockPatch).not.toHaveBeenCalled();
    release.resolve();
    expect((await winner).success).toBe(true);
    expect(row.ForeignId).toBeNull();
    expect(row.items.length).toBeGreaterThan(0);
  });

  it('adopts the event id of an existing session of the same submission without modifying it', async () => {
    // The seeded session sorts last, so the new ones are created before it is reached in the loop.
    const times = ['7PM', '9PM', '10PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: a }).localeCompare(eventSessionGuid({ ...input, time: b })));
    await rockCreateEventRunsheets({ ...input, sessionTimes: [times[2]] });
    const eventId = channels[0].ForeignGuid;
    expect(eventId).toBeTruthy();
    jest.mocked(rockPatch).mockClear();

    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: times });

    expect(result.success).toBe(true);
    expect(channels).toHaveLength(3);
    expect(channels.map((c) => c.ForeignGuid)).toEqual([eventId, eventId, eventId]);
    expect(jest.mocked(rockPatch).mock.calls.every(([url]) => !String(url).endsWith(`/${channels[0].Id}`))).toBe(true);
  });

  it('adopts a later session event id even when candidate scans miss that channel', async () => {
    const times = ['7PM', '9PM', '10PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: a }).localeCompare(eventSessionGuid({ ...input, time: b })));
    await rockCreateEventRunsheets({ ...input, sessionTimes: [times[2]] });
    const eventId = channels[0].ForeignGuid;
    hideCandidateScans = true;
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: times });
    expect(result.success).toBe(true);
    expect(channels).toHaveLength(3);
    expect(channels.map((c) => c.ForeignGuid)).toEqual([eventId, eventId, eventId]);
    expect(result.sessions[2]).toMatchObject({ status: 'existing', id: channels[0].Id });
  });

  it('keeps an already existing session when the first session in order cannot be created', async () => {
    const times = ['7PM', '9PM', '10PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: a }).localeCompare(eventSessionGuid({ ...input, time: b })));
    const last = times[2];
    await rockCreateEventRunsheets({ ...input, sessionTimes: [last] });
    const existingId = channels[0].Id;
    postFailure = new Error('Rock is down');

    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: times });

    expect(result.success).toBe(false);
    expect(channels).toHaveLength(1);
    const byTime = new Map(result.sessions.map((s) => [s.time, s]));
    expect(byTime.get(last)).toMatchObject({ status: 'existing', id: existingId });
    expect(byTime.get(times[0])).toMatchObject({ status: 'failed' });
    expect(byTime.get(times[1])).toMatchObject({ status: 'failed', error: 'The first session could not be created.' });
  });

  it('rejects a title with no letters or numbers before any Rock call', async () => {
    const result = await rockCreateEventRunsheets({ ...input, title: '!!! ???' });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/letter or number/i);
    expect(rockPost).not.toHaveBeenCalled();
    expect(rockGet).not.toHaveBeenCalled();
  });

  it('retries a failed marker clear so a finished channel is not left looking like it is filling', async () => {
    jest.mocked(rockPatch).mockRejectedValueOnce(new Error('blip')).mockRejectedValueOnce(new Error('blip'));
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(true);
    expect(rockPatch).toHaveBeenCalledTimes(3);
    expect(channels[0].ForeignId).toBeNull();
  });

  it('reports a failed session when the marker can never be cleared', async () => {
    jest.mocked(rockPatch).mockRejectedValue(new Error('down'));
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(false);
    expect(rockPatch).toHaveBeenCalledTimes(3);
  });

  it('clears the marker of a copied session whose copy fails partway', async () => {
    const save = jest.mocked(rockBulkSaveRunsheetItems).getMockImplementation()!;
    jest.mocked(rockBulkSaveRunsheetItems)
      .mockImplementationOnce(save)
      .mockResolvedValueOnce({ success: false } as any);
    const result = await rockCreateEventRunsheets({ ...input, copyFromFirst: true });
    expect(result.success).toBe(false);
    expect(channels).toHaveLength(2);
    expect(channels.every((c) => c.ForeignId === null)).toBe(true);
  });

  it('does not claim success on a failed POST with no stored row', async () => {
    postFailure = new Error('unrelated Rock error');
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(false);
    expect(channels).toHaveLength(0);
  });

  it('marks a new channel as filling and clears the marker after its program is saved', async () => {
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(true);
    const posted = jest.mocked(rockPost).mock.calls.find(([url]) => url === '/ContentChannels')?.[1] as any;
    expect(posted.ForeignId).toBeGreaterThan(0);
    expect(rockPatch).toHaveBeenCalledWith(`/ContentChannels/${channels[0].Id}`, expect.objectContaining({ ForeignId: null }));
    expect(channels[0].ForeignId).toBeNull();
  });

  it('clears the filling marker even when saving the program fails', async () => {
    jest.mocked(rockBulkSaveRunsheetItems).mockResolvedValue({ success: false } as any);
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(result.success).toBe(false);
    expect(channels).toHaveLength(1);
    expect(rockPatch).toHaveBeenCalledWith(`/ContentChannels/${channels[0].Id}`, expect.objectContaining({ ForeignId: null }));
    expect(channels[0].ForeignId).toBeNull();
  });

  it('refuses to copy a channel still marked as filling after twenty seconds', async () => {
    const first = await rockCreateEventRunsheets({ ...input, sessionTimes: ['7PM'] });
    expect(first.success).toBe(true);
    channels[0].ForeignId = '765432';
    const read = deferred();
    afterChannelRead = read.resolve;
    jest.useFakeTimers();
    try {
      const second = rockCreateEventRunsheets({ ...input, copyFromFirst: true });
      await read.promise;
      let settled = false;
      void second.then(() => { settled = true; });
      await jest.advanceTimersByTimeAsync(19_000);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(2_000);
      const result = await second;
      expect(result.success).toBe(false);
      expect(channels).toHaveLength(1);
      expect(result.error || result.sessions.find((s) => s.status === 'failed')?.error).toMatch(/still being populated/i);
    } finally {
      jest.useRealTimers();
    }
  });

  it('creates a replacement when the original identity was renamed and converges concurrent retries', async () => {
    const one = { ...input, sessionTimes: ['7PM'] };
    const first = await rockCreateEventRunsheets(one);
    expect(first.success).toBe(true);
    channels[0].Name = 'MNL Different Event // December 21, 2026 // 8PM';
    const [a, b] = await Promise.all([rockCreateEventRunsheets(one), rockCreateEventRunsheets(one)]);
    expect(a.success && b.success).toBe(true);
    expect(channels).toHaveLength(2);
    expect(a.sessions[0].id).toBe(b.sessions[0].id);
    expect(a.sessions[0].id).not.toBe(first.sessions[0].id);
    expect(channels[1].Guid).not.toBe(channels[0].Guid);
  });

  it('does not copy an incomplete first session that appears after the initial scan', async () => {
    const firstGuid = eventSessionGuid({ ...input, time: input.sessionTimes[0] });
    beforeGuidRead = (guid) => {
      if (guid !== firstGuid) return;
      beforeGuidRead = undefined;
      channels.push({ Id: nextId++, Name: 'MNL Leaders Night // December 20, 2026 // 7PM', Guid: firstGuid,
        ForeignGuid: '6a6a46bd-9a49-4aca-a084-34e04d27faaa', ForeignId: '765432', ContentChannelTypeId: 13, items: [] });
    };
    const read = deferred();
    afterChannelRead = read.resolve;
    jest.useFakeTimers();
    try {
      const creating = rockCreateEventRunsheets({ ...input, copyFromFirst: true });
      await read.promise;
      await jest.advanceTimersByTimeAsync(20_000);
      const result = await creating;
      expect(result.success).toBe(false);
      expect(channels).toHaveLength(1);
      expect(rockPost).not.toHaveBeenCalled();
      expect(result.sessions.find((s) => s.time === '9PM')?.status).toBe('failed');
    } finally {
      jest.useRealTimers();
    }
  });

  it('skips a moved channel that takes the Guid between the free lookup and failed POST', async () => {
    let injected = false;
    beforePost = async (body) => {
      if (injected) return;
      injected = true;
      channels.push({ Id: nextId++, Name: 'MNL Different Event // December 21, 2026 // 8PM', Guid: body.Guid,
        ForeignGuid: '6a6a46bd-9a49-4aca-a084-34e04d27faaa', ContentChannelTypeId: 13, items: [] });
    };
    const one = { ...input, sessionTimes: ['7PM'] };
    const [a, b] = await Promise.all([rockCreateEventRunsheets(one), rockCreateEventRunsheets(one)]);
    expect(a.success && b.success).toBe(true);
    expect(channels).toHaveLength(2);
    expect(a.sessions[0].id).toBe(b.sessions[0].id);
    expect(a.sessions[0].id).toBe(channels[1].Id);
    expect(channels[1].Guid).toBe(eventSessionGuid({ ...input, time: '7PM' }, 1));
  });

  it('uses a recovered anchor as the copy source after its POST timed out', async () => {
    const times = ['7PM', '9PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: b }).localeCompare(eventSessionGuid({ ...input, time: a })));
    let templateReads = 0;
    jest.mocked(rockGetRunsheetDetails).mockImplementation((async (id: number) => {
      const items = id === 99
        ? [{ id: 'template', title: `Template revision ${++templateReads}`, attributeValues: {} }]
        : channels.find((c) => c.Id === id)?.items;
      return items ? { success: true, data: { items, columns: [] } } : { success: false };
    }) as any);
    failAfterStore = true;
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: times, copyFromFirst: true });
    expect(result.success).toBe(true);
    expect(result.sessions[1].status).toBe('existing');
    const programs = result.sessions.map((s) => channels.find((c) => c.Id === s.id)!.items.map((row) => row.title));
    expect(programs).toEqual([['Template revision 1'], ['Template revision 1']]);
  });

  it('copies the first session program across three sessions when its identity sorts last', async () => {
    const times = ['7PM', '9PM', '10PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: b }).localeCompare(eventSessionGuid({ ...input, time: a })));
    let templateReads = 0;
    jest.mocked(rockGetRunsheetDetails).mockImplementation((async (id: number) => {
      const items = id === 99
        ? [{ id: 'template', title: `Template revision ${++templateReads}`, attributeValues: {} }]
        : channels.find((c) => c.Id === id)?.items;
      return items ? { success: true, data: { items, columns: [] } } : { success: false };
    }) as any);
    const result = await rockCreateEventRunsheets({ ...input, sessionTimes: times, copyFromFirst: true });
    expect(result.success).toBe(true);
    expect(channels).toHaveLength(3);
    const programs = result.sessions.map((s) => channels.find((c) => c.Id === s.id)!.items.map((row) => row.title));
    expect(programs[0]).toHaveLength(1);
    expect(programs[1]).toEqual(programs[0]);
    expect(programs[2]).toEqual(programs[0]);
  });

  it('copies the completed first session while another request is still filling it', async () => {
    const times = ['7PM', '9PM'].sort((a, b) =>
      eventSessionGuid({ ...input, time: b }).localeCompare(eventSessionGuid({ ...input, time: a })));
    const started = deferred();
    const release = deferred();
    const seen = deferred();
    let held = false;
    jest.mocked(rockBulkSaveRunsheetItems).mockImplementation((async (id: number, items: any[]) => {
      const row = channels.find((c) => c.Id === id)!;
      if (!held) {
        held = true;
        started.resolve();
        await release.promise;
        row.items = [{ id: 'custom', title: 'A custom complete program', attributeValues: {} }];
      } else {
        row.items = items.map((item) => ({ ...item }));
      }
      return { success: true };
    }) as any);
    const first = rockCreateEventRunsheets({ ...input, sessionTimes: [times[0]] });
    await started.promise;
    afterChannelRead = seen.resolve;
    const second = rockCreateEventRunsheets({ ...input, sessionTimes: times, copyFromFirst: true });
    await seen.promise;
    release.resolve();
    const [a, b] = await Promise.all([first, second]);
    expect(a.success && b.success).toBe(true);
    const copied = channels.find((c) => c.Id === b.sessions[1].id);
    expect(copied?.items.map((row) => row.title)).toEqual(['A custom complete program']);
  });

  it('retakes a stalled suggestion while its original create is still running', async () => {
    const pending = await suggestEvent(input);
    expect(pending.success).toBe(true);
    const arrived = deferred();
    const release = deferred();
    let blocked = false;
    beforePost = async () => {
      if (!blocked) { blocked = true; arrived.resolve(); await release.promise; }
    };
    const original = resolveEventSuggestion({ id: pending.suggestion!.id, action: 'accept' });
    await arrived.promise;
    db.rows(table)[0].resolved_at = '2000-01-01T00:00:00.000Z';
    const retaken = await resolveEventSuggestion({ id: pending.suggestion!.id, action: 'accept' });
    release.resolve();
    const first = await original;
    expect(retaken.success).toBe(true);
    expect(first.success).toBe(true);
    expect(channels).toHaveLength(2);
    expect(new Set(channels.map((c) => c.ForeignGuid)).size).toBe(1);
    expect(new Set(first.sessions!.map((s) => s.id))).toEqual(new Set(retaken.sessions!.map((s) => s.id)));
  });
});
