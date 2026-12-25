/**
 * What each reader shows for a runsheet with sections (runsheet 255): no SECTION column anywhere,
 * the value on the row, and counts and ends that follow the one walk. All data is made up.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { orderAnswer } from '@/mcp/order';
import { compactRundown } from '@/lib/v3/home/nextServiceDay';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { buildRunsheetExportModel } from '@/lib/runsheetExport/model';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { serviceWindowFromTimingRows } from '@/server-actions/v3/internal/liveWindowSource';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { listGlobalEvents } from '@/server-actions/v3/global/listGlobalEvents';
import { listTemplates } from '@/server-actions/v3/templates/templateActions';
import { earlierSummary, elapsedCount } from '@/v3/live-edit/timeline';
import { loadGlobalList } from '@/v3/services/global/loadGlobalList';
import { loadServicesTemplates } from '@/v3/services/loadServicesPage';
import { OUTLINE, editor, rock } from './rock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./rock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/v3/global/listGlobalEvents', () => ({ listGlobalEvents: jest.fn() }));
jest.mock('@/server-actions/v3/global/listGlobalTemplates', () => ({ listGlobalTemplates: jest.fn(async () => ({ ok: true, groups: [] })) }));
jest.mock('@/server-actions/v3/templates/templateActions', () => ({ listTemplates: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }));

const SERVICE = 20;
const NAME = 'MNL Sunday Service // August 16, 2026 // 11AM';
const HEADINGS = OUTLINE.filter(([, section]) => section !== null).length;
const ACTIVITIES = OUTLINE.length - HEADINGS;

beforeEach(() => {
  rock.reset();
  rock.seed(SERVICE, NAME);
  jest.mocked(getRockSession).mockResolvedValue(editor());
});

const load = async () => (await rockGetRunsheetDetails(SERVICE)).data!;
const plan = async () => buildServicePlan({ details: await load(), canEdit: true, roster: null });

describe('the SECTION key', () => {
  const loaders = {
    'the Classic loader': load,
    'the V3 loader': async () => (await loadSharedPlanDetails(SERVICE)).details,
  };

  it.each(Object.keys(loaders) as Array<keyof typeof loaders>)('is no column in %s, and its value stays on the row', async (name) => {
    const details = await loaders[name]();
    expect(details.columns.map((column) => column.key)).not.toContain('SECTION');
    expect(details.sectionsEnabled).toBe(true);
    expect(details.items.map((row) => [row.title, row.attributeValues.SECTION ?? null])).toEqual(OUTLINE);
  });

  it('is no PDF column, not even from a column list that names it', async () => {
    const details = await load();
    const named = { ...details, columns: [...details.columns, { id: 7050, key: 'SECTION', name: 'Section' }] };
    for (const source of [details, named]) {
      expect(buildRunsheetExportModel(source).columns.map((column) => column.key)).not.toContain('SECTION');
    }
  });

  it('is no plan column, even from a column list that names it', async () => {
    const details = await load();
    const named = { ...details, columns: [...details.columns, { id: 7050, key: 'SECTION', name: 'Section' }] };
    const built = buildServicePlan({ details: named, canEdit: true, roster: null });
    expect(built.columns.map((column) => column.key)).not.toContain('SECTION');
    for (const activity of built.activities) expect(activity.teamNotes.map((note) => note.key)).not.toContain('SECTION');
  });
});

describe('the plan', () => {
  it('reads each heading, takes no time for it, and ends at the last set end', async () => {
    rock.set(SERVICE * 100 + 2, 'DURATION', '25');
    const built = await plan();
    expect(built.sectionsEnabled).toBe(true);
    expect(built.activities.map((a) => a.section)).toEqual([
      undefined, { kind: 'end', minutes: 75 }, undefined, undefined, { kind: 'length', minutes: 20 }, undefined, { kind: 'none' }, undefined,
    ]);
    const heading = built.activities[1];
    expect([heading.durationMinutes, heading.plannedStartMinutes, heading.plannedEndMinutes]).toEqual([0, 610, 610]);
    // The stored duration is still the base a save compares against.
    expect(heading.fields).toMatchObject({ DURATION: '25', SECTION: 'end:75' });
    expect(built.plannedEndMinutes).toBe(730);
  });

  it('takes its planned end from the last set end, not the last row', async () => {
    rock.seed(30, NAME, [{ title: 'Songs', minutes: 0, section: 'end:40' }, { title: 'One song', minutes: 5 }]);
    const built = buildServicePlan({ details: (await rockGetRunsheetDetails(30)).data!, canEdit: true, roster: null });
    expect(built.plannedEndMinutes).toBe(built.serviceStartMinutes + 40);
    expect(built.activities[1].plannedEndMinutes).toBe(built.serviceStartMinutes + 5);
  });

  it('is the same plan apart from sectionsEnabled when no row has a SECTION value', async () => {
    const rows = [{ title: 'Welcome', minutes: 5 }, { title: 'Songs', minutes: 197 / 60 }, { title: 'Message', minutes: 35 }];
    const build = async (sectionField: boolean) => {
      rock.reset({ sectionField });
      rock.seed(SERVICE, NAME, rows);
      return buildServicePlan({ details: await load(), canEdit: true, roster: null, now: new Date('2026-08-16T00:00:00Z') });
    };
    const { sectionsEnabled, ...withField } = await build(true);
    const without = await build(false);
    expect(sectionsEnabled).toBe(true);
    expect(without).not.toHaveProperty('sectionsEnabled');
    expect(withField).toStrictEqual(without);
  });
});

describe('counts and ends', () => {
  it('counts activities only on the Services template list', async () => {
    jest.mocked(listTemplates).mockResolvedValue({
      success: true,
      templates: [{ id: SERVICE, name: 'Sunday', campus: 'MNL', type: 'sunday', canEdit: true }],
      defaults: [],
    } as never);
    const { templates } = await loadServicesTemplates();
    expect(templates[0].activityCount).toBe(ACTIVITIES);
  });

  it('counts activities only on the Global list, and ends at the walk', async () => {
    jest.mocked(listGlobalEvents).mockResolvedValue({
      ok: true,
      canCreate: false,
      events: [{ scheduleId: 1, runsheetId: SERVICE, manilaDate: '2026-08-16', manilaTime24: '10:00' }],
    } as never);
    const list = await loadGlobalList(editor());
    expect(list.events[0].activityCount).toBe(ACTIVITIES);
    // 130 minutes after 10:00 Manila: the last section has no set time, so 95 + 35.
    expect(list.events[0].plannedEnd).toContain('04:10');
  });

  it('gives Home cues for activities only', async () => {
    const rundown = compactRundown((await plan()).activities, true);
    if (rundown.state !== 'ready') throw new Error(rundown.state);
    expect(rundown.cues.map((cue) => cue.title)).toEqual(['Countdown', 'Angels Medley', 'The Joy', 'Slow one', 'Message']);
    expect(compactRundown((await plan()).activities.filter((a) => a.section), true)).toEqual({ state: 'empty' });
  });

  it('counts activities only in the Earlier line, and leaves the running heading out of the block', async () => {
    const { activities, serviceStartMinutes } = await plan();
    const at = (minutes: number) => elapsedCount(activities, 'd', { dateKey: 'd', minutes: serviceStartMinutes + minutes });
    // Countdown is over and Angels Medley, the first row under Fast Songs, is live.
    expect(at(12)).toBe(1);
    // Now The Joy is live: the heading above it sits inside the elapsed block.
    expect(at(17)).toBe(3);
    expect(earlierSummary(activities.slice(0, 3))).toBe('2 activities, 10:00 AM to 10:15 AM');
    // Slow Songs ends at 95 with its song done at 87: nothing under it is live, and it has all elapsed.
    expect(at(90)).toBe(6);
  });

  it('gives the live window the set end of the last section', () => {
    const item = (Id: number, DURATION: string, SECTION?: string) => ({
      Id,
      Title: 'Row',
      AttributeValues: { DURATION: { Value: DURATION }, ...(SECTION ? { SECTION: { Value: SECTION } } : {}) },
    });
    const rows = [item(1, '10'), item(2, '99', 'end:75'), item(3, '5')];
    expect(serviceWindowFromTimingRows({ Name: NAME }, rows)).toEqual({ start: 600, end: 675 });
  });

  it('marks headings as sections in the chat answer and numbers activities only', async () => {
    // 10:02 Manila is inside Countdown.
    const answer = orderAnswer(await load(), undefined, new Date('2026-08-16T02:02:00Z'), undefined);
    const segments = answer.data.segments as Array<Record<string, unknown>>;
    expect(segments.map((s) => [s.title, s.position ?? null, s.section ?? false, s.setTime ?? null])).toEqual([
      ['Countdown', 1, false, null],
      ['Fast Songs', null, true, 'Ends 11:15 AM'],
      ['Angels Medley', 2, false, null],
      ['The Joy', 3, false, null],
      ['Slow Songs', null, true, '20 min'],
      ['Slow one', 4, false, null],
      ['Extras', null, true, ''],
      ['Message', 5, false, null],
    ]);
    expect(answer.text).toContain('Section: Fast Songs (Ends 11:15 AM) [segmentId 2002]');
    expect(answer.text).toContain('1. 10:00 AM Countdown (10 min) <- now');
    expect(answer.text).toContain('10:00 AM to 12:10 PM');
    expect(answer.screen.groups![0].rows[1]).toMatchObject({ badge: 'Section', meta: 'Ends 11:15 AM' });
    expect(answer.screen.groups![0].rows[1]).not.toHaveProperty('lead');
  });

  it('says what follows across a heading, and marks no heading as now', async () => {
    const answer = orderAnswer(await load(), 2001, new Date('2026-08-16T02:10:00Z'), undefined);
    expect(answer.data.next).toMatchObject({ segmentId: 2003, position: 2, title: 'Angels Medley' });
    const now = (answer.data.segments as Array<{ title: string; now?: boolean }>).filter((s) => s.now);
    expect(now.map((s) => s.title)).toEqual(['Angels Medley']);
  });
});
