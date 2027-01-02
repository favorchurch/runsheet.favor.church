import { rockGet } from '@/server-actions/internal/rockFetch';
import { globalRunsheetGuid } from '@/lib/v3/global';
import { editorOf, globalEditor, growEditor, growTeamOf, rosteredVolunteer, viewerOf } from '@/lib/v3/services/testSessions';
import { canViewRunsheetChannel } from '@/lib/runsheetChannelAccess';
import { eventsAwaiting, readAwaitingSchedules, type AwaitingScope } from './awaitingEvents';
import type { ChannelRow } from './runsheetChannelList';

jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
const rock = jest.mocked(rockGet);

const TREE = [[50, null], [302, 50], [303, 50], [417, 302], [171, null], [305, 171], [306, 171], [481, 305], [483, 305], [484, 305], [9484, 484], [485, 305], [533, 305], [486, 302], [644, 171], [645, 644], [470, null], [472, 470], [475, null], [479, 475]];
const event = (lines: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${lines}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
const SCHEDULES = [
  { Id: 1119, Name: 'Global Prayer Night', CategoryId: 645, iCalendarContent: event('DTSTART:20270120T180000') },
  { Id: 564, Name: 'MNL Crowne 9AM', CategoryId: 417, iCalendarContent: event('DTSTART:20270103T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU') },
  { Id: 103, Name: 'BNE 10AM Service', CategoryId: 303, iCalendarContent: event('DTSTART:20270103T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU') },
  { Id: 1117, Name: 'MNL Prayer Night', CategoryId: 481, iCalendarContent: event('DTSTART:20270118T190000\r\nRDATE:20270119T190000,20270521T190000') },
  { Id: 477, Name: 'MNL Grow - Bible Essentials', CategoryId: 483, iCalendarContent: event('DTSTART:20270112T190000') },
  { Id: 559, Name: 'MNL Crowne 9AM - Kids', CategoryId: 472, iCalendarContent: event('DTSTART:20270103T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU') },
];
const NOW = new Date('2026-12-29T16:00:00+08:00');
const GROW = [{ id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: event('DTSTART:20270112T190000'), effectiveEndDate: null }];
const growViewer = { rolesMap: { growViewer: ['477:2027-01-12'] }, access: { campusIds: [], runsheetCampuses: ['MNL'] } };

let schedules = SCHEDULES;
let now = NOW;
beforeEach(() => {
  now = NOW;
  schedules = SCHEDULES;
  rock.mockReset();
  rock.mockImplementation((async (url: string, params: { $filter: string }) => {
    if (url === '/Categories') return TREE.map(([Id, ParentCategoryId]) => ({ Id, ParentCategoryId }));
    const ids = [...params.$filter.matchAll(/CategoryId eq (\d+)/g)].map((m) => Number(m[1]));
    return schedules.filter((s) => ids.includes(s.CategoryId));
  }) as never);
});

async function list(session: unknown, channels: Array<Partial<ChannelRow>> = [], scope: AwaitingScope = 'all', clockCampus: 'MNL' | 'BNE' = 'MNL') {
  const found = await readAwaitingSchedules(session as never, scope);
  return eventsAwaiting({ session: session as never, growSchedules: GROW, schedules: found, channels: channels as ChannelRow[], now, clockCampus });
}
const names = (rows: Awaited<ReturnType<typeof list>>) => [...new Set(rows.map((r) => r.name))];

describe('a Global event with no runsheet', () => {
  const one = async (session: unknown, channels?: Array<Partial<ChannelRow>>, campus?: 'MNL' | 'BNE') => (await list(session, channels, 'global', campus))[0];

  it('is a row on the campus clock, for an editor to start and a viewer to read', async () => {
    expect(await one(editorOf('MNL'))).toMatchObject({
      name: 'Global Prayer Night', date: '2027-01-20', time: '6PM', canEdit: true, campus: null,
      awaiting: { kind: 'global', scheduleId: 1119, manilaDate: '2027-01-20' },
    });
    expect(await one(viewerOf('BNE'), [], 'BNE')).toMatchObject({ time: '8PM', canEdit: false, global: { campus: 'BNE', manilaTime: '6PM' } });
  });

  it.each([
    ['its Guid, whatever its title says', { Name: 'Global Night of Prayer // January 20, 2027 // 7PM', Guid: globalRunsheetGuid(1119, '2027-01-20').toUpperCase() }],
    ['its title', { Name: 'Global Prayer Night // January 20, 2027 // 6PM' }],
    ['its name and date, at another time', { Name: 'GLB Prayer Night // January 20, 2027 // 7PM' }],
  ])('gives way to the runsheet known by %s', async (_, channel) => {
    expect(await list(editorOf('MNL'), [{ Id: 9, ...channel }], 'global')).toEqual([]);
  });

  it('stays beside the runsheet of another date', async () => {
    expect(await list(editorOf('MNL'), [{ Id: 9, Name: 'Global Prayer Night // February 20, 2027 // 6PM' }], 'global')).toHaveLength(1);
  });

  it('does not take the runsheet of a second event of the same name for its own', async () => {
    schedules = [...SCHEDULES, { ...SCHEDULES[0], Id: 1120 }];
    const rows = await list(editorOf('MNL'), [{ Id: 9, Name: 'Global Prayer Night // January 20, 2027 // 6PM', Guid: globalRunsheetGuid(1120, '2027-01-20') }], 'global');
    expect(rows.map((r) => r.awaiting?.scheduleId)).toEqual([1119]);
  });

  it('stays when a title could be the runsheet of either of two events', async () => {
    schedules = [...SCHEDULES, { ...SCHEDULES[0], Id: 1120 }];
    const rows = await list(editorOf('MNL'), [{ Id: 9, Name: 'Global Prayer Night // January 20, 2027 // 6PM' }], 'global');
    expect(rows.map((r) => r.awaiting?.scheduleId)).toEqual([1119, 1120]);
  });

  it('is read for nobody who sees one service only, nor for a Grow-only editor', async () => {
    for (const session of [rosteredVolunteer(['MNL:2027-01-03:09:00:00']), rosteredVolunteer(['global:1119:2027-01-20']), growViewer]) {
      expect(await list(session)).toEqual([]);
    }
    expect(await list(growEditor, [], 'global')).toEqual([]);
    expect(rock).not.toHaveBeenCalled();
  });
});

describe('campus events with no runsheet', () => {
  it('lists the kinds of the rule, on their own campus only', async () => {
    expect(names(await list(editorOf('MNL'))).sort()).toEqual(['Global Prayer Night', 'MNL Crowne', 'MNL Grow - Bible Essentials', 'MNL Prayer Night']);
    expect(names(await list(editorOf('BNE')))).toEqual(['Global Prayer Night', 'BNE Service']);
    expect(names(await list(globalEditor))).toContain('BNE Service');
  });

  it.each([484, 9484, 485, 533, 486])('leaves out folder %i, also when it is inside another left out', async (CategoryId) => {
    schedules = [...SCHEDULES, { Id: 7, Name: 'MNL Day Away', CategoryId, iCalendarContent: event('DTSTART:20270112T190000') }];
    expect(names(await list(editorOf('MNL')))).not.toContain('MNL Day Away');
    expect(JSON.stringify(rock.mock.calls)).not.toMatch(new RegExp(`CategoryId eq ${CategoryId}\\b`));
  });

  it('goes eight weeks ahead for a weekly service, and on for an event with its own dates', async () => {
    const rows = await list(editorOf('MNL'));
    const dates = (name: string) => rows.filter((r) => r.name === name).map((r) => r.date);
    expect(dates('MNL Crowne')).toEqual(['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-07', '2027-02-14', '2027-02-21']);
    expect(dates('MNL Prayer Night')).toEqual(['2027-01-18', '2027-01-19', '2027-05-21']);
  });

  it('leaves out a date that has its runsheet, however it is spaced', async () => {
    const rows = await list(editorOf('MNL'), [{ Id: 1, Name: 'MNL  Crowne // January 3, 2027 // 9:00 AM' }]);
    expect(rows.filter((r) => r.name === 'MNL Crowne').map((r) => r.date)).not.toContain('2027-01-03');
    expect(rows.filter((r) => r.name === 'MNL Crowne')).toHaveLength(7);
  });

  it('names what the New service sheet needs, for the people who may create it', async () => {
    const crowne = async (session: unknown) => (await list(session)).find((r) => r.name === 'MNL Crowne');
    expect(await crowne(editorOf('MNL'))).toMatchObject({ campus: 'MNL', time: '9AM', canEdit: true, awaiting: { kind: 'campus', scheduleId: 564, type: 'sunday' } });
    expect(await crowne(viewerOf('MNL'))).toMatchObject({ canEdit: false });
  });

  it('keeps Grow for the Grow team', async () => {
    expect(names(await list(viewerOf('MNL')))).not.toContain('MNL Grow - Bible Essentials');
    expect(names(await list(growTeamOf('MNL')))).toContain('MNL Grow - Bible Essentials');
  });

  it('lists a Grow-only editor the Grow classes to start, and reads nothing else', async () => {
    const rows = await list(growEditor);
    expect(names(rows)).toEqual(['MNL Grow - Bible Essentials']);
    expect(rows.every((row) => row.canEdit && row.awaiting?.kind === 'campus' && row.awaiting.type === 'grow')).toBe(true);
    const asked = rock.mock.calls.filter(([url]) => url === '/Schedules').map(([, params]) => (params as { $filter: string }).$filter).join(' ');
    expect(asked.match(/CategoryId eq \d+/g)).toEqual(['CategoryId eq 483']);
  });
});

describe('an event with a date and no start time', () => {
  const at = (stamp: string) => [{ Id: 700, Name: 'MNL Day Away', CategoryId: 481, iCalendarContent: event(`DTSTART${stamp}`) }];

  it.each([[':20270112T000000'], [';VALUE=DATE:20270112']])('is listed as one, for nobody to start (%s)', async (stamp) => {
    schedules = at(stamp);
    const [row] = await list(editorOf('MNL'));
    expect(row).toMatchObject({ name: 'MNL Day Away', date: '2027-01-12', canEdit: false, awaiting: { kind: 'campus', noTime: true } });
    expect(await list(editorOf('MNL'), [{ Id: 1, Name: 'MNL Day Away // January 12, 2027 // 9AM' }])).toEqual([]);
    expect(await list(editorOf('MNL'), [{ Id: 1, Name: 'MNL Day Away // January 13, 2027 // 9AM' }])).toHaveLength(1);
  });

  it('is not one that starts just after midnight', async () => {
    schedules = at(':20270112T003000');
    const [row] = await list(editorOf('MNL'));
    expect(row).toMatchObject({ time: '12:30AM', canEdit: true });
    expect(row.awaiting).not.toHaveProperty('noTime');
  });
});

describe('an event that may have been moved after its runsheet was made', () => {
  const earlier = async (session: unknown, channels: Array<Partial<ChannelRow>>, name: string, date: string) =>
    (await list(session, channels)).find((r) => r.name === name && r.date === date)?.awaiting?.earlier;
  const night = (Id: number, date: string, time: string) => ({ Id, Name: `MNL Prayer Night // ${date} // ${time}` });

  it('names the runsheets on a date or time Rock no longer has, two at most, nearest first', async () => {
    const channels = [night(1, 'January 25, 2027', '7PM'), night(2, 'January 18, 2027', '6PM'), night(3, 'February 20, 2027', '7PM')];
    expect(await earlier(editorOf('MNL'), channels, 'MNL Prayer Night', '2027-01-18')).toEqual([
      { id: 2, date: '2027-01-18', time: '6PM' },
      { id: 1, date: '2027-01-25', time: '7PM' },
    ]);
  });

  it.each([
    ['one Rock still has', night(1, 'January 19, 2027', '7PM')],
    ['one that is over', night(1, 'December 20, 2026', '7PM')],
    ['another event', { Id: 1, Name: 'MNL Presence Night // January 18, 2027 // 6PM' }],
    ['another campus', { Id: 1, Name: 'BNE Prayer Night // January 18, 2027 // 6PM' }],
  ])('does not name %s', async (_, channel) => {
    expect(await earlier(editorOf('MNL'), [channel], 'MNL Prayer Night', '2027-01-18')).toBeUndefined();
  });

  it.each([
    ['MNL', '2027-01-19T09:00:00+08:00', 1117, 481, 'MNL Prayer Night'],
    // Already the 19th in Brisbane, still the 18th in Manila.
    ['BNE', '2027-01-18T23:00:00+08:00', 1200, 303, 'BNE Prayer Night'],
  ])('does not take the event of the day before for a moved one (%s)', async (campus, at, Id, CategoryId, Name) => {
    schedules = [{ ...SCHEDULES[3], Id, CategoryId, Name }];
    now = new Date(at);
    const over = { Id: 1, Name: `${Name} // January 18, 2027 // 7PM` };
    const rows = await list(editorOf(campus), [over]);
    expect(rows.map((r) => [r.date, r.awaiting?.earlier])).toEqual([['2027-01-19', undefined], ['2027-05-21', undefined]]);
  });

  it('knows the dates of a schedule whose events are not listed, and those too far ahead to list', async () => {
    const weekly = (Id: number, Name: string, CategoryId: number) => ({ Id, Name, CategoryId, iCalendarContent: event('DTSTART:20270106T190000\r\nRRULE:FREQ=WEEKLY;BYDAY=WE') });
    const once = (Id: number, Name: string, CategoryId: number, stamp: string) => ({ Id, Name, CategoryId, iCalendarContent: event(`DTSTART:${stamp}`) });
    schedules = [weekly(1, 'MNL Prayer Night', 481), once(2, 'MNL Prayer Night', 481, '20270118T190000'), weekly(3, 'MNL Crowne', 417), once(4, 'MNL Crowne', 417, '20270402T190000')];
    expect(await earlier(editorOf('MNL'), [night(1, 'January 13, 2027', '7PM')], 'MNL Prayer Night', '2027-01-18')).toBeUndefined();
    expect(await earlier(editorOf('MNL'), [{ Id: 1, Name: 'MNL Crowne // March 31, 2027 // 7PM' }], 'MNL Crowne', '2027-04-02')).toBeUndefined();
    expect(await earlier(editorOf('MNL'), [{ Id: 1, Name: 'MNL Crowne // March 30, 2027 // 7PM' }], 'MNL Crowne', '2027-04-02')).toHaveLength(1);
  });

  it('keeps a weekly service to its own week', async () => {
    const crowne = (Id: number, date: string) => ({ Id, Name: `MNL Crowne // ${date} // 10AM` });
    const channels = [crowne(1, 'January 10, 2027'), crowne(2, 'January 24, 2027')];
    expect(await earlier(editorOf('MNL'), channels, 'MNL Crowne', '2027-01-10')).toEqual([{ id: 1, date: '2027-01-10', time: '10AM' }]);
    expect(await earlier(editorOf('MNL'), channels, 'MNL Crowne', '2027-01-17')).toBeUndefined();
  });

  it('does not name the runsheet of another date a Global event still has', async () => {
    schedules = [{ ...SCHEDULES[0], iCalendarContent: event('DTSTART:20270120T180000\r\nRDATE:20270127T180000') }];
    const channels = [{ Id: 9, Name: 'Global Prayer Night // January 27, 2027 // 6PM' }];
    expect(await list(editorOf('MNL'), channels, 'global')).toHaveLength(1);
    expect(await earlier(editorOf('MNL'), channels, 'Global Prayer Night', '2027-01-20')).toBeUndefined();
  });

  it('keeps a weekly Global event to its own week', async () => {
    // January 20 was taken out of the schedule.
    schedules = [{ ...SCHEDULES[0], iCalendarContent: event('DTSTART:20270106T180000\r\nRRULE:FREQ=WEEKLY;BYDAY=WE\r\nEXDATE:20270120T180000') }];
    const on = (date: string) => [{ Id: 9, Name: `Global Prayer Night // ${date} // 6PM` }];
    const asked = (await list(editorOf('MNL'), on('January 20, 2027'), 'global')).filter((r) => r.awaiting?.earlier);
    expect(asked).toEqual([]);
    expect(await earlier(editorOf('MNL'), on('January 21, 2027'), 'Global Prayer Night', '2027-01-27')).toEqual([{ id: 9, date: '2027-01-21', time: '6PM' }]);
  });

  it('does not name a Global runsheet that is over', async () => {
    now = new Date('2027-01-15T09:00:00+08:00');
    const on = (date: string) => [{ Id: 9, Name: `Global Prayer Night // ${date} // 6PM` }];
    expect(await earlier(editorOf('MNL'), on('January 14, 2027'), 'Global Prayer Night', '2027-01-20')).toBeUndefined();
    expect(await earlier(editorOf('MNL'), on('January 15, 2027'), 'Global Prayer Night', '2027-01-20')).toHaveLength(1);
  });

  it('knows an event without a start time by its name and day, whatever time its runsheet has', async () => {
    const once = (Id: number, stamp: string) => ({ Id, Name: 'MNL Prayer Night', CategoryId: 481, iCalendarContent: event(`DTSTART${stamp}`) });
    schedules = [once(1, ';VALUE=DATE:20270118'), once(2, ':20270125T190000')];
    expect(await earlier(editorOf('MNL'), [night(5, 'January 18, 2027', '7PM')], 'MNL Prayer Night', '2027-01-25')).toBeUndefined();
    expect(await earlier(editorOf('MNL'), [night(5, 'January 19, 2027', '7PM')], 'MNL Prayer Night', '2027-01-25')).toHaveLength(1);
  });

  it('does not name a runsheet of the same name that the person may not open', async () => {
    // On the Events Team: edits the campus's services, and is not on the Kids team.
    const events = { ...editorOf('MNL'), access: { ...editorOf('MNL').access, teamRunsheetCampuses: [] } };
    const kids = { Id: 7, Name: 'MNL Prayer Night // January 18, 2027 // 6PM // Kids' };
    expect(canViewRunsheetChannel(events as never, kids.Name, [])).toBe(false);
    expect(await earlier(events, [kids], 'MNL Prayer Night', '2027-01-18')).toBeUndefined();
    expect(await earlier(events, [night(7, 'January 18, 2027', '6PM')], 'MNL Prayer Night', '2027-01-18')).toHaveLength(1);
  });

  it('tells a person who may start only some events about those alone', async () => {
    const growAndView = { rolesMap: { ...growEditor.rolesMap, ...viewerOf('MNL').rolesMap }, access: growEditor.access };
    const channels = [night(1, 'January 18, 2027', '6PM'), { Id: 2, Name: 'MNL Grow - Bible Essentials // January 12, 2027 // 6PM' }];
    expect(await earlier(growAndView, channels, 'MNL Grow - Bible Essentials', '2027-01-12')).toEqual([{ id: 2, date: '2027-01-12', time: '6PM' }]);
    const rows = await list(growAndView, channels);
    expect(rows.find((r) => r.name === 'MNL Prayer Night' && r.date === '2027-01-18')).toMatchObject({ canEdit: false });
    expect(await earlier(growAndView, channels, 'MNL Prayer Night', '2027-01-18')).toBeUndefined();
  });

  it('knows a Global event by its schedule, and tells nobody who cannot start it', async () => {
    const channels = [{ Id: 9, Name: 'Global Prayer Night // January 13, 2027 // 6PM', Guid: globalRunsheetGuid(1119, '2027-01-13') }];
    expect(await earlier(editorOf('MNL'), channels, 'Global Prayer Night', '2027-01-20')).toEqual([{ id: 9, date: '2027-01-13', time: '6PM' }]);
    expect(await earlier(viewerOf('MNL'), channels, 'Global Prayer Night', '2027-01-20')).toBeUndefined();
    expect(await earlier(viewerOf('MNL'), [night(1, 'January 18, 2027', '6PM')], 'MNL Prayer Night', '2027-01-18')).toBeUndefined();
  });
});

describe('the reads', () => {
  const urls = () => rock.mock.calls.map(([url]) => url);

  it('are cached, two for Global alone and no Kids folder for all', async () => {
    await list(editorOf('MNL'), [], 'global');
    expect(urls()).toEqual(['/Categories', '/Schedules']);
    rock.mockClear();
    await list(editorOf('MNL'));
    expect(rock.mock.calls.every(([, , noCache]) => !noCache)).toBe(true);
    expect(JSON.stringify(rock.mock.calls)).not.toContain('CategoryId eq 472');
  });

  it('that fail or are slow leave the list without these events', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    rock.mockRejectedValue(new Error('down') as never);
    expect(await list(editorOf('MNL'))).toEqual([]);
    expect(await readAwaitingSchedules(editorOf('MNL') as never, 'all')).toEqual({ global: [], campus: [], unread: true });
    jest.useFakeTimers();
    rock.mockReturnValue(new Promise(() => undefined) as never);
    const slow = list(editorOf('MNL'));
    const marked = readAwaitingSchedules(editorOf('MNL') as never, 'all');
    await jest.advanceTimersByTimeAsync(3_000);
    expect(await slow).toEqual([]);
    expect(await marked).toMatchObject({ unread: true });
    jest.useRealTimers();
    warn.mockRestore();
  });

  it('are not called unread when there are none, or none are read for this person', async () => {
    schedules = [];
    for (const session of [editorOf('MNL'), rosteredVolunteer]) {
      expect(await readAwaitingSchedules(session as never, 'all')).toEqual({ global: [], campus: [] });
    }
  });
});


