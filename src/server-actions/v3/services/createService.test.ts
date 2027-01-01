import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { CREATE_SERVICE_ERRORS } from '@/lib/v3/services/createServiceInput';
import { editorOf, globalEditor, growEditor, viewerOf } from '@/lib/v3/services/testSessions';
import { revalidatePath } from 'next/cache';
import { createService } from './createService';
import { CATEGORY_TREE, fakeRedis, SATURDAY_5PM, SUNDAY_9AM } from './testRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockCreateServiceRunsheet', () => ({ rockCreateServiceRunsheet: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const session = jest.mocked(getRockSession);
const get = jest.mocked(rockGet);
const post = jest.mocked(rockPost);
const create = jest.mocked(rockCreateServiceRunsheet);
const details = jest.mocked(rockGetRunsheetDetails);
const bulkSave = jest.mocked(rockBulkSaveRunsheetItems);
const revalidate = jest.mocked(revalidatePath);

let schedules: Array<Record<string, unknown>>;
let sameNamed: Array<Record<string, unknown>>;

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  schedules = [];
  sameNamed = [];
  jest.mocked(fetchGrowSchedules).mockResolvedValue([]);
  get.mockImplementation((async (url: string, params?: { $filter?: string }) => {
    if (url === '/Categories') return CATEGORY_TREE;
    if (url === '/Schedules') return params?.$filter?.includes('Name eq') ? sameNamed : schedules;
    return null;
  }) as never);
  post.mockResolvedValue(901 as never);
  create.mockResolvedValue({ success: true, id: 7001 } as never);
  bulkSave.mockResolvedValue({ success: true } as never);
});

const asEditor = (campus = 'MNL') => session.mockResolvedValue(editorOf(campus) as never);
const once = { name: 'Christmas Eve Candlelight', repeats: 'once' as const, startTime: '18:00', endTime: '19:30' };
const onceIcal =
  'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224T180000\r\nDTEND:20261224T193000\r\nEND:VEVENT\r\nEND:VCALENDAR';

