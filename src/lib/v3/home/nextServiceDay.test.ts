import type { PlanActivity } from '@/lib/v3/plan/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import {
  cardMeta,
  compactRundown,
  cueTimeLabel,
  dayMeta,
  hasOwnStart,
  nextServiceDay,
  serviceDayHeading,
  serviceTimeLabel,
  servingOn,
  venueName,
} from './nextServiceDay';

function row(id: number, date: string | null, time: string, extra: Partial<ServiceRow> = {}): ServiceRow {
  return {
    id,
    title: `MNL Crowne // ${date ?? ''} // ${time}`,
    name: 'MNL Crowne',
    campus: 'MNL',
    kind: 'sunday',
    date,
    time,
    group: 'later',
    canEdit: false,
    flags: {
      youServe: false,
      changed: false,
      keyRolesUnfilled: false,
      teamOnly: null,
    },
    ...extra,
  };
}

function activity(id: number, order: number, title: string, start: number): PlanActivity {
  return {
    id,
    order,
    title,
    titleText: title,
    durationMinutes: 5,
    plannedStartMinutes: start,
    plannedEndMinutes: start + 5,
    songItemId: null,
    detail: '',
    people: [],
    teamNotes: [],
    fields: {},
  };
}

function assignment(
  channelId: number | null,
  role: string,
  status: MyAssignment['status'] = 'confirmed',
): MyAssignment {
  return {
    attendanceId: Math.floor(Math.random() * 1e6),
    date: '2026-12-20',
    startTime: '16:00',
    endTime: null,
    callTime: null,
    campus: 'MNL',
    timeZone: 'Asia/Manila',
    service: 'MNL Crowne 4PM',
    role,
    team: 'Production',
    place: null,
    status,
    requiresDeclineReason: false,
    declineReasons: [],
    declineReasonId: null,
    runsheet: channelId === null ? null : ({ channelId } as MyAssignment['runsheet']),
  };
}

describe('nextServiceDay', () => {
  it('opens on the earliest dated day on or after the campus-local today, not a fixed weekday', () => {
    const rows = [
      row(1, '2026-12-27', '10AM'),
      row(2, '2026-12-23', '7PM', { kind: 'youth', name: 'MNL Youth' }),
      row(3, '2026-12-20', '10AM'),
      row(4, null, ''),
    ];
    expect(nextServiceDay(rows, '2026-12-21')).toEqual({
      date: '2026-12-23',
      rows: [rows[1]],
    });
  });

  it('counts today as a service day and never a past one', () => {
    const rows = [row(1, '2026-12-19', '10AM'), row(2, '2026-12-20', '4PM')];
    expect(nextServiceDay(rows, '2026-12-20')?.rows.map((r) => r.id)).toEqual([2]);
  });

  it('returns null when nothing is upcoming, and ignores undated runsheets', () => {
    expect(nextServiceDay([row(1, '2026-12-01', '10AM'), row(2, null, '')], '2026-12-20')).toBeNull();
    expect(nextServiceDay([], '2026-12-20')).toBeNull();
  });

  it('keeps every service on that day, in time order, then name, then id', () => {
    const rows = [
      row(1, '2026-12-20', '4PM'),
      row(2, '2026-12-20', '11:30AM', { name: 'MNL Metrotent' }),
      row(3, '2026-12-20', '10AM'),
      row(5, '2026-12-20', '11:30AM', { name: 'MNL Crowne' }),
      row(4, '2026-12-20', ''),
      row(6, '2026-12-27', '9AM'),
    ];
    expect(nextServiceDay(rows, '2026-12-14')?.rows.map((r) => r.id)).toEqual([3, 5, 2, 1, 4]);
  });

  it('works from the rows it is given: other campuses never arrive, so none are added', () => {
    // listServices({ campus }) already filtered to the person's campus; the picker adds nothing.
    const rows = [row(1, '2026-12-20', '10AM')];
    expect(nextServiceDay(rows, '2026-12-20')?.rows).toEqual(rows);
  });
});

describe('labels', () => {
  it('formats the day heading from the calendar date without a time zone shift', () => {
    expect(serviceDayHeading('2026-12-20')).toBe('Sunday, Dec 20');
    expect(serviceDayHeading('2027-01-02')).toBe('Saturday, Jan 2');
  });

  it('formats service times like the reference and leaves unknown times empty', () => {
    expect(serviceTimeLabel('10AM')).toBe('10 AM');
    expect(serviceTimeLabel('4:00 PM')).toBe('4 PM');
    expect(serviceTimeLabel('11:30AM')).toBe('11:30 AM');
    expect(serviceTimeLabel('')).toBe('');
    expect(serviceTimeLabel('evening')).toBe('');
  });

  it('names the venue without the campus code, and the kind', () => {
    expect(venueName(row(1, '2026-12-20', '10AM'))).toBe('Crowne');
    expect(cardMeta(row(1, '2026-12-20', '10AM'))).toBe('Crowne · Sunday service');
    expect(cardMeta(row(1, '2026-12-23', '7PM', { name: 'BNE Youth Night', kind: 'youth' }))).toBe(
      'Youth Night · Youth',
    );
    expect(cardMeta(row(1, '2026-12-23', '7PM', { name: 'Leaders Summit', kind: 'other' }))).toBe('Leaders Summit');
  });

  it('drops the venue from the meta when it is the heading, and keeps the campus code when the day spans campuses', () => {
    expect(cardMeta(row(1, '2026-12-20', ''), { headingIsVenue: true })).toBe('Sunday service');
    expect(cardMeta(row(1, '2026-12-20', '10AM'), { multiCampus: true })).toBe('MNL Crowne · Sunday service');
    // Brisbane and Seoul runsheets are often titled by the campus code alone.
    expect(cardMeta(row(1, '2026-12-20', '10AM', { name: 'BNE', campus: 'BNE' }), { multiCampus: true })).toBe(
      'BNE · Sunday service',
    );
  });

  it('gives the day line the campus, a shared venue and the count', () => {
    const crowne = [row(1, '2026-12-20', '10AM'), row(2, '2026-12-20', '4PM')];
    expect(dayMeta('Manila', crowne)).toEqual(['Manila', 'Crowne', '2 services']);
    expect(dayMeta('Manila', [crowne[0], row(3, '2026-12-20', '6PM', { name: 'MNL Metrotent' })])).toEqual([
      'Manila',
      '2 services',
    ]);
    expect(dayMeta('', [crowne[0]])).toEqual(['Crowne', '1 service']);
  });
});

