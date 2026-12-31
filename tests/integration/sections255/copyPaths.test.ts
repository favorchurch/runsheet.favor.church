/**
 * Every path that makes rows from other rows keeps a section heading and its stored SECTION value
 * (runsheet 255). The real actions run against an in-memory Rock. All data is made up.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { createBatch } from '@/server-actions/v3/batch/createBatch';
import { loadBatchOptions } from '@/server-actions/v3/batch/batchSource';
import { createGlobalRunsheet } from '@/server-actions/v3/global/createGlobalRunsheet';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { deleteActivity, duplicateActivity, restoreActivity } from '@/server-actions/v3/plan/activities';
import { createService } from '@/server-actions/v3/services/createService';
import { loadScheduleChoices } from '@/server-actions/v3/services/scheduleChoices';
import { createTemplate, duplicateTemplate } from '@/server-actions/v3/templates/templateActions';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockSyncGrowRunsheets, resetGrowSyncLockForTests } from '@/server-actions/rockSyncGrowRunsheets';
import { rockEnsureRunsheetTemplate } from '@/server-actions/rockEnsureRunsheetTemplate';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { duplicateService } from '@/v3/actions/server/duplicateService';
import { formatClock } from '@/v3/workspace/model';
import { OUTLINE, editor, rock } from './rock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./rock').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockEnsureRunsheetTemplate', () => ({ rockEnsureRunsheetTemplate: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({
  rockGetRosterAssignments: jest.fn(async () => ({ success: false, roles: [] })),
}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({
  rockGetAvailableRunsheetChannels: jest.fn(async () => ({ success: true, channels: [] })),
}));
jest.mock('@/server-actions/v3/services/scheduleChoices', () => ({ loadScheduleChoices: jest.fn() }));
jest.mock('@/server-actions/v3/batch/batchSource', () => ({ loadBatchOptions: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

const TEMPLATE = 10;
const SERVICE = 20;
const TEMPLATE_NAME = 'MNL // Runsheet Master Template';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.RUNSHEET_V3_STORE_URL;
  delete process.env.SUPABASE_URL;
  rock.reset();
  rock.seed(TEMPLATE, TEMPLATE_NAME);
  rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM');
  jest.mocked(getRockSession).mockResolvedValue(editor());
  jest.mocked(fetchGrowSchedules).mockResolvedValue([]);
  jest.mocked(rockEnsureRunsheetTemplate).mockResolvedValue({ success: true, id: TEMPLATE } as never);
});

/** The clock time the plan shows for each heading and for the row after each set time. */
async function clocks(channelId: number) {
  const details = await rockGetRunsheetDetails(channelId);
  const plan = buildServicePlan({ details: details.data!, canEdit: true, roster: null });
  const at = (title: string) => formatClock(plan.activities.find((a) => a.titleText === title)!.plannedStartMinutes);
  return { slowSongs: at('Slow Songs'), extras: at('Extras'), end: formatClock(plan.plannedEndMinutes) };
}

const schedule = (time: string) =>
  jest.mocked(loadScheduleChoices).mockResolvedValue([{ id: 565, name: 'MNL Sunday Service', time, categoryId: 302 }]);

async function newService(time: string, date = '2026-12-27') {
  schedule(time);
  const result = await createService({ campus: 'MNL', type: 'sunday', date, scheduleId: 565, templateId: TEMPLATE });
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.channelId;
}

