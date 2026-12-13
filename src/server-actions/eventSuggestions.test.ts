import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createClient } from '@supabase/supabase-js';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { createFakeSupabase, type FakeSupabase } from '../../tests/mocks/supabaseFake';
import { listEventSuggestions, resolveEventSuggestion, suggestEvent } from './eventSuggestions';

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
    expect(failed.success).toBe(false);
    expect(rows()[0]).toMatchObject({ status: 'pending', resolved_by_person_id: null });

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
  it.each(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'])('without %s every action reports suggestions unavailable', async (name) => {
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

  it('defaults to the runsheet_ prefix', async () => {
    delete process.env.SUPABASE_PREFIX;
    mockSession.mockResolvedValue(mnlViewer);

    expect((await suggestEvent(leadersNight)).success).toBe(true);
    expect(db.rows('runsheet_event_suggestions')).toHaveLength(1);
  });
});