describe('createService with a new schedule', () => {
  it.each([
    ['MNL', 'sunday', 302],
    ['BNE', 'sunday', 303],
    ['SEL', 'sunday', 304],
    ['MNL', 'youth', 479],
    ['BNE', 'youth', 478],
    ['SEL', 'youth', 480],
    ['MNL', 'kids', 472],
    ['BNE', 'kids', 471],
    ['SEL', 'kids', 473],
    ['MNL', 'events', 305],
    ['BNE', 'events', 306],
    ['SEL', 'events', 307],
  ] as Array<[RunsheetCampusCode, ServiceType, number]>)('files a %s %s schedule in category %i and posts nothing else', async (campus, type, categoryId) => {
    asEditor(campus);
    const result = await createService({ campus, type, date: '2026-12-24', newSchedule: once });

    expect(result).toEqual(expect.objectContaining({ ok: true, scheduleId: 901, scheduleCreated: true, existed: false }));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/Schedules', {
      Name: 'Christmas Eve Candlelight',
      IsActive: true,
      iCalendarContent: onceIcal,
      CategoryId: categoryId,
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatch(new RegExp(`^${campus} Christmas Eve Candlelight.* // December 24, 2026 // 6PM$`));
  });

  it('writes the weekly rule and creates the runsheet for the first date only', async () => {
    asEditor('BNE');
    const result = await createService({
      campus: 'BNE',
      type: 'youth',
      date: '2026-12-13',
      newSchedule: { name: 'Friday Night', repeats: 'weekly', startTime: '19:00', endTime: '21:00', days: ['FR'], lastDate: '2027-03-26' },
    });

    expect(result).toMatchObject({ ok: true, title: 'BNE Friday Night Youth // December 18, 2026 // 7PM' });
    expect(post.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        iCalendarContent:
          'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261218T190000\r\nDTEND:20261218T210000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270326T235959;BYDAY=FR\r\nEND:VEVENT\r\nEND:VCALENDAR',
        CategoryId: 478,
      }),
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith('BNE Friday Night Youth // December 18, 2026 // 7PM', 13, undefined, { skipIfExists: true });
  });

  const fridayNight = { name: 'Friday Night', repeats: 'weekly' as const, startTime: '19:00', endTime: '21:00', days: ['FR'], lastDate: '2027-03-26' };

  it('reuses the weekly schedule it wrote itself when the same request is retried', async () => {
    asEditor('BNE');
    sameNamed = [
      {
        Id: 446,
        iCalendarContent:
          'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261218T190000\r\nDTEND:20261218T210000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270326T235959;BYDAY=FR\r\nEND:VEVENT\r\nEND:VCALENDAR',
      },
    ];
    const result = await createService({ campus: 'BNE', type: 'youth', date: '2026-12-13', newSchedule: fridayNight });
    expect(result).toMatchObject({ ok: true, scheduleId: 446, scheduleCreated: false });
    expect(post).not.toHaveBeenCalled();
  });

  it('adds a new schedule rather than reusing one with a midnight UNTIL, which Rock reads as dropping the last date', async () => {
    asEditor('BNE');
    sameNamed = [
      {
        Id: 445,
        iCalendarContent:
          'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261218T190000\r\nDTEND:20261218T210000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270326T000000;BYDAY=FR\r\nEND:VEVENT\r\nEND:VCALENDAR',
      },
    ];
    const result = await createService({ campus: 'BNE', type: 'youth', date: '2026-12-13', newSchedule: fridayNight });
    expect(result).toMatchObject({ ok: true, scheduleId: 901, scheduleCreated: true });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        iCalendarContent: expect.stringContaining('RRULE:FREQ=WEEKLY;UNTIL=20270326T235959;BYDAY=FR'),
      }),
    );
  });


  it('adds no schedule when a runsheet for that title already exists', async () => {
    asEditor();
    get.mockImplementation((async (url: string, params?: { $filter?: string }) => {
      if (url === '/ContentChannels' && params?.$filter?.includes("Name eq 'MNL Christmas Eve Candlelight // December 24, 2026 // 6PM'")) {
        return [{ Id: 6100 }];
      }
      return url === '/Categories' ? CATEGORY_TREE : null;
    }) as never);
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { name: CREATE_SERVICE_ERRORS.serviceExists } });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['sunday', 'Kids Christmas Special'],
    ['events', 'FY Camp Night'],
    ['events', 'Grow Night'],
    ['youth', 'Kids Worship'],
  ] as Array<[ServiceType, string]>)('refuses a %s schedule named "%s" that would read as another type', async (type, name) => {
    asEditor();
    const result = await createService({ campus: 'MNL', type, date: '2026-12-24', newSchedule: { ...once, name } });
    expect(result).toMatchObject({ ok: false, code: 'validation', fieldErrors: { name: expect.stringContaining('another type') } });
    expect(post).not.toHaveBeenCalled();
  });

  it('reuses the end-of-day schedule when a midnight-UNTIL twin with the same name sits beside it', async () => {
    asEditor('BNE');
    sameNamed = [
      {
        Id: 445,
        iCalendarContent:
          'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261218T190000\r\nDTEND:20261218T210000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270326T000000;BYDAY=FR\r\nEND:VEVENT\r\nEND:VCALENDAR',
      },
      {
        Id: 446,
        iCalendarContent:
          'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261218T190000\r\nDTEND:20261218T210000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270326T235959;BYDAY=FR\r\nEND:VEVENT\r\nEND:VCALENDAR',
      },
    ];
    const result = await createService({ campus: 'BNE', type: 'youth', date: '2026-12-13', newSchedule: fridayNight });
    expect(result).toMatchObject({ ok: true, scheduleId: 446, scheduleCreated: false });
    expect(post).not.toHaveBeenCalled();
  });

  it('reuses a schedule with the same name and timing in the same folder instead of adding another', async () => {
    asEditor();
    sameNamed = [{ Id: 444, iCalendarContent: onceIcal.replace(/\r\n/g, '\n') }];
    const result = await createService({
      campus: 'MNL',
      type: 'events',
      date: '2026-12-24',
      newSchedule: { ...once, name: "Pastor's Carols" },
    });
    expect(result).toMatchObject({ ok: true, scheduleId: 444, scheduleCreated: false });
    expect(post).not.toHaveBeenCalled();
    const lookup = get.mock.calls.find(([url, params]) => url === '/Schedules' && String(params?.$filter).includes('Name eq'));
    expect(lookup?.[1]?.$filter).toBe("CategoryId eq 305 and IsActive eq true and Name eq 'Pastor''s Carols'");
  });

  it('adds a new schedule when the same-named one runs at another time', async () => {
    asEditor();
    sameNamed = [{ Id: 444, iCalendarContent: onceIcal.replace('T180000', 'T170000') }];
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: true, scheduleId: 901, scheduleCreated: true });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('refuses a caller who may not write before the create lock, also for a service that already exists', async () => {
    asEditor();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    create.mockResolvedValue({ success: true, id: 7001, existed: true } as never);
    const { runAsCaller } = await import('@/auth0-hooks/server/callerSession');

    const result = await runAsCaller({ ...editorOf('MNL'), personId: 1, personIds: [1] } as never, () =>
      createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once }),
    );

    expect(result).toEqual({ ok: false, code: 'forbidden', message: 'Rock writes are not available on this path.' });
    expect(redisCommand).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('lets only one of two simultaneous submits write to Rock', async () => {
    asEditor();
    const request = { campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once };
    const results = await Promise.all([createService(request), createService(request)]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(results.map((r) => (r.ok ? 'ok' : r.code)).sort()).toEqual(['in_progress', 'ok']);
    // The claim is released afterwards, so a later retry goes through.
    expect(await createService(request)).toMatchObject({ ok: true });
  });

  it('writes nothing when the shared lock is configured but down', async () => {
    asEditor();
    const redis = fakeRedis();
    redis.state.down = true;
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(redis.command as never);
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code: 'unavailable', message: CREATE_SERVICE_ERRORS.unavailable });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('returns unavailable and writes nothing when Redis rejects the claim', async () => {
    asEditor();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockRejectedValue(new Error('ECONNRESET') as never);
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code: 'unavailable', message: CREATE_SERVICE_ERRORS.unavailable });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('claims the service title in Redis and releases it afterwards', async () => {
    asEditor();
    const redis = fakeRedis();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(redis.command as never);
    let heldDuringWrite: string | undefined;
    post.mockImplementation((async () => {
      heldDuringWrite = redis.state.store.get('runsheet:v3:create-service:mnl christmas eve candlelight // december 24, 2026 // 6pm');
      return 901;
    }) as never);
    expect(await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once })).toMatchObject({ ok: true });
    expect(heldDuringWrite).toMatch(/^[0-9a-f-]{36}$/);
    expect(redis.state.store.size).toBe(0);
  });

  it('stops before creating the runsheet when the lease was lost during the schedule write', async () => {
    asEditor();
    const redis = fakeRedis();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(redis.command as never);
    post.mockImplementation((async () => {
      // The lease expires and another request claims the same service.
      redis.state.store.clear();
      redis.state.store.set('runsheet:v3:create-service:mnl christmas eve candlelight // december 24, 2026 // 6pm', 'other');
      return 901;
    }) as never);
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({
      ok: false,
      code: 'runsheet_failed',
      message: CREATE_SERVICE_ERRORS.runsheetFailedAfterSchedule,
      scheduleId: 901,
      date: '2026-12-24',
    });
    expect(create).not.toHaveBeenCalled();
    // The other request's lease is untouched.
    expect([...redis.state.store.values()]).toEqual(['other']);
  });

  it.each([
    ['Redis stops answering', 'unknown', 'unavailable', CREATE_SERVICE_ERRORS.unavailable],
    ['another request takes the service', 'lost', 'in_progress', CREATE_SERVICE_ERRORS.inProgress],
  ])('writes nothing when, before the schedule write, %s', async (_label, how, code, message) => {
    asEditor();
    const redis = fakeRedis();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation((async (cmd: Array<string | number>) => {
      const answer = await redis.command(cmd);
      if (cmd[0] === 'SET') {
        if (how === 'unknown') redis.state.down = true;
        else redis.state.store.set(String(cmd[1]).slice(REDIS_KEY_PREFIX.length), 'other');
      }
      return answer;
    }) as never);
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code, message });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('names the new schedule and its first date when the runsheet fails, so a retry can choose it', async () => {
    asEditor('BNE');
    create.mockResolvedValue({ success: false } as never);
    const request = {
      campus: 'BNE',
      type: 'youth',
      date: '2026-12-13',
      newSchedule: { name: 'Friday Night', repeats: 'weekly' as const, startTime: '19:00', endTime: '21:00', days: ['FR'] },
    };
    const failed = await createService(request);
    expect(failed).toMatchObject({ ok: false, code: 'runsheet_failed', scheduleId: 901, date: '2026-12-18' });

    // The retry chooses that schedule on that date and creates the runsheet.
    create.mockResolvedValue({ success: true, id: 7001 } as never);
    schedules = [{ Id: 901, Name: 'Friday Night', CategoryId: 478, iCalendarContent: post.mock.calls[0][1].iCalendarContent }];
    if (failed.ok || failed.code !== 'runsheet_failed' || !failed.date) throw new Error('expected the failed schedule and date');
    const retried = await createService({ campus: 'BNE', type: 'youth', date: failed.date, scheduleId: 901 });
    expect(retried).toMatchObject({ ok: true, title: 'BNE Friday Night Youth // December 18, 2026 // 7PM', scheduleId: 901 });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('returns a typed error and creates nothing when Rock rejects the schedule', async () => {
    asEditor();
    post.mockRejectedValue(new Error('Rock API error: 400 Bad Request') as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code: 'schedule_rejected', message: CREATE_SERVICE_ERRORS.scheduleRejected });
    expect(create).not.toHaveBeenCalled();
    expect(bulkSave).not.toHaveBeenCalled();
  });

  it('treats a schedule response with no id as rejected', async () => {
    asEditor();
    post.mockResolvedValue({ Message: 'nope' } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: false, code: 'schedule_rejected' });
    expect(create).not.toHaveBeenCalled();
  });

  it('names the added schedule when the runsheet then fails, so a retry reuses it', async () => {
    asEditor();
    create.mockResolvedValue({ success: false, error: 'Failed to create runsheet.' } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({
      ok: false,
      code: 'runsheet_failed',
      message: CREATE_SERVICE_ERRORS.runsheetFailedAfterSchedule,
      scheduleId: 901,
      date: '2026-12-24',
    });
  });
});

