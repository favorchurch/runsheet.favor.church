import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createClient } from '@supabase/supabase-js';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { createFakeSupabase, type FakeSupabase } from '../../tests/mocks/supabaseFake';
import { countPendingEventSuggestions, listEventSuggestions, resolveEventSuggestion, suggestEvent } from './eventSuggestions';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
  rockPut: jest.fn(),
}));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({ rockCreateEventRunsheets: jest.fn() }));

const mockCreateClient = jest.mocked(createClient);
const mockSession = jest.mocked(getRockSession);
const mockCreate = jest.mocked(rockCreateEventRunsheets);
const rockCalls = [rockGet, rockPost, rockPatch, rockDelete, rockPut].map((m) => jest.mocked(m));

const TABLE = 'runsheet_preview_event_suggestions';
const UNAVAILABLE = 'Event suggestions are unavailable right now.';
let db: FakeSupabase;

function principal(opts: { personId: number; view: string[]; edit?: string[]; editor?: boolean }) {
  return {
    personId: opts.personId,
    rolesMap: opts.editor ? { editor: ['e'], viewer: ['e'] } : { viewer: ['v'] },
    access: { runsheetCampuses: opts.view, runsheetEditCampuses: opts.edit ?? [] },
  } as any;
}
const mnlViewer = principal({ personId: 11, view: ['MNL'] });
const mnlEditor = principal({ personId: 21, view: ['MNL'], edit: ['MNL'], editor: true });
const bneEditor = principal({ personId: 31, view: ['BNE'], edit: ['BNE'], editor: true });

const leadersNight = { campus: 'MNL' as const, title: 'Leaders Night', date: '2026-12-20', sessionTimes: ['7PM', '9AM'] };

function rows() {
  return db.rows(TABLE);
}

async function seedPending(input = leadersNight) {
  mockSession.mockResolvedValueOnce(mnlViewer);
  const result = await suggestEvent(input);
  expect(result.success).toBe(true);
  return result.suggestion!;
}

function createdOk(ids: number[]) {
  mockCreate.mockResolvedValue({
    success: true,
    sessions: ids.map((id, i) => ({ time: `${i}`, title: `t${i}`, status: 'created' as const, id })),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCreate.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  process.env.SUPABASE_URL = 'https://supabase.test.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  process.env.SUPABASE_PREFIX = 'runsheet_preview_';
  db = createFakeSupabase({ [TABLE]: [{ column: 'dedupe_key', where: (r) => r.status === 'pending' }] });
  mockCreateClient.mockImplementation((() => db.client) as any);
});

afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_PREFIX;
  jest.restoreAllMocks();
});