describe('compactRundown', () => {
  it('keeps every cue in the plan order, including a long rundown, with real times', () => {
    const activities = Array.from({ length: 24 }, (_, i) => activity(100 + i, i + 1, `Cue ${i + 1}`, 9 * 60 + i * 5));
    const rundown = compactRundown(activities, true);
    expect(rundown.state).toBe('ready');
    if (rundown.state !== 'ready') return;
    expect(rundown.cues).toHaveLength(24);
    expect(rundown.cues.map((c) => c.title)).toEqual(activities.map((a) => a.titleText));
    expect(rundown.cues[0]).toEqual({ id: 100, title: 'Cue 1', time: '9:00' });
    expect(rundown.cues[23].time).toBe('10:55');
  });

  it('shows no times when the runsheet has no start of its own', () => {
    const rundown = compactRundown([activity(1, 1, 'Welcome', 8 * 60)], false);
    expect(rundown).toEqual({
      state: 'ready',
      cues: [{ id: 1, title: 'Welcome', time: null }],
    });
  });

  it('is empty, not an error, for a runsheet with no cues yet', () => {
    expect(compactRundown([], true)).toEqual({ state: 'empty' });
  });

  it('labels an untitled cue', () => {
    const rundown = compactRundown([activity(1, 1, '  ', 600)], true);
    expect(rundown.state === 'ready' && rundown.cues[0].title).toBe('Untitled');
  });

  it('formats cue clocks on a 12-hour face across noon and midnight', () => {
    expect(cueTimeLabel(0)).toBe('12:00');
    expect(cueTimeLabel(12 * 60 + 5)).toBe('12:05');
    expect(cueTimeLabel(16 * 60 + 31)).toBe('4:31');
    expect(cueTimeLabel(-20)).toBe('11:40');
  });
});

describe('hasOwnStart', () => {
  it('is true for a stored start or a time in the title, false for the default fallback', () => {
    expect(
      hasOwnStart({
        startTime: '9:00:00 AM',
        name: 'MNL Crowne // 2026-12-20',
      }),
    ).toBe(true);
    expect(hasOwnStart({ startTime: '', name: 'MNL Crowne // 2026-12-20 // 10AM' })).toBe(true);
    expect(hasOwnStart({ startTime: '', name: 'MNL Crowne // 2026-12-20' })).toBe(false);
    expect(hasOwnStart({ startTime: 'TBD', name: 'MNL Crowne // 2026-12-20' })).toBe(false);
    expect(hasOwnStart({ name: 'Leaders night' })).toBe(false);
  });
});

describe('servingOn', () => {
  const service = row(42, '2026-12-20', '4PM');

  it('names the person’s own role on this exact service', () => {
    expect(servingOn(service, [assignment(42, 'Troubleshooters')])).toEqual({
      role: 'Troubleshooters',
    });
    expect(
      servingOn(service, [assignment(42, 'Camera 1'), assignment(42, 'Camera 1'), assignment(42, 'Graphics')]),
    ).toEqual({
      role: 'Camera 1, Graphics',
    });
  });

  it('ignores assignments on other services, unlinked ones and declined ones', () => {
    expect(servingOn(service, [assignment(41, 'Host'), assignment(null, 'Usher')])).toBeNull();
    expect(servingOn(service, [assignment(42, 'Host', 'declined')])).toBeNull();
    expect(
      servingOn({ ...service, flags: { ...service.flags, youServe: true } }, [assignment(42, 'Host', 'declined')]),
    ).toBeNull();
  });

  it('counts a pending response as serving', () => {
    expect(servingOn(service, [assignment(42, 'Usher', 'needs-response')])).toEqual({ role: 'Usher' });
  });

  it('falls back to the list’s own flag, without a role, when the roster is unread or unlinked', () => {
    const flagged = { ...service, flags: { ...service.flags, youServe: true } };
    expect(servingOn(flagged, null)).toEqual({ role: '' });
    expect(servingOn(flagged, [])).toEqual({ role: '' });
    expect(servingOn(service, null)).toBeNull();
  });
});

describe('campus-local service day', () => {
  // Imported here so the boundary is checked with the same clock helper Home's page uses.
  const { campusToday } = jest.requireActual(
    '@/lib/v3/roster/rosterModel',
  ) as typeof import('@/lib/v3/roster/rosterModel');

  it('rolls to the next day on the campus clock, not the server clock', () => {
    const now = new Date('2026-12-19T16:30:00Z');
    expect(campusToday('MNL', now)).toBe('2026-12-20');
    const rows = [row(1, '2026-12-19', '6PM'), row(2, '2026-12-20', '10AM')];
    expect(nextServiceDay(rows, campusToday('MNL', now))?.rows.map((r) => r.id)).toEqual([2]);
  });
});