describe('createService permissions', () => {
  it.each([
    ['a viewer', viewerOf('MNL'), 'MNL', 'sunday', CREATE_SERVICE_ERRORS.notEditor],
    ['an editor of another campus', editorOf('BNE'), 'MNL', 'sunday', CREATE_SERVICE_ERRORS.type],
    ['a Grow editor for a Sunday service', growEditor, 'MNL', 'sunday', CREATE_SERVICE_ERRORS.type],
    ['a Grow editor adding a Grow schedule', growEditor, 'MNL', 'grow', CREATE_SERVICE_ERRORS.addSchedule],
    ['a Manila planner adding a Grow schedule', editorOf('MNL'), 'MNL', 'grow', CREATE_SERVICE_ERRORS.addSchedule],
  ])('refuses %s before any Rock write', async (_label, who, campus, type, message) => {
    session.mockResolvedValue(who as never);
    const result = await createService({ campus, type, date: '2026-12-24', newSchedule: once });
    expect(result).toEqual({ ok: false, code: 'forbidden', message });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a global viewer whose edit scope leaves the campus out', async () => {
    session.mockResolvedValue({ ...globalEditor, access: { ...globalEditor.access, runsheetEditCampuses: ['MNL'] } } as never);
    const result = await createService({ campus: 'SEL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: false, code: 'forbidden' });
    expect(post).not.toHaveBeenCalled();
  });

  it('refuses a name that would file the runsheet under another campus', async () => {
    asEditor();
    const result = await createService({ campus: 'MNL', type: 'events', date: '2026-12-24', newSchedule: { ...once, name: 'Brisbane Carols' } });
    expect(result).toMatchObject({ ok: false, code: 'validation', fieldErrors: { name: expect.stringContaining('another campus') } });
    expect(post).not.toHaveBeenCalled();
  });
});

describe('createService validation', () => {
  it.each([
    ['no schedule chosen', {}, { schedule: 'Choose a schedule, or add a new one.' }],
    ['an empty name', { newSchedule: { ...once, name: ' ' } }, { name: 'Enter a schedule name.' }],
    ['a missing end time', { newSchedule: { ...once, endTime: '' } }, { time: 'Enter a start and an end time.' }],
    ['end before start', { newSchedule: { ...once, endTime: '17:59' } }, { time: 'End time must be after start time.' }],
    ['weekly with no day', { newSchedule: { ...once, repeats: 'weekly', days: [] } }, { days: 'Choose at least one day.' }],
  ])('returns the SPEC message for %s and writes nothing', async (_label, extra, fieldErrors) => {
    asEditor();
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', ...extra } as never);
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors });
    expect(post).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('drops the New schedule hint for someone who cannot add schedules', async () => {
    session.mockResolvedValue(growEditor as never);
    expect(await createService({ campus: 'MNL', type: 'grow', date: '2026-12-24' })).toEqual({
      ok: false,
      code: 'validation',
      fieldErrors: { schedule: 'Choose a schedule.' },
    });
  });
});

describe('createService for a Grow course Rock just extended', () => {
  // Saturdays 5PM from 5 Dec; the cached copy ends on 19 Dec, Rock now runs it to 9 Jan.
  const stale = SATURDAY_5PM.replace('BYDAY=SA', 'UNTIL=20261219T000000;BYDAY=SA');
  const fresh = SATURDAY_5PM.replace('BYDAY=SA', 'UNTIL=20270109T000000;BYDAY=SA');

  beforeEach(() => {
    session.mockResolvedValue(growEditor as never);
    jest.mocked(fetchGrowSchedules).mockResolvedValue([
      { id: 477, name: 'MNL Grow - Basics', iCalendarContent: fresh, effectiveEndDate: null },
    ]);
    get.mockImplementation((async (url: string, params?: { $filter?: string }, noCache?: boolean) => {
      if (url !== '/Schedules' || !params?.$filter?.includes('CategoryId eq 483')) return null;
      return [{ Id: 477, Name: 'MNL Grow - Basics', CategoryId: 483, iCalendarContent: noCache ? fresh : stale }];
    }) as never);
  });

  it('reads Grow schedules fresh, so a new date past the cached end is accepted', async () => {
    const result = await createService({ campus: 'MNL', type: 'grow', date: '2026-12-26', scheduleId: 477 });
    expect(result).toMatchObject({ ok: true, title: 'MNL Grow - Basics // December 26, 2026 // 5PM', scheduleId: 477 });
    const growRead = get.mock.calls.find(([url, p]) => url === '/Schedules' && String(p?.$filter).includes('483'));
    expect(growRead?.[2]).toBe(true);
  });
});

describe('createService with an existing schedule', () => {
  beforeEach(() => {
    schedules = [{ Id: 55, Name: 'MNL Crowne 9AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM }];
  });

  it('creates the runsheet from the Rock schedule without writing a schedule', async () => {
    asEditor();
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result).toEqual({
      ok: true,
      channelId: 7001,
      title: 'MNL Crowne // December 20, 2026 // 9AM',
      scheduleId: 55,
      scheduleCreated: false,
      existed: false,
      startApplied: true,
    });
    expect(post).not.toHaveBeenCalled();
    expect(bulkSave).not.toHaveBeenCalled();
  });

  it('refuses a schedule that does not occur on the date', async () => {
    asEditor();
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-19', scheduleId: 55 });
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { schedule: CREATE_SERVICE_ERRORS.scheduleGone } });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a schedule from another campus folder', async () => {
    asEditor('BNE');
    const result = await createService({ campus: 'BNE', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result).toMatchObject({ ok: false, code: 'validation' });
    expect(get.mock.calls.find(([url]) => url === '/Schedules')?.[1]?.$filter).not.toContain('CategoryId eq 416');
  });

  it('leaves an existing runsheet as it was', async () => {
    asEditor();
    create.mockResolvedValue({ success: true, id: 7001, skipped: true } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, empty: true });
    expect(result).toMatchObject({ ok: true, existed: true, startApplied: false });
    expect(bulkSave).not.toHaveBeenCalled();
  });

  it('starts from the chosen template: roster rows and sibling keys dropped, defaults replaced', async () => {
    asEditor();
    details.mockImplementation((async (id: number) =>
      id === 30
        ? {
            success: true,
            data: {
              name: 'MNL // Youth Template',
              items: [
                { id: 1, title: 'Welcome', order: 1, duration: 5, attributeValues: { [SIBLINGKEY_ATTRIBUTE_KEY]: 'abc', PLATFORM: 'Host' } },
                { id: 2, title: 'Roster: Service Director', order: 2, duration: 0, attributeValues: {} },
              ],
            },
          }
        : { success: true, data: { name: 'new', items: [{ id: 81 }, { id: 82 }] } }) as never);

    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, templateId: 30 });

    expect(result).toMatchObject({ ok: true, startApplied: true });
    const [channelId, rows, deleted] = bulkSave.mock.calls[0];
    expect(channelId).toBe(7001);
    expect(deleted).toEqual([81, 82]);
    expect(rows).toEqual([
      expect.objectContaining({ title: 'Welcome', isNew: true, order: 1, attributeValues: { [SIBLINGKEY_ATTRIBUTE_KEY]: '', PLATFORM: 'Host' } }),
    ]);
  });

  it('takes each template song with its key', async () => {
    asEditor();
    details.mockImplementation((async (id: number) =>
      id === 30
        ? {
            success: true,
            data: {
              name: 'MNL // Youth Template',
              items: [{ id: 1, title: 'Worship', order: 1, duration: 20, songItemId: 555, attributeValues: { SONGKEYS: 'Bb-B' } }],
            },
          }
        : { success: true, data: { name: 'new', items: [] } }) as never);

    await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, templateId: 30 });

    expect(bulkSave.mock.calls[0][1]).toEqual([
      expect.objectContaining({ isNew: true, songItemId: 555, attributeValues: expect.objectContaining({ SONGKEYS: 'Bb-B' }) }),
    ]);
  });

  it.each([
    ['the campus default', {}, { skipIfExists: true }],
    ['an empty start', { empty: true }, { skipIfExists: true, templateOptional: true }],
    ['a chosen template', { templateId: 30 }, { skipIfExists: true, templateOptional: true }],
  ])('needs the campus template only for %s', async (_label, start, options) => {
    asEditor();
    details.mockResolvedValue({ success: true, data: { name: 'MNL // Youth Template', items: [] } } as never);
    await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, ...start });
    expect(create).toHaveBeenCalledWith(expect.any(String), 13, undefined, options);
  });

  it('refuses a template from another campus before writing', async () => {
    asEditor();
    details.mockResolvedValue({ success: true, data: { name: 'BNE // Template', items: [] } } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, templateId: 30 });
    expect(result).toEqual({ ok: false, code: 'validation', fieldErrors: { startFrom: CREATE_SERVICE_ERRORS.template } });
    expect(create).not.toHaveBeenCalled();
  });

  it('starts empty when asked, and reports when Rock did not take the change', async () => {
    asEditor();
    create.mockResolvedValue({ success: true, id: 7001, data: { items: [{ id: 91 }] } } as never);
    bulkSave.mockResolvedValue({ success: false, error: 'x' } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55, empty: true });
    expect(bulkSave).toHaveBeenCalledWith(7001, [], [91]);
    expect(result).toMatchObject({ ok: true, startApplied: false });
  });
});