describe('a connected assistant', () => {
  const asCaller = <T>(writes: boolean, work: () => Promise<T>) =>
    runAsCaller({ personId: 21, personIds: [21] } as CallerSession, work, { writes });
  const REFUSED = { success: false, error: 'Rock writes are not available on this path.' };

  it('suggests nothing in the read lane', async () => {
    mockSession.mockResolvedValue(mnlViewer);

    await expect(asCaller(false, () => suggestEvent(leadersNight))).resolves.toEqual(REFUSED);
    expect(rows()).toHaveLength(0);
  });

  it.each(['accept', 'dismiss'] as const)('cannot %s in the read lane', async (action) => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    const before = JSON.stringify(rows());

    await expect(asCaller(false, () => resolveEventSuggestion({ id: pending.id, action }))).resolves.toEqual(REFUSED);
    expect(JSON.stringify(rows())).toBe(before);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('suggests and dismisses in the write lane', async () => {
    mockSession.mockResolvedValue(mnlEditor);

    const made = await asCaller(true, () => suggestEvent(leadersNight));
    await expect(asCaller(true, () => resolveEventSuggestion({ id: made.suggestion!.id, action: 'dismiss' }))).resolves.toMatchObject({
      success: true,
      suggestion: { status: 'dismissed' },
    });
  });
});

describe('suggestEvent', () => {
  it('lets a viewer suggest for their campus, writing only the suggestion store', async () => {
    mockSession.mockResolvedValue(mnlViewer);

    const result = await suggestEvent({ ...leadersNight, venue: 'Main Hall', source: 'rock', sourceRef: '900' });

    expect(result).toMatchObject({
      success: true,
      suggestion: {
        campus: 'MNL',
        title: 'Leaders Night',
        date: '2026-12-20',
        sessions: ['9AM', '7PM'],
        venue: 'Main Hall',
        source: 'rock',
        sourceRef: '900',
        status: 'pending',
        suggestedByPersonId: 11,
      },
    });
    expect(result.existing).toBeUndefined();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].dedupe_key).toBe('MNL|2026-12-20|leaders night');
    expect(mockCreateClient).toHaveBeenCalledWith(
      'https://supabase.test.invalid',
      'test-service-role-key',
      expect.objectContaining({ auth: expect.objectContaining({ persistSession: false }) }),
    );
    for (const call of rockCalls) expect(call).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('returns the existing pending suggestion for the same event', async () => {
    const first = await seedPending();
    mockSession.mockResolvedValue(principal({ personId: 12, view: ['MNL'] }));

    const again = await suggestEvent({ ...leadersNight, title: 'MNL leaders-night', sessionTimes: ['8PM'] });

    expect(again).toMatchObject({ success: true, existing: true, suggestion: { id: first.id, suggestedByPersonId: 11 } });
    expect(rows()).toHaveLength(1);
  });

  it('returns the winner when concurrent suggestions race past the lookup', async () => {
    mockSession.mockResolvedValue(mnlViewer);

    const [a, b] = await Promise.all([suggestEvent(leadersNight), suggestEvent(leadersNight)]);

    expect(a.success && b.success).toBe(true);
    expect(a.suggestion!.id).toBe(b.suggestion!.id);
    expect(rows()).toHaveLength(1);
    // Both lookups ran before either insert, so the loser hit the unique index.
    expect(db.calls.filter((c) => c.op === 'insert')).toHaveLength(2);
  });

  it('allows a new suggestion once the earlier one is resolved', async () => {
    const first = await seedPending();
    rows()[0].status = 'dismissed';
    mockSession.mockResolvedValue(mnlViewer);

    const again = await suggestEvent(leadersNight);

    expect(again.success).toBe(true);
    expect(again.existing).toBeUndefined();
    expect(again.suggestion!.id).not.toBe(first.id);
  });

  it('denies a campus outside the view scope before touching the store', async () => {
    mockSession.mockResolvedValue(mnlViewer);

    const result = await suggestEvent({ ...leadersNight, campus: 'BNE', title: 'Leaders Night' });

    expect(result).toEqual({ success: false, error: 'You are not authorized for this runsheet campus.' });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it('lets a global viewer suggest for any campus', async () => {
    mockSession.mockResolvedValue(principal({ personId: 5, view: ['ALL'] }));
    expect((await suggestEvent({ ...leadersNight, campus: 'SEL' })).success).toBe(true);
  });

  it('denies a session without runsheet access', async () => {
    mockSession.mockResolvedValue({ personId: 9, rolesMap: {}, access: { runsheetCampuses: ['MNL'] } } as any);

    expect((await suggestEvent(leadersNight)).success).toBe(false);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('rejects invalid input', async () => {
    mockSession.mockResolvedValue(mnlViewer);
    expect((await suggestEvent({ ...leadersNight, date: 'soon' })).success).toBe(false);
    expect((await suggestEvent({ ...leadersNight, sessionTimes: [] })).success).toBe(false);
    expect(rows()).toHaveLength(0);
  });
});

describe('listEventSuggestions', () => {
  it('lists pending suggestions of the editor\'s own campus only', async () => {
    const pending = await seedPending();
    await seedPending({ ...leadersNight, title: 'Prayer Night' });
    rows()[1].status = 'dismissed';
    mockSession.mockResolvedValueOnce(principal({ personId: 5, view: ['ALL'] }));
    await suggestEvent({ ...leadersNight, campus: 'BNE' });
    mockSession.mockResolvedValue(mnlEditor);

    const result = await listEventSuggestions({ campus: 'MNL' });

    expect(result.success).toBe(true);
    expect(result.suggestions.map((s) => s.id)).toEqual([pending.id]);
  });

  it('denies a viewer', async () => {
    await seedPending();
    mockSession.mockResolvedValue(mnlViewer);

    expect(await listEventSuggestions({ campus: 'MNL' })).toMatchObject({ success: false, suggestions: [] });
  });

  it('denies an editor of another campus', async () => {
    await seedPending();
    mockSession.mockResolvedValue(bneEditor);

    expect(await listEventSuggestions({ campus: 'MNL' })).toEqual({
      success: false,
      suggestions: [],
      error: 'You are not authorized for this runsheet campus.',
    });
  });

  it('denies a global viewer whose edit scope is another campus', async () => {
    await seedPending();
    mockSession.mockResolvedValue(principal({ personId: 7, view: ['ALL'], edit: ['BNE'], editor: true }));

    expect((await listEventSuggestions({ campus: 'MNL' })).success).toBe(false);
  });
});

describe('countPendingEventSuggestions', () => {
  it('counts pending suggestions across the campuses the editor reviews, in one call', async () => {
    await seedPending();
    await seedPending({ ...leadersNight, title: 'Prayer Night' });
    mockSession.mockResolvedValueOnce(principal({ personId: 5, view: ['ALL'] }));
    await suggestEvent({ ...leadersNight, campus: 'BNE' });
    mockSession.mockResolvedValue(mnlEditor);

    // BNE is outside this editor's scope, so it counts nothing.
    expect(await countPendingEventSuggestions({ campuses: ['MNL', 'BNE', 'MNL'] })).toEqual({ success: true, count: 2, firstCampus: 'MNL' });
  });

  it('chooses the first campus with pending suggestions, using one store read per campus', async () => {
    mockSession.mockResolvedValueOnce(principal({ personId: 5, view: ['BNE'] }));
    expect((await suggestEvent({ ...leadersNight, campus: 'BNE' })).success).toBe(true);
    mockSession.mockResolvedValue(principal({ personId: 21, view: ['ALL'], edit: ['MNL', 'BNE'], editor: true }));
    db.calls.length = 0;
    expect(await countPendingEventSuggestions({ campuses: ['MNL', 'BNE'] })).toEqual({ success: true, count: 1, firstCampus: 'BNE' });
    expect(db.calls.filter((c) => c.op === 'select')).toHaveLength(2);
  });

  it('reports failure and 0 for a viewer or no campuses', async () => {
    await seedPending();
    mockSession.mockResolvedValue(mnlViewer);

    expect(await countPendingEventSuggestions({ campuses: ['MNL'] })).toEqual({ success: false, count: 0, firstCampus: null });
    expect(await countPendingEventSuggestions({ campuses: [] })).toEqual({ success: false, count: 0, firstCampus: null });
    expect(await countPendingEventSuggestions({ campuses: ['XYZ' as any] })).toEqual({ success: false, count: 0, firstCampus: null });
  });
});

describe('resolveEventSuggestion', () => {
  it('accepts: creates the runsheets once and stores their ids', async () => {
    const pending = await seedPending({ ...leadersNight, venue: 'Main Hall' } as any);
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501, 502]);

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({
      success: true,
      suggestion: { status: 'accepted', resolvedByPersonId: 21, createdRunsheetIds: [501, 502] },
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith({
      campus: 'MNL',
      title: 'Leaders Night',
      date: '2026-12-20',
      sessionTimes: ['9AM', '7PM'],
      venue: 'Main Hall',
    });
    expect(rows()[0]).toMatchObject({ status: 'accepted', created_runsheet_ids: [501, 502], resolved_by_person_id: 21 });
  });

  it('a repeated accept reports the stored outcome without creating again', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501]);
    await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    const again = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(again).toMatchObject({ success: true, alreadyResolved: true, suggestion: { createdRunsheetIds: [501] } });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('concurrent accepts create the runsheets at most once', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501, 502]);

    const results = await Promise.all([
      resolveEventSuggestion({ id: pending.id, action: 'accept' }),
      resolveEventSuggestion({ id: pending.id, action: 'accept' }),
      resolveEventSuggestion({ id: pending.id, action: 'accept' }),
    ]);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.success)).toBe(true);
    expect(results.filter((r) => r.alreadyResolved)).toHaveLength(2);
    expect(rows()[0]).toMatchObject({ status: 'accepted', created_runsheet_ids: [501, 502] });
  });

  it('dismisses without creating anything, and a dismissed suggestion cannot be accepted', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);

    const dismissed = await resolveEventSuggestion({ id: pending.id, action: 'dismiss' });
    expect(dismissed).toMatchObject({ success: true, suggestion: { status: 'dismissed', resolvedByPersonId: 21 } });

    const accept = await resolveEventSuggestion({ id: pending.id, action: 'accept' });
    expect(accept).toMatchObject({ success: false, alreadyResolved: true, error: 'This suggestion was already dismissed.' });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(rows()[0].status).toBe('dismissed');
  });

  it('reopens the suggestion when the create fails, so a retry can finish it', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    mockCreate.mockResolvedValueOnce({
      success: false,
      sessions: [
        { time: '9AM', title: 'a', status: 'created', id: 501 },
        { time: '7PM', title: 'b', status: 'failed', error: 'Rock down' },
      ],
    });

    const failed = await resolveEventSuggestion({ id: pending.id, action: 'accept' });
    expect(failed).toMatchObject({ success: false, suggestion: { status: 'pending' } });
    expect(failed.sessions).toHaveLength(2);
    expect(failed.error).toBeTruthy();
    expect(rows()[0]).toMatchObject({
      status: 'pending',
      resolved_by_person_id: null,
      resolved_at: null,
      created_runsheet_ids: [501],
    });

    createdOk([501, 502]);
    const retried = await resolveEventSuggestion({ id: pending.id, action: 'accept' });
    expect(retried).toMatchObject({ success: true, suggestion: { status: 'accepted', createdRunsheetIds: [501, 502] } });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it('denies a viewer', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlViewer);

    expect((await resolveEventSuggestion({ id: pending.id, action: 'accept' })).success).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(rows()[0].status).toBe('pending');
  });

  it('hides another campus\'s suggestion from an editor, changing nothing', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(bneEditor);

    for (const action of ['accept', 'dismiss'] as const) {
      expect(await resolveEventSuggestion({ id: pending.id, action })).toEqual({
        success: false,
        error: 'This event suggestion no longer exists.',
      });
    }
    expect(mockCreate).not.toHaveBeenCalled();
    expect(db.calls.filter((c) => c.op === 'update')).toHaveLength(0);
    expect(rows()[0].status).toBe('pending');
  });

  it('rejects a malformed id or action before reading the store', async () => {
    mockSession.mockResolvedValue(mnlEditor);
    expect((await resolveEventSuggestion({ id: "x' or 1=1", action: 'accept' })).success).toBe(false);
    expect((await resolveEventSuggestion({ id: '00000000-0000-4000-8000-000000000001', action: 'delete' as any })).success).toBe(false);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});

