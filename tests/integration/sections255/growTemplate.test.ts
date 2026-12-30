/**
 * A Grow-only editor makes a Grow runsheet from the "Grow class night" template of their campus, and
 * from no other template. The real actions run against an in-memory Rock. All data is made up.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { GROW_CLASS_NIGHT_TEMPLATE_GUIDS } from '@/lib/runsheetChannelAccess';
import { CREATE_SERVICE_ERRORS } from '@/lib/v3/services/createServiceInput';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { loadBatchOptions } from '@/server-actions/v3/batch/batchSource';
import { createBatch } from '@/server-actions/v3/batch/createBatch';
import { createService } from '@/server-actions/v3/services/createService';
import { loadScheduleChoices } from '@/server-actions/v3/services/scheduleChoices';
import { OUTLINE, editor, rock } from './rock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./rock').rockFetchMock);
jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({
  rockGetRosterAssignments: jest.fn(async () => ({ success: false, roles: [] })),
}));
jest.mock('@/server-actions/v3/services/scheduleChoices', () => ({ loadScheduleChoices: jest.fn() }));
jest.mock('@/server-actions/v3/batch/batchSource', () => ({ loadBatchOptions: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

const COURSE = 'MNL Grow - Made Up Course';
const GROW_NIGHT = 30;
const CLOSED = [
  [31, 'MNL // Runsheet Master Template'],
  [32, 'MNL // Sunday Template // Runsheet Master Template'],
  [33, 'MNL // Grow graduation // Runsheet Master Template'],
  [34, 'BNE // Grow class night // Runsheet Master Template'],
  // The same name, on another channel.
  [35, 'MNL // Grow class night // Runsheet Master Template'],
] as const;

const create = (start: { templateId: number }) =>
  createService({ campus: 'MNL', type: 'grow', date: '2099-10-06', scheduleId: 477, ...start });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.RUNSHEET_V3_STORE_URL;
  delete process.env.SUPABASE_URL;
  rock.reset();
  rock.seed(GROW_NIGHT, 'MNL // Grow class night // Runsheet Master Template', undefined, { Guid: GROW_CLASS_NIGHT_TEMPLATE_GUIDS[0] });
  for (const [id, name] of CLOSED) rock.seed(id, name, undefined, { Guid: `00000000-0000-4000-8000-0000000000${id}` });
  jest.mocked(getRockSession).mockResolvedValue({
    ...editor(),
    rolesMap: { growEditor: ['19108'] },
    contact: { campusId: 1 },
    access: { runsheetCampuses: [], runsheetEditCampuses: [] },
  } as never);
  jest.mocked(fetchGrowSchedules).mockResolvedValue([
    { id: 477, name: COURSE, iCalendarContent: 'BEGIN:VEVENT\r\nDTSTART:20991006T190000\r\nRRULE:FREQ=WEEKLY;COUNT=2\r\nEND:VEVENT', effectiveEndDate: null },
  ] as never);
  jest.mocked(loadScheduleChoices).mockResolvedValue([{ id: 477, name: COURSE, time: '7PM', categoryId: 483 }]);
});

describe('a Grow-only editor', () => {
  it('starts one Grow runsheet from the Grow class night template', async () => {
    const result = await create({ templateId: GROW_NIGHT });
    expect(result).toMatchObject({ ok: true, existed: false, startApplied: true });
    expect(rock.outline((result as { channelId: number }).channelId)).toEqual(OUTLINE);
  });

  it('still starts from it after a rename', async () => {
    rock.channels.get(GROW_NIGHT)!.Name = 'MNL // Course evening // Runsheet Master Template';
    expect(await create({ templateId: GROW_NIGHT })).toMatchObject({ ok: true, startApplied: true });
  });

  it('starts the rest of a course from it', async () => {
    const row = (date: string, label: string) => ({ key: date, scheduleId: 477, date, time: '7PM', title: `${COURSE} // ${label} // 7PM` });
    jest.mocked(loadBatchOptions).mockResolvedValue({
      course: [row('2099-10-06', 'October 6, 2099'), row('2099-10-13', 'October 13, 2099')],
    } as never);
    const result = await createBatch({ campus: 'MNL', type: 'grow', date: '2099-10-06', scheduleId: 477, templateId: GROW_NIGHT, mode: 'course' });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.rows.map((r) => r.status)).toEqual(['created', 'created']);
    for (const made of result.rows) expect(rock.outline((made as { channelId: number }).channelId)).toEqual(OUTLINE);
  });

  it.each(CLOSED.map(([id, name]) => ({ id, name })))('is refused template $id, $name, and nothing is written', async ({ id }) => {
    const before = rock.channels.size;
    expect(await create({ templateId: id })).toEqual({ ok: false, code: 'validation', fieldErrors: { startFrom: CREATE_SERVICE_ERRORS.template } });
    expect(rock.channels.size).toBe(before);
  });
});