describe('mixed date suffixes in campus services', () => {
  it.each([['(2027-01-03)', '01/03'], ['01/03', '(2027-01-03)']])('matches Rock %s with runsheets %s and keeps January 24', async (rockSuffix, sheetSuffix) => {
    schedules = [
      { Id: 1109, Name: `MNL Metrotent 10AM ${rockSuffix}`, CategoryId: 417, iCalendarContent: event('DTSTART:20270103T100000') },
      { Id: 1110, Name: `MNL Metrotent 4PM ${rockSuffix}`, CategoryId: 417, iCalendarContent: event('DTSTART:20270103T160000') },
      { Id: 1113, Name: 'MNL Metrotent 10AM 01/24', CategoryId: 417, iCalendarContent: event('DTSTART:20270124T100000') },
    ];
    const channels = [
      { Id: 42, Name: `MNL Metrotent ${sheetSuffix} // January 3, 2027 // 10AM` },
      { Id: 43, Name: `MNL Metrotent ${sheetSuffix} // January 3, 2027 // 4PM` },
      { Id: 44, Name: 'MNL Metrotent 01/24 // January 24, 2027 // 4PM' },
    ];
    const rows = await list(editorOf('MNL'), channels);
    expect(rows.map(row => [row.date, row.awaiting?.scheduleId])).toEqual([['2027-01-24', 1113]]);
  });

  it('keeps a conflicting suffix in the compared name', async () => {
    schedules = [{ Id: 1109, Name: 'MNL Metrotent 10AM 01/03', CategoryId: 417, iCalendarContent: event('DTSTART:20270103T100000') }];
    const rows = await list(editorOf('MNL'), [{ Id: 44, Name: 'MNL Metrotent 01/24 // January 3, 2027 // 10AM' }]);
    expect(rows.map(row => row.awaiting?.scheduleId)).toEqual([1109]);
  });
});