describe('store configuration', () => {
  it.each(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_PREFIX'])('without %s every action reports suggestions unavailable', async (name) => {
    delete process.env[name];

    mockSession.mockResolvedValue(mnlViewer);
    expect(await suggestEvent(leadersNight)).toEqual({ success: false, error: UNAVAILABLE });
    mockSession.mockResolvedValue(mnlEditor);
    expect(await listEventSuggestions({ campus: 'MNL' })).toEqual({ success: false, suggestions: [], error: UNAVAILABLE });
    expect(await resolveEventSuggestion({ id: '00000000-0000-4000-8000-000000000001', action: 'accept' })).toEqual({
      success: false,
      error: UNAVAILABLE,
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('treats an unsafe prefix as unavailable', async () => {
    process.env.SUPABASE_PREFIX = 'public_';
    mockSession.mockResolvedValue(mnlViewer);

    expect(await suggestEvent(leadersNight)).toEqual({ success: false, error: UNAVAILABLE });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('fails closed on a blank prefix instead of defaulting to runsheet_', async () => {
    process.env.SUPABASE_PREFIX = '   ';
    mockSession.mockResolvedValue(mnlViewer);

    expect(await suggestEvent(leadersNight)).toEqual({ success: false, error: UNAVAILABLE });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(db.rows('runsheet_event_suggestions')).toHaveLength(0);
  });
});

describe('editor gate', () => {
  const scopedNonEditor = principal({ personId: 41, view: ['MNL'], edit: ['MNL'], editor: false });

  it('needs the editor role, not just an edit scope, to list or resolve', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(scopedNonEditor);

    expect(await listEventSuggestions({ campus: 'MNL' })).toEqual({
      success: false,
      suggestions: [],
      error: 'Unauthorized: Only runsheet editors can review event suggestions.',
    });
    for (const action of ['accept', 'dismiss'] as const) {
      expect(await resolveEventSuggestion({ id: pending.id, action })).toMatchObject({ success: false });
    }
    expect(mockCreate).not.toHaveBeenCalled();
    expect(rows()[0].status).toBe('pending');
  });
});

describe('listing filters and order', () => {
  it('filters by status and orders by event date', async () => {
    await seedPending({ ...leadersNight, title: 'Late', date: '2026-12-30' });
    await seedPending({ ...leadersNight, title: 'Early', date: '2026-12-01' });
    await seedPending({ ...leadersNight, title: 'Gone', date: '2026-12-05' });
    rows()[2].status = 'dismissed';
    mockSession.mockResolvedValue(mnlEditor);

    expect((await listEventSuggestions({ campus: 'MNL' })).suggestions.map((s) => s.title)).toEqual(['Early', 'Late']);
    expect((await listEventSuggestions({ campus: 'MNL', status: 'dismissed' })).suggestions.map((s) => s.title)).toEqual(['Gone']);
  });

  it('rejects an invalid campus or status before reading the store', async () => {
    mockSession.mockResolvedValue(mnlEditor);
    expect((await listEventSuggestions({ campus: 'XYZ' as any })).success).toBe(false);
    expect((await listEventSuggestions({ campus: 'MNL', status: 'deleted' as any })).success).toBe(false);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});

describe('store failures', () => {
  const STORE_FAILED = 'Could not reach the event suggestion store. Please try again.';

  it('a failed pending lookup stops the suggestion before any insert', async () => {
    mockSession.mockResolvedValue(mnlViewer);
    db.failNext('select');

    expect(await suggestEvent(leadersNight)).toEqual({ success: false, error: STORE_FAILED });
    expect(db.calls.filter((c) => c.op === 'insert')).toHaveLength(0);
    expect(rows()).toHaveLength(0);
  });

  it('a failed insert is reported', async () => {
    mockSession.mockResolvedValue(mnlViewer);
    db.failNext('insert');

    expect(await suggestEvent(leadersNight)).toEqual({ success: false, error: STORE_FAILED });
  });

  it('a failed list is reported', async () => {
    mockSession.mockResolvedValue(mnlEditor);
    db.failNext('select');

    expect(await listEventSuggestions({ campus: 'MNL' })).toEqual({ success: false, suggestions: [], error: STORE_FAILED });
  });

  it('a failed load or claim creates nothing', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);

    db.failNext('select');
    expect(await resolveEventSuggestion({ id: pending.id, action: 'accept' })).toEqual({ success: false, error: STORE_FAILED });
    db.failNext('update');
    expect(await resolveEventSuggestion({ id: pending.id, action: 'accept' })).toEqual({ success: false, error: STORE_FAILED });

    expect(mockCreate).not.toHaveBeenCalled();
    expect(rows()[0].status).toBe('pending');
  });
});

describe('missing person id', () => {
  it('refuses to suggest or resolve without a Rock person', async () => {
    const pending = await seedPending();
    const calls = mockCreateClient.mock.calls.length;

    mockSession.mockResolvedValue({ ...mnlViewer, personId: undefined });
    expect(await suggestEvent({ ...leadersNight, title: 'Other' })).toEqual({ success: false, error: 'Could not identify your Rock profile.' });
    mockSession.mockResolvedValue({ ...mnlEditor, personId: 0 });
    expect(await resolveEventSuggestion({ id: pending.id, action: 'accept' })).toEqual({
      success: false,
      error: 'Could not identify your Rock profile.',
    });

    expect(mockCreateClient.mock.calls.length).toBe(calls);
    expect(rows()).toHaveLength(1);
  });
});

describe('accept races and recovery', () => {
  it('accept and dismiss racing: exactly one wins and the create matches it', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501]);

    const [accept, dismiss] = await Promise.all([
      resolveEventSuggestion({ id: pending.id, action: 'accept' }),
      resolveEventSuggestion({ id: pending.id, action: 'dismiss' }),
    ]);

    const winners = [accept, dismiss].filter((r) => r.success && !r.alreadyResolved);
    expect(winners).toHaveLength(1);
    const loser = loserOf(accept, dismiss);
    expect(loser).toMatchObject({ success: false, alreadyResolved: true });
    expect(mockCreate).toHaveBeenCalledTimes(rows()[0].status === 'accepted' ? 1 : 0);
  });

  it('retakes an accept that stalled without storing runsheet ids', async () => {
    const pending = await seedPending();
    Object.assign(rows()[0], {
      status: 'accepted',
      resolved_by_person_id: 99,
      resolved_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    });
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501, 502]);

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({ success: true, suggestion: { status: 'accepted', resolvedByPersonId: 21, createdRunsheetIds: [501, 502] } });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('retakes a re-accept that died mid-create after an earlier partial accept', async () => {
    const pending = await seedPending();
    // An earlier accept made one session, failed the other and reopened the row.
    rows()[0].created_runsheet_ids = [501];
    mockSession.mockResolvedValue(mnlEditor);
    mockCreate.mockImplementationOnce(async () => {
      throw new Error('function timeout');
    });

    expect((await resolveEventSuggestion({ id: pending.id, action: 'accept' })).success).toBe(false);
    expect(rows()[0]).toMatchObject({ status: 'accepted', created_runsheet_ids: [] });

    rows()[0].resolved_at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    createdOk([501, 502]);
    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({ success: true, suggestion: { status: 'accepted', createdRunsheetIds: [501, 502] } });
    expect(result.alreadyResolved).toBeUndefined();
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it('lets only one of several concurrent retries retake a stalled accept', async () => {
    const pending = await seedPending();
    Object.assign(rows()[0], {
      status: 'accepted',
      resolved_by_person_id: 99,
      resolved_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    });
    mockSession.mockResolvedValue(mnlEditor);
    createdOk([501]);

    const results = await Promise.all(
      [1, 2, 3].map(() => resolveEventSuggestion({ id: pending.id, action: 'accept' })),
    );

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.success && !r.alreadyResolved)).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ status: 'accepted', created_runsheet_ids: [501] });
  });

  it('never retakes an old accept that stored its runsheets', async () => {
    const pending = await seedPending();
    Object.assign(rows()[0], {
      status: 'accepted',
      resolved_by_person_id: 99,
      created_runsheet_ids: [501],
      resolved_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    });
    mockSession.mockResolvedValue(mnlEditor);

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({ success: true, alreadyResolved: true });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(rows()[0]).toMatchObject({ resolved_by_person_id: 99, created_runsheet_ids: [501] });
  });

  it('does not retake an accept that may still be running', async () => {
    const pending = await seedPending();
    Object.assign(rows()[0], { status: 'accepted', resolved_by_person_id: 99, resolved_at: new Date().toISOString() });
    mockSession.mockResolvedValue(mnlEditor);

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({ success: true, alreadyResolved: true });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('closes a failed accept as superseded when a newer suggestion took its place', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    let newerId = '';
    mockCreate.mockImplementationOnce(async () => {
      // While the create runs, a viewer suggests the same event again.
      mockSession.mockResolvedValueOnce(mnlViewer);
      newerId = (await suggestEvent(leadersNight)).suggestion!.id;
      return { success: false, sessions: [{ time: '9AM', title: 'a', status: 'failed' as const, error: 'Rock down' }] };
    });

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toMatchObject({ success: false, suggestion: { id: pending.id, status: 'dismissed' } });
    expect(result.error).toMatch(/newer suggestion/);
    expect(rows().find((r) => r.id === pending.id)!.status).toBe('dismissed');
    expect(rows().find((r) => r.id === newerId)!.status).toBe('pending');
  });

  it('reports a lost claim whose row went back to pending as retryable', async () => {
    const pending = await seedPending();
    mockSession.mockResolvedValue(mnlEditor);
    // Another request holds the row, then reopens it after our claim misses.
    rows()[0].status = 'accepted';
    rows()[0].resolved_at = new Date().toISOString();
    const original = db.client.from;
    let selects = 0;
    db.client.from = (table: string) => {
      const q = original(table);
      const select = q.select.bind(q);
      q.select = ((cols?: string) => {
        selects += 1;
        // 1: load, 2: claim's returning select, 3: reload after the missed claim.
        if (selects === 3) rows()[0].status = 'pending';
        return select(cols);
      }) as any;
      return q;
    };

    const result = await resolveEventSuggestion({ id: pending.id, action: 'accept' });

    expect(result).toEqual({
      success: false,
      error: 'This suggestion changed while you were reviewing it. Please try again.',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

function loserOf<T extends { success: boolean; alreadyResolved?: boolean }>(a: T, b: T): T {
  return a.success && !a.alreadyResolved ? b : a;
}
