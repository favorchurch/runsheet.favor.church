import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { editorOf, growEditor, viewerOf } from '@/lib/v3/services/testSessions';
import { getScheduleChoices } from './getScheduleChoices';
import { canAddSchedules, getServicePlanningOptions } from './planningOptions';
import { CATEGORY_TREE, SATURDAY_5PM, SUNDAY_9AM } from './testRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const session = jest.mocked(getRockSession);
const get = jest.mocked(rockGet);

let schedules: Array<Record<string, unknown>>;

beforeEach(() => {
  jest.resetAllMocks();
  schedules = [];
  get.mockImplementation((async (url: string) => (url === '/Categories' ? CATEGORY_TREE : schedules)) as never);
});

const scheduleFilter = () => String(get.mock.calls.find(([url]) => url === '/Schedules')?.[1]?.$filter);

describe('getScheduleChoices', () => {
  it('returns only schedules that occur on the date, with their start time', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    schedules = [
      { Id: 2, Name: 'MNL Crowne 11AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM.replace(/T090000/g, 'T110000') },
      { Id: 1, Name: 'MNL Crowne 9AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM },
      { Id: 3, Name: 'MNL Saturday Night', CategoryId: 302, iCalendarContent: SATURDAY_5PM },
    ];
    expect(await getScheduleChoices({ campus: 'MNL', type: 'sunday', date: '2026-12-20' })).toEqual({
      ok: true,
      choices: [
        { id: 1, name: 'MNL Crowne 9AM', time: '9AM', categoryId: 416 },
        { id: 2, name: 'MNL Crowne 11AM', time: '11AM', categoryId: 416 },
      ],
      canAddSchedule: true,
      timeZone: 'Asia/Manila',
    });
  });

  it('returns an empty list, not every schedule, when none falls on the date', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    schedules = [{ Id: 1, Name: 'MNL Crowne 9AM', CategoryId: 416, iCalendarContent: SUNDAY_9AM }];
    expect(await getScheduleChoices({ campus: 'MNL', type: 'sunday', date: '2026-12-16' })).toMatchObject({ ok: true, choices: [] });
  });

  it('searches the campus type folder and its children only', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    await getScheduleChoices({ campus: 'MNL', type: 'sunday', date: '2026-12-20' });
    expect(scheduleFilter()).toBe('IsActive eq true and (CategoryId eq 302 or CategoryId eq 416)');
  });

  it('keeps Grow Courses out of Manila events', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    await getScheduleChoices({ campus: 'MNL', type: 'events', date: '2026-12-20' });
    expect(scheduleFilter()).toContain('CategoryId eq 481');
    expect(scheduleFilter()).not.toContain('483');
  });

  it("leaves out a date the schedule's EXDATE excludes (#285)", async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    // Rock schedule 1117: daily Jan 18-21 2027 at 7PM, Jan 20 excluded in the period form Rock's builder writes.
    const prayerNight =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20270118T190000\r\nDTEND:20270118T193000\r\n' +
      'EXDATE:20270120/P1D\r\nRRULE:FREQ=DAILY;UNTIL=20270121T000000\r\nEND:VEVENT\r\nEND:VCALENDAR';
    schedules = [{ Id: 1117, Name: 'MNL Prayer Night', CategoryId: 481, iCalendarContent: prayerNight }];
    const namesOn = async (date: string) => {
      const result = await getScheduleChoices({ campus: 'MNL', type: 'events', date });
      return result.ok ? result.choices.map((c) => `${c.name} ${c.time}`) : result;
    };
    expect(await namesOn('2027-01-19')).toEqual(['MNL Prayer Night 7PM']);
    expect(await namesOn('2027-01-20')).toEqual([]);
    expect(await namesOn('2027-01-21')).toEqual(['MNL Prayer Night 7PM']);
  });

  it('keeps Kids and Youth named schedules out of Sunday', async () => {
    session.mockResolvedValue(editorOf('SEL') as never);
    schedules = [
      { Id: 1, Name: 'SEL Kids 9AM', CategoryId: 304, iCalendarContent: SUNDAY_9AM },
      { Id: 2, Name: 'SEL FY 9AM', CategoryId: 304, iCalendarContent: SUNDAY_9AM },
      { Id: 3, Name: 'SEL Sunday 9AM', CategoryId: 304, iCalendarContent: SUNDAY_9AM },
    ];
    const result = await getScheduleChoices({ campus: 'SEL', type: 'sunday', date: '2026-12-20' });
    expect(result.ok && result.choices.map((c) => c.id)).toEqual([3]);
  });

  it('lists Grow topics for a Grow editor and offers no New schedule', async () => {
    session.mockResolvedValue(growEditor as never);
    schedules = [{ Id: 477, Name: 'MNL Grow - Basics', CategoryId: 483, iCalendarContent: SATURDAY_5PM }];
    expect(await getScheduleChoices({ campus: 'MNL', type: 'grow', date: '2026-12-19' })).toEqual({
      ok: true,
      choices: [{ id: 477, name: 'MNL Grow - Basics', time: '5PM', categoryId: 483 }],
      canAddSchedule: false,
      timeZone: 'Asia/Manila',
    });
    expect(scheduleFilter()).toBe('CategoryId eq 483 and IsActive eq true');
    expect(fetchGrowSchedules).not.toHaveBeenCalled();
  });

  it.each([
    ['a viewer', viewerOf('MNL'), 'MNL', 'sunday'],
    ['an editor of another campus', editorOf('BNE'), 'MNL', 'sunday'],
    ['a Grow editor for Sunday', growEditor, 'MNL', 'sunday'],
  ])('refuses %s without reading Rock', async (_label, who, campus, type) => {
    session.mockResolvedValue(who as never);
    expect(await getScheduleChoices({ campus, type, date: '2026-12-20' })).toEqual({
      ok: false,
      error: 'You cannot plan this type of service at this campus.',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects malformed input', async () => {
    expect(await getScheduleChoices({ campus: 'MNL', type: 'sunday', date: 'soon' })).toMatchObject({ ok: false });
    expect(session).not.toHaveBeenCalled();
  });

  it('reports a Rock failure as an error', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    session.mockResolvedValue(editorOf('MNL') as never);
    get.mockRejectedValue(new Error('Rock API error: 500') as never);
    expect(await getScheduleChoices({ campus: 'MNL', type: 'sunday', date: '2026-12-20' })).toEqual({
      ok: false,
      error: 'Could not load schedules from Rock. Try again.',
    });
  });
});

describe('planning options', () => {
  it('answers canAddSchedules from the server session', async () => {
    session.mockResolvedValue(editorOf('BNE') as never);
    expect(await canAddSchedules('BNE')).toBe(true);
    expect(await canAddSchedules('MNL')).toBe(false);
    expect(await canAddSchedules('BNE', 'grow')).toBe(false);
    expect(await canAddSchedules('nowhere')).toBe(false);
    session.mockResolvedValue(viewerOf('BNE') as never);
    expect(await canAddSchedules('BNE')).toBe(false);
  });

  it('lists types and time zone per plannable campus', async () => {
    session.mockResolvedValue(growEditor as never);
    expect(await getServicePlanningOptions()).toEqual({
      campuses: [{ campus: 'MNL', timeZone: 'Asia/Manila', types: ['grow'], canAddSchedules: { grow: false } }],
    });
    session.mockResolvedValue(viewerOf('MNL') as never);
    expect(await getServicePlanningOptions()).toEqual({ campuses: [] });
  });
});
