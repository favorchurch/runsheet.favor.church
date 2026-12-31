import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { GROW_SCHEDULE_CATEGORY_ID } from '@/lib/growRunsheets';
import { BATCH_ERRORS, BATCH_TIME_BUDGET_MS } from '@/lib/v3/batch/batchInput';
import { CREATE_SERVICE_ERRORS } from '@/lib/v3/services/createServiceInput';
import { editorOf, growEditor, viewerOf } from '@/lib/v3/services/testSessions';
import { CATEGORY_TREE, SATURDAY_5PM, SUNDAY_9AM } from '@/server-actions/v3/services/testRock';
import { revalidatePath } from 'next/cache';
import * as createBatchModule from './createBatch';
import * as getBatchOptionsModule from './getBatchOptions';
import { createBatch, type CreateBatchInput } from './createBatch';
import { getBatchOptions } from './getBatchOptions';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockCreateServiceRunsheet', () => ({ rockCreateServiceRunsheet: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));
jest.mock('@/server-actions/runsheetAuthorization', () => {
  const actual = jest.requireActual<typeof import('@/server-actions/runsheetAuthorization')>('@/server-actions/runsheetAuthorization');
  return { ...actual, assertRunsheetEditAccess: jest.fn(actual.assertRunsheetEditAccess) };
});

const session = jest.mocked(getRockSession);
const get = jest.mocked(rockGet);
const post = jest.mocked(rockPost);
const create = jest.mocked(rockCreateServiceRunsheet);
const details = jest.mocked(rockGetRunsheetDetails);
const bulkSave = jest.mocked(rockBulkSaveRunsheetItems);
const revalidate = jest.mocked(revalidatePath);
const access = jest.mocked(assertRunsheetEditAccess);
const realAccess = jest.requireActual<typeof import('@/server-actions/runsheetAuthorization')>(
  '@/server-actions/runsheetAuthorization',
).assertRunsheetEditAccess;

const at = (ical: string, time: string) => ical.replace(/T090000/g, `T${time}`);
/** Sunday 9AM, 11AM and 4PM sessions of one service ending 31 Jan 2027 (7 dates from 20 Dec), plus another service. */
const SCHEDULES = [
  { Id: 55, Name: 'MNL Crowne 9AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM, EffectiveEndDate: '2027-01-31' },
  { Id: 56, Name: 'MNL Crowne 11AM', CategoryId: 416, iCalendarContent: at(SUNDAY_9AM, '110000'), EffectiveEndDate: '2027-01-31' },
  { Id: 57, Name: 'MNL Crowne 4PM', CategoryId: 416, iCalendarContent: at(SUNDAY_9AM, '160000'), EffectiveEndDate: '2027-01-31' },
  { Id: 58, Name: 'MNL Prayer Night 7PM', CategoryId: 416, iCalendarContent: at(SUNDAY_9AM, '190000'), EffectiveEndDate: '2026-12-20' },
];
/** Saturday 5PM from 5 Dec to 9 Jan: 4 sessions from 19 Dec. */
const GROW = [{ id: 70, name: 'Grow 101', iCalendarContent: SATURDAY_5PM, effectiveEndDate: '2027-01-09' }];

/** GROW as Rock's /Schedules returns it (by Id, or the Grow Courses category list). */
const GROW_ROWS = GROW.map((g) => ({ Id: g.id, Name: g.name, CategoryId: GROW_SCHEDULE_CATEGORY_ID, iCalendarContent: g.iCalendarContent, EffectiveEndDate: g.effectiveEndDate }));

let schedules: Array<Record<string, unknown>>;
let nextChannel: number;

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  access.mockImplementation(realAccess);
  schedules = SCHEDULES;
  nextChannel = 7001;
  jest.mocked(fetchGrowSchedules).mockResolvedValue(GROW);
  get.mockImplementation((async (url: string, params?: { $filter?: string }) => {
    if (url === '/Categories') return CATEGORY_TREE;
    if (url === '/Schedules') {
      const id = params?.$filter?.match(/^Id eq (\d+)$/)?.[1];
      if (id) return [...schedules, ...GROW_ROWS].filter((s) => String(s.Id) === id);
      return params?.$filter?.startsWith(`CategoryId eq ${GROW_SCHEDULE_CATEGORY_ID} `) ? GROW_ROWS : schedules;
    }
    return null;
  }) as never);
  create.mockImplementation((async () => ({ success: true, id: nextChannel++ })) as never);
  bulkSave.mockResolvedValue({ success: true } as never);
});