describe('a new service from a template', () => {
  it.each([
    ['11AM', { slowSongs: '11:15 AM', extras: '11:35 AM', end: '12:10 PM' }],
    ['4PM', { slowSongs: '4:15 PM', extras: '4:35 PM', end: '5:10 PM' }],
  ])('keeps each heading and ends each section at the right clock time at %s', async (time, shown) => {
    // The campus default has no sections, so what the new service holds came from the chosen template.
    rock.seed(11, 'MNL // Plain Master Template', [{ title: 'Plain', minutes: 5 }]);
    jest.mocked(rockEnsureRunsheetTemplate).mockResolvedValue({ success: true, id: 11 } as never);
    const id = await newService(time);
    expect(rock.outline(id)).toEqual(OUTLINE);
    expect(await clocks(id)).toEqual(shown);
  });

  it('keeps them from the campus default too', async () => {
    schedule('11AM');
    const result = await createService({ campus: 'MNL', type: 'sunday', date: '2026-12-27', scheduleId: 565 });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(rock.outline(result.channelId)).toEqual(OUTLINE);
  });

  it('shows the new clock times after the start time changes', async () => {
    const id = await newService('11AM');
    rock.channels.get(id)!.ForeignKey = '1:00:00 PM';
    expect(await clocks(id)).toEqual({ slowSongs: '2:15 PM', extras: '2:35 PM', end: '3:10 PM' });
  });
});

describe('other new runsheets', () => {
  it('batch create keeps the headings on every date', async () => {
    schedule('11AM');
    const row = (date: string, label: string) => ({
      key: date, scheduleId: 565, date, time: '11AM', title: `MNL Sunday Service // ${label} // 11AM`,
    });
    jest.mocked(loadBatchOptions).mockResolvedValue({
      upcoming: { max: 2, rows: [row('2026-12-27', 'December 27, 2026'), row('2027-01-03', 'January 3, 2027')] },
    } as never);
    const result = await createBatch({
      campus: 'MNL', type: 'sunday', date: '2026-12-27', scheduleId: 565, templateId: TEMPLATE, mode: 'upcoming', count: 2,
    });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.rows.map((r) => r.status)).toEqual(['created', 'created']);
    for (const made of result.rows) expect(rock.outline((made as { channelId: number }).channelId)).toEqual(OUTLINE);
  });

  it('event sessions keep the headings, from the template and copied from the first session', async () => {
    const result = await rockCreateEventRunsheets({
      campus: 'MNL', title: 'Youth Night', date: '2026-12-27', sessionTimes: ['11AM', '4PM'], copyFromFirst: true,
    });
    expect(result.sessions.map((s) => s.status)).toEqual(['created', 'created']);
    const [morning, afternoon] = result.sessions.map((s) => s.id!);
    expect(rock.outline(morning)).toEqual(OUTLINE);
    expect(rock.outline(afternoon)).toEqual(OUTLINE);
    expect((await clocks(morning)).slowSongs).toBe('11:15 AM');
    expect((await clocks(afternoon)).slowSongs).toBe('4:15 PM');
  });

  it('a Grow runsheet keeps the headings', async () => {
    resetGrowSyncLockForTests();
    jest.mocked(fetchGrowSchedules).mockResolvedValue([
      { id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: 'BEGIN:VEVENT\r\nDTSTART:20991006T190000\r\nEND:VEVENT', effectiveEndDate: null },
    ] as never);
    expect(await rockSyncGrowRunsheets()).toEqual({ success: true, created: 1 });
    expect(rock.outline(rock.channelNamed('Grow'))).toEqual(OUTLINE);
  });

  it('a Global runsheet from a template keeps the headings', async () => {
    rock.categories = [
      { Id: 171, ParentCategoryId: null },
      { Id: 644, ParentCategoryId: 171 },
    ];
    rock.schedules = [{
      Id: 801,
      Name: 'Global Prayer Night',
      CategoryId: 644,
      IsActive: true,
      iCalendarContent: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261220T180000\r\nRRULE:FREQ=WEEKLY;COUNT=2\r\nEND:VEVENT\r\nEND:VCALENDAR',
      WeeklyTimeOfDay: '18:00:00',
      EffectiveEndDate: null,
    }];
    const result = await createGlobalRunsheet({ scheduleId: 801, date: '2026-12-27', startFrom: { kind: 'template', templateId: TEMPLATE } });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(rock.outline(result.channelId)).toEqual(OUTLINE);
  });

  it('duplicate service keeps the headings and moves the clock times with the new start', async () => {
    const result = await duplicateService({ channelId: SERVICE, name: 'MNL Sunday Service // December 27, 2026 // 4PM' });
    if (!result.success) throw new Error(result.error);
    expect(rock.outline(result.channelId)).toEqual(OUTLINE);
    expect(await clocks(result.channelId)).toEqual({ slowSongs: '4:15 PM', extras: '4:35 PM', end: '5:10 PM' });
  });
});