describe('createService refreshes cached tabs after its own write', () => {
  beforeEach(() => {
    asEditor();
    schedules = [{ Id: 55, Name: 'MNL Crowne 9AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM }];
  });

  it('revalidates the layout once the runsheet is created on an existing schedule', async () => {
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result).toMatchObject({ ok: true, existed: false });
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('revalidates when it adds a schedule and then the runsheet', async () => {
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: true, scheduleCreated: true });
    expect(revalidate).toHaveBeenCalledTimes(2);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('revalidates for the schedule it added even when the runsheet then fails', async () => {
    create.mockResolvedValue({ success: false, error: 'Rock down' } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: false, code: 'runsheet_failed' });
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('does not revalidate when the runsheet already existed', async () => {
    create.mockResolvedValue({ success: true, id: 7001, skipped: true } as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 55 });
    expect(result).toMatchObject({ ok: true, existed: true });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('does not revalidate when Rock rejects the schedule', async () => {
    post.mockRejectedValue(new Error('Rock API error: 400 Bad Request') as never);
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-24', newSchedule: once });
    expect(result).toMatchObject({ ok: false, code: 'schedule_rejected' });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('does not revalidate a request refused before any write', async () => {
    const result = await createService({ campus: 'MNL', type: 'sunday', date: 'not-a-date', scheduleId: 55 });
    expect(result.ok).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
  });
});