/** Rock changes Grow 101's end to `end`; only uncached reads see it, cached ones (and fetchGrowSchedules) stay stale. */
function extendGrowCourseUncached(end: string) {
  const fresh = get.getMockImplementation()!;
  get.mockImplementation((async (url: string, params?: { $filter?: string }, noCache?: boolean) => {
    const rows = await fresh(url, params as never, noCache);
    if (url !== '/Schedules' || noCache !== true || !Array.isArray(rows)) return rows;
    return rows.map((s: Record<string, unknown>) => (s.Id === 70 ? { ...s, EffectiveEndDate: end } : s));
  }) as never);
}

const asEditor = (campus = 'MNL') => session.mockResolvedValue(editorOf(campus) as never);
const sundayBatch = (extra: Partial<CreateBatchInput>): CreateBatchInput => ({
  campus: 'MNL',
  type: 'sunday',
  date: '2026-12-20',
  scheduleId: 55,
  mode: 'sessions',
  ...extra,
});
const createdTitles = () => create.mock.calls.map((c) => c[0]);
const statuses = (result: Awaited<ReturnType<typeof createBatch>>) => (result.ok ? result.rows.map((r) => r.status) : result);

describe('createBatch: All sessions on this date', () => {
  it('refuses a read caller before planning or creating', async () => {
    asEditor();
    const result = await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), () => createBatch(sundayBatch({})));
    expect(result).toEqual({ ok: false, code: 'forbidden', message: 'Rock writes are not available on this path.' });
    expect(get).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('creates each session of the service once, in list order, through the duplicate-checking create', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({}));
    expect(result).toEqual({
      ok: true,
      rows: [
        { key: '55:2026-12-20', scheduleId: 55, date: '2026-12-20', time: '9AM', title: 'MNL Crowne // December 20, 2026 // 9AM', status: 'created', channelId: 7001, startApplied: true },
        { key: '56:2026-12-20', scheduleId: 56, date: '2026-12-20', time: '11AM', title: 'MNL Crowne // December 20, 2026 // 11AM', status: 'created', channelId: 7002, startApplied: true },
        { key: '57:2026-12-20', scheduleId: 57, date: '2026-12-20', time: '4PM', title: 'MNL Crowne // December 20, 2026 // 4PM', status: 'created', channelId: 7003, startApplied: true },
      ],
    });
    expect(create.mock.calls.map((c) => c[3])).toEqual([{ skipIfExists: true }, { skipIfExists: true }, { skipIfExists: true }]);
    expect(post).not.toHaveBeenCalled();
  });

  it('refuses it for a service with one session on the date and creates nothing', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ scheduleId: 58 }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { createFor: BATCH_ERRORS.notOffered } });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('createBatch: Upcoming dates', () => {
  it('creates the chosen date and the ones after it, as many as asked', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: 3 }));
    expect(statuses(result)).toEqual(['created', 'created', 'created']);
    expect(createdTitles()).toEqual([
      'MNL Crowne // December 20, 2026 // 9AM',
      'MNL Crowne // December 27, 2026 // 9AM',
      'MNL Crowne // January 3, 2027 // 9AM',
    ]);
  });

  it('accepts every date Rock has coming up', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: 7 }));
    expect(statuses(result)).toHaveLength(7);
    expect(createdTitles().at(-1)).toBe('MNL Crowne // January 31, 2027 // 9AM');
  });

  it.each([1, 8, 0, 2.5, undefined, '3'])('refuses a count of %p with a typed error and creates nothing', async (count) => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: count as number }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { count: 'Enter a number from 2 to 7.' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('creates every date Rock lists for an open-ended schedule, and refuses one more', async () => {
    asEditor();
    schedules = SCHEDULES.map((s) => (s.Id === 55 ? { ...s, EffectiveEndDate: null } : s));
    const options = await getBatchOptions({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    const max = options.ok ? options.options.upcoming?.max ?? 0 : 0;
    expect(max).toBeGreaterThan(12);

    const over = await createBatch(sundayBatch({ mode: 'upcoming', count: max + 1 }));
    expect(over).toEqual({ ok: false, code: 'validation', fieldErrors: { count: `Enter a number from 2 to ${max}.` } });
    expect(create).not.toHaveBeenCalled();

    const all = await createBatch(sundayBatch({ mode: 'upcoming', count: max }));
    expect(statuses(all)).toEqual(Array(max).fill('created'));
    expect(createdTitles()).toEqual(options.ok ? options.options.upcoming?.rows.map((r) => r.title) : []);
  });

  it('refuses it when the schedule has no date after the chosen one', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ scheduleId: 58, mode: 'upcoming', count: 2 }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { createFor: BATCH_ERRORS.notOffered } });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a new schedule: a batch only runs from an existing one', async () => {
    asEditor();
    const result = await createBatch({
      ...sundayBatch({ mode: 'upcoming', count: 2 }),
      scheduleId: undefined as never,
      newSchedule: { name: 'Friday Night', repeats: 'weekly', startTime: '19:00', endTime: '21:00', days: ['FR'] },
    } as never);
    expect(result).toMatchObject({ ok: false, code: 'validation', fieldErrors: { createFor: BATCH_ERRORS.newSchedule } });
    expect(create).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('createBatch: prep start on several dates', () => {
  it('gives every date the same distance to its event: none is handed a stored start, not even the template\'s', async () => {
    asEditor();
    details.mockResolvedValue({
      success: true,
      data: { name: 'MNL // Template', startTime: '6:00:00 AM', items: [{ id: 1, order: 1, title: 'Huddle', attributeValues: {} }] },
    } as never);
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: 3, templateId: 30 }));
    expect(statuses(result)).toEqual(['created', 'created', 'created']);
    // The sixth argument of the save is the stored start.
    expect(bulkSave.mock.calls.map((call) => call[5])).toEqual([undefined, undefined, undefined]);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('createBatch: Grow course', () => {
  const growBatch = (extra: Partial<CreateBatchInput>): CreateBatchInput => ({
    campus: 'MNL',
    type: 'grow',
    date: '2026-12-19',
    scheduleId: 70,
    mode: 'course',
    ...extra,
  });

  it('creates all remaining sessions of the course for a Grow editor', async () => {
    session.mockResolvedValue(growEditor as never);
    const result = await createBatch(growBatch({}));
    expect(statuses(result)).toEqual(['created', 'created', 'created', 'created']);
    expect(createdTitles()).toEqual([
      'MNL Grow 101 // December 19, 2026 // 5PM',
      'MNL Grow 101 // December 26, 2026 // 5PM',
      'MNL Grow 101 // January 2, 2027 // 5PM',
      'MNL Grow 101 // January 9, 2027 // 5PM',
    ]);
  });

  it('skips the sessions of the course that already have a runsheet, for a Grow editor', async () => {
    session.mockResolvedValue(growEditor as never);
    create.mockImplementation((async (title: string) =>
      title.includes('December 26') ? { success: true, id: 6100, skipped: true } : { success: true, id: nextChannel++ }) as never);
    details.mockResolvedValue({ success: true, data: { name: 'new', items: [] } } as never);
    const result = await createBatch(growBatch({ empty: true }));
    expect(statuses(result)).toEqual(['created', 'skipped', 'created', 'created']);
    expect(bulkSave.mock.calls.map((c) => c[0])).not.toContain(6100);
    expect(post).not.toHaveBeenCalled();
  });

  it('plans every session of a course Rock just extended, past a stale cached Grow list', async () => {
    session.mockResolvedValue(growEditor as never);
    extendGrowCourseUncached('2027-01-23');
    const result = await createBatch(growBatch({}));
    expect(result.ok && result.rows.map((r) => r.date)).toEqual([
      '2026-12-19', '2026-12-26', '2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23',
    ]);
  });

  it('offers no Upcoming dates for a Grow course', async () => {
    session.mockResolvedValue(growEditor as never);
    const result = await createBatch(growBatch({ mode: 'upcoming', count: 2 }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { createFor: BATCH_ERRORS.notOffered } });
    expect(create).not.toHaveBeenCalled();
  });

  it('offers no course batch outside Grow', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'course' }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { createFor: BATCH_ERRORS.notOffered } });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('createBatch: existing runsheets', () => {
  it('skips a runsheet Rock already has and leaves it as it was', async () => {
    asEditor();
    create.mockImplementation((async (title: string) =>
      title.includes('11AM') ? { success: true, id: 6100, skipped: true } : { success: true, id: nextChannel++ }) as never);
    details.mockResolvedValue({ success: true, data: { name: 'new', items: [] } } as never);
    const result = await createBatch(sundayBatch({ empty: true }));
    expect(result.ok && result.rows.map((r) => [r.status, 'channelId' in r ? r.channelId : null])).toEqual([
      ['created', 7001],
      ['skipped', 6100],
      ['created', 7002],
    ]);
    expect(result.ok && result.rows.map((r) => r.status === 'created' && r.startApplied)).toEqual([true, false, true]);
    // Only the new ones get the empty start; the existing runsheet is not written.
    expect(bulkSave.mock.calls.map((c) => c[0])).toEqual([7001, 7002]);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('createBatch: permissions', () => {
  it.each([
    ['a viewer', viewerOf('MNL'), 'sunday', CREATE_SERVICE_ERRORS.notEditor],
    ['an editor of another campus', editorOf('BNE'), 'sunday', CREATE_SERVICE_ERRORS.type],
    ['a Grow editor for a Sunday service', growEditor, 'sunday', CREATE_SERVICE_ERRORS.type],
    ['a Brisbane editor for a Grow course', editorOf('BNE'), 'grow', CREATE_SERVICE_ERRORS.type],
  ])('refuses %s before any Rock write', async (_label, who, type, message) => {
    session.mockResolvedValue(who as never);
    const result = await createBatch(sundayBatch({ type, scheduleId: type === 'grow' ? 70 : 55, mode: type === 'grow' ? 'course' : 'sessions' }));
    expect(result).toEqual({ ok: false, code: 'forbidden', message });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses the whole batch, not part of it, when one runsheet fails the edit gate', async () => {
    asEditor();
    access.mockImplementation((async (who: never, title: string) =>
      title.includes('4PM') ? { allowed: false, error: 'No access to this runsheet.' } : realAccess(who, title)) as never);
    const result = await createBatch(sundayBatch({}));
    expect(result).toEqual({ ok: false, code: 'forbidden', message: 'No access to this runsheet.' });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('createBatch: failures and Try again', () => {
  it('reports a failed row alone and keeps the runsheets created before and after it', async () => {
    asEditor();
    create.mockImplementation((async (title: string) =>
      title.includes('11AM') ? { success: false, error: 'Failed to create runsheet.' } : { success: true, id: nextChannel++ }) as never);
    const result = await createBatch(sundayBatch({}));
    expect(result.ok && result.rows.map((r) => [r.key, r.status])).toEqual([
      ['55:2026-12-20', 'created'],
      ['56:2026-12-20', 'failed'],
      ['57:2026-12-20', 'created'],
    ]);
    expect(result.ok && result.rows[1]).toMatchObject({ code: 'runsheet_failed', message: CREATE_SERVICE_ERRORS.runsheetFailed });
    expect(create).toHaveBeenCalledTimes(3);
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps going when Rock throws for one row', async () => {
    asEditor();
    create.mockImplementation((async (title: string) => {
      if (title.includes('9AM')) throw new Error('Rock API error: 500');
      return { success: true, id: nextChannel++ };
    }) as never);
    const result = await createBatch(sundayBatch({}));
    expect(statuses(result)).toEqual(['failed', 'created', 'created']);
  });

  it('retries only the failed row, and a row created meanwhile comes back skipped', async () => {
    asEditor();
    create.mockImplementation((async (title: string) =>
      title.includes('December 27') ? { success: false } : { success: true, id: nextChannel++ }) as never);
    const first = await createBatch(sundayBatch({ mode: 'upcoming', count: 3, scheduleId: 56 }));
    expect(statuses(first)).toEqual(['created', 'failed', 'created']);

    create.mockReset();
    create.mockImplementation((async (title: string) =>
      title.includes('December 27') ? { success: true, id: 6200, skipped: true } : { success: true, id: nextChannel++ }) as never);
    const retry = await createBatch(sundayBatch({ mode: 'upcoming', count: 3, scheduleId: 56, only: ['56:2026-12-27'] }));
    expect(retry).toEqual({
      ok: true,
      rows: [
        { key: '56:2026-12-27', scheduleId: 56, date: '2026-12-27', time: '11AM', title: 'MNL Crowne // December 27, 2026 // 11AM', status: 'skipped', channelId: 6200 },
      ],
    });
    expect(createdTitles()).toEqual(['MNL Crowne // December 27, 2026 // 11AM']);

    // Running the whole batch again creates only what Rock does not have.
    create.mockReset();
    details.mockResolvedValue({ success: true, data: { name: 'new', items: [] } } as never);
    create.mockImplementation((async (title: string) =>
      title.includes('December 27') ? { success: true, id: 7100 } : { success: true, id: 6300, skipped: true }) as never);
    const again = await createBatch(sundayBatch({ mode: 'upcoming', count: 3, scheduleId: 56, empty: true }));
    expect(statuses(again)).toEqual(['skipped', 'created', 'skipped']);
    expect(bulkSave.mock.calls.map((c) => c[0])).toEqual([7100]);
  });

  it('retries a row by key after Rock lists fewer dates than the first run', async () => {
    asEditor();
    // The first run asked for 7; Rock now ends the schedule on 10 Jan, so it lists 4.
    schedules = SCHEDULES.map((s) => (s.Id === 55 ? { ...s, EffectiveEndDate: '2027-01-10' } : s));
    const retry = await createBatch(sundayBatch({ mode: 'upcoming', count: 7, only: ['55:2027-01-10'] }));
    expect(statuses(retry)).toEqual(['created']);
    expect(createdTitles()).toEqual(['MNL Crowne // January 10, 2027 // 9AM']);
  });

  it.each([1, 0, 2.5, undefined])('refuses a retry with a count of %p and creates nothing', async (count) => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: count as number, only: ['55:2026-12-20'] }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { count: 'Enter a number from 2 to 7.' } });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([8, 30])('accepts a retry with a first-run count of %p past what Rock lists now', async (count) => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count, only: ['55:2026-12-20'] }));
    expect(statuses(result)).toEqual(['created']);
  });

  it('refuses a retry key past the requested count and creates nothing', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: 2, only: ['55:2027-01-03'] }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { rows: BATCH_ERRORS.rows } });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses to retry a row that is not in the batch', async () => {
    asEditor();
    const result = await createBatch(sundayBatch({ only: ['55:2026-12-27'] }));
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { rows: BATCH_ERRORS.rows } });
    expect(create).not.toHaveBeenCalled();
  });

  it('returns rows it had no time for as failed, retryable, and creates none of them', async () => {
    asEditor();
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    create.mockImplementation((async () => {
      now += BATCH_TIME_BUDGET_MS / 2;
      return { success: true, id: nextChannel++ };
    }) as never);
    const result = await createBatch(sundayBatch({ mode: 'upcoming', count: 4 }));
    expect(statuses(result)).toEqual(['created', 'created', 'failed', 'failed']);
    expect(create).toHaveBeenCalledTimes(2);
    const left = result.ok ? result.rows.filter((r) => r.status === 'failed') : [];
    expect(left.map((r) => r.status === 'failed' && [r.key, r.code, r.message])).toEqual([
      ['55:2027-01-03', 'unavailable', BATCH_ERRORS.notReached],
      ['55:2027-01-10', 'unavailable', BATCH_ERRORS.notReached],
    ]);

    // Try again with those keys creates them.
    now = 2_000_000;
    create.mockReset();
    create.mockImplementation((async () => ({ success: true, id: nextChannel++ })) as never);
    const retry = await createBatch(sundayBatch({ mode: 'upcoming', count: 4, only: left.map((r) => r.key) }));
    expect(statuses(retry)).toEqual(['created', 'created']);
  });

  it('creates nothing when Rock cannot be read to plan the batch', async () => {
    asEditor();
    get.mockRejectedValue(new Error('Rock API error: 503') as never);
    const result = await createBatch(sundayBatch({}));
    expect(result).toEqual({ ok: false, code: 'unavailable', message: BATCH_ERRORS.rockUnavailable });
    expect(create).not.toHaveBeenCalled();
  });

  it('reports a template from another campus on each row without writing', async () => {
    asEditor();
    details.mockResolvedValue({ success: true, data: { name: 'BNE // Template', items: [] } } as never);
    const result = await createBatch(sundayBatch({ templateId: 30 }));
    expect(result.ok && result.rows.map((r) => r.status === 'failed' && [r.code, r.message])).toEqual([
      ['validation', CREATE_SERVICE_ERRORS.template],
      ['validation', CREATE_SERVICE_ERRORS.template],
      ['validation', CREATE_SERVICE_ERRORS.template],
    ]);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("'use server' modules", () => {
  it.each([
    ['createBatch', createBatchModule],
    ['getBatchOptions', getBatchOptionsModule],
  ])('%s exports only async functions, as Next.js server actions require', (_name, mod) => {
    for (const [name, value] of Object.entries(mod)) {
      expect([name, typeof value === 'function' && value.constructor.name]).toEqual([name, 'AsyncFunction']);
    }
  });
});

describe('getBatchOptions', () => {
  it('returns the sessions and upcoming dates for a Sunday schedule', async () => {
    asEditor();
    const result = await getBatchOptions({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.options.sessions?.map((r) => r.time)).toEqual(['9AM', '11AM', '4PM']);
    expect(result.options.upcoming).toMatchObject({ max: 7, defaultCount: 4 });
    expect(result.options.course).toBeNull();
  });

  it('lists every remaining session of a course Rock just extended, past a stale cached Grow list', async () => {
    session.mockResolvedValue(growEditor as never);
    extendGrowCourseUncached('2027-01-23');
    const result = await getBatchOptions({ campus: 'MNL', type: 'grow', date: '2026-12-19', scheduleId: 70 });
    expect(result.ok && result.options.course?.map((r) => r.date)).toEqual([
      '2026-12-19', '2026-12-26', '2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23',
    ]);
  });

  it('offers the course from a date only the just-extended calendar has', async () => {
    session.mockResolvedValue(growEditor as never);
    extendGrowCourseUncached('2027-01-23');
    const result = await getBatchOptions({ campus: 'MNL', type: 'grow', date: '2027-01-16', scheduleId: 70 });
    expect(result.ok && result.options.course?.map((r) => r.date)).toEqual(['2027-01-16', '2027-01-23']);
  });

  it('drops the sessions of a course Rock just shortened, past a stale cached Grow list', async () => {
    session.mockResolvedValue(growEditor as never);
    extendGrowCourseUncached('2026-12-26');
    const result = await getBatchOptions({ campus: 'MNL', type: 'grow', date: '2026-12-19', scheduleId: 70 });
    expect(result.ok && result.options.course?.map((r) => r.date)).toEqual(['2026-12-19', '2026-12-26']);
  });

  it('returns no options for a one-time session', async () => {
    asEditor();
    const result = await getBatchOptions({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 58 });
    expect(result).toEqual({ ok: true, options: { sessions: null, upcoming: null, course: null } });
  });

  it('refuses someone who cannot create the service', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    const result = await getBatchOptions({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result).toEqual({ ok: false, error: CREATE_SERVICE_ERRORS.type });
    expect(get).not.toHaveBeenCalled();
  });

  it('refuses a malformed request', async () => {
    asEditor();
    const result = await getBatchOptions({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 0 });
    expect(result).toEqual({ ok: false, error: BATCH_ERRORS.choose });
  });
});

describe('createBatch refreshes cached tabs after its own writes', () => {
  beforeEach(() => {
    asEditor();
  });

  it('revalidates the layout when sessions are created', async () => {
    const result = await createBatch(sundayBatch({}));
    expect(statuses(result)).toEqual(['created', 'created', 'created']);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('does not revalidate when every session already exists', async () => {
    create.mockResolvedValue({ success: true, id: 7001, skipped: true } as never);
    const result = await createBatch(sundayBatch({}));
    expect(statuses(result)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('does not revalidate when Rock fails every session', async () => {
    create.mockRejectedValue(new Error('Rock down') as never);
    const result = await createBatch(sundayBatch({}));
    expect(statuses(result)).toEqual(['failed', 'failed', 'failed']);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('does not revalidate a batch refused before any write', async () => {
    const result = await createBatch(sundayBatch({ date: 'not-a-date' }));
    expect(result.ok).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
  });
});