describe('templates made from other rows', () => {
  const make = async (startFrom: { kind: 'service'; channelId: number } | { kind: 'template'; templateId: number }) => {
    const result = await createTemplate({ name: 'Sunday copy', campus: 'MNL', type: 'sunday', startFrom });
    if (!result.success) throw new Error(result.error);
    expect(result.copyFailed).toBeUndefined();
    return result.template.id;
  };

  it('a template from a service keeps the headings', async () => {
    expect(rock.outline(await make({ kind: 'service', channelId: SERVICE }))).toEqual(OUTLINE);
  });

  it('a template from a service keeps the name of a heading that holds a song', async () => {
    rock.set(SERVICE * 100 + 2, 'SONGITEMID', '555');
    rock.set(SERVICE * 100 + 3, 'SONGITEMID', '556');
    const rows = rock.rows(await make({ kind: 'service', channelId: SERVICE }));
    expect([rows[1].Title, rock.value(rows[1].Id, 'SECTION')]).toEqual(['Fast Songs', 'end:75']);
    // An ordinary music row still loses its song's name.
    expect(rows[2].Title).toBe('New Segment');
  });

  it('a template from a template keeps the headings', async () => {
    expect(rock.outline(await make({ kind: 'template', templateId: TEMPLATE }))).toEqual(OUTLINE);
  });

  it('duplicate template keeps the headings', async () => {
    const result = await duplicateTemplate(TEMPLATE);
    if (!result.success) throw new Error(result.error);
    expect(rock.outline(result.template.id)).toEqual(OUTLINE);
  });
});

describe('rows made again from one runsheet', () => {
  const fastSongs = SERVICE * 100 + 2;

  it('duplicate activity keeps the heading and its value', async () => {
    const result = await duplicateActivity({ channelId: SERVICE, itemId: fastSongs });
    if (result.status !== 'saved') throw new Error(result.error);
    expect(rock.value(result.itemId, 'SECTION')).toBe('end:75');
  });

  it.each([undefined, 'undo-1'])('delete then Undo keeps the heading and its value (request key %s)', async (requestKey) => {
    const deleted = await deleteActivity({ channelId: SERVICE, itemId: fastSongs });
    if (deleted.status !== 'saved') throw new Error(deleted.error);
    const restored = await restoreActivity({ channelId: SERVICE, snapshot: deleted.restore, requestKey });
    if (restored.status !== 'saved') throw new Error(restored.error);
    expect(rock.outline(SERVICE)).toEqual(OUTLINE);
  });

  it('version restore puts a heading back and takes it away again', async () => {
    const countdown = SERVICE * 100 + 1;
    const restore = (itemId: number, baseValue: string, value: string) =>
      saveField({ channelId: SERVICE, itemId, field: 'SECTION', baseValue, value, restoring: true });

    expect(await restore(countdown, '', 'length:10')).toMatchObject({ status: 'saved' });
    expect(rock.value(countdown, 'SECTION')).toBe('length:10');
    expect(await restore(countdown, 'length:10', '')).toMatchObject({ status: 'saved' });
    expect(rock.value(countdown, 'SECTION')).toBe('');
    // A value this app does not know comes back exactly as Rock held it.
    expect(await restore(countdown, '', 'someday')).toMatchObject({ status: 'saved' });
    expect(rock.value(countdown, 'SECTION')).toBe('someday');
  });

  it('saveField refuses a section value that is not a stored form', async () => {
    const result = await saveField({ channelId: SERVICE, itemId: fastSongs, field: 'SECTION', baseValue: 'end:75', value: '9:15' });
    expect(result).toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(rock.value(fastSongs, 'SECTION')).toBe('end:75');
  });
});
