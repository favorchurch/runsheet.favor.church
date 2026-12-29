import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { campusTimeLine, earlierSummary, elapsedCount } from '@/v3/live-edit/timeline';
import {
  chooseService,
  describeService,
  formatServiceDate,
  nextService,
  parseServiceParam,
  servicesToday,
  toTabService,
} from '../schedule';

// 9:47AM Sunday 13 Dec 2026 in Manila (UTC+8), which is 1:47AM UTC the same day.
const SUNDAY_947 = new Date('2026-12-13T01:47:00Z');

const CHANNELS = [
  { id: 1, name: 'MNL Sunday Service // December 13, 2026 // 9AM' },
  { id: 2, name: 'MNL Sunday Service // December 13, 2026 // 11AM' },
  { id: 3, name: 'MNL Sunday Service // December 20, 2026 // 9AM' },
  { id: 4, name: 'MNL Sunday Service // December 6, 2026 // 9AM' },
  { id: 5, name: 'BNE Sunday Service // December 13, 2026 // 9:30AM' },
  { id: 6, name: 'MNL Master Template' },
];

describe('toTabService', () => {
  it('reads title, time, date and campus from the runsheet name', () => {
    expect(toTabService(CHANNELS[0])).toEqual({
      id: 1,
      name: CHANNELS[0].name,
      title: 'MNL Sunday Service',
      time: '9AM',
      startMinutes: 540,
      dateKey: '2026-12-13',
      timeZone: 'Asia/Manila',
      campusName: 'Manila',
    });
    expect(toTabService(CHANNELS[4])).toMatchObject({ timeZone: 'Australia/Brisbane', campusName: 'Brisbane', startMinutes: 570 });
  });

  it('is null for a runsheet with no date, which is not a service on a day', () => {
    expect(toTabService(CHANNELS[5])).toBeNull();
  });
});

describe('servicesToday', () => {
  it("lists only the services dated today on the person's campus, earliest first", () => {
    expect(servicesToday([...CHANNELS].reverse(), SUNDAY_947, 'MNL').map((s) => s.id)).toEqual([1, 2]);
  });

  it('judges today on each runsheet campus calendar, not the server calendar', () => {
    // 9:30PM Saturday 12 Dec UTC is already Sunday 13 Dec in Manila and Brisbane (UTC+10).
    const saturdayNight = new Date('2026-12-12T21:30:00Z');
    expect(servicesToday(CHANNELS, saturdayNight, 'BNE').map((s) => s.id)).toEqual([5]);
    // 3:30PM UTC Saturday is 11:30PM Saturday in Manila: nothing is dated today yet.
    expect(servicesToday(CHANNELS, new Date('2026-12-12T15:30:00Z'), 'MNL')).toEqual([]);
  });

  it('shows everything the access check let through when the home campus is unknown', () => {
    // 9:30AM in Brisbane is 7:30AM in Manila, before the 9AM there.
    expect(servicesToday(CHANNELS, SUNDAY_947, null).map((s) => s.id)).toEqual([5, 1, 2]);
  });
});

describe('servicesToday with no home campus, across two time zones', () => {
  it('reads each runsheet’s today on its own campus’s calendar', () => {
    const rows = [
      { id: 1, name: 'BNE Morning // January 1, 2027 // 9AM' },
      { id: 2, name: 'MNL Dusk // December 31, 2026 // 6PM' },
      { id: 3, name: 'BNE Yesterday // December 31, 2026 // 6PM' },
      { id: 4, name: 'MNL Tomorrow // January 1, 2027 // 9AM' },
    ];
    // 23:30 on Dec 31 in Manila is 01:30 on Jan 1 in Brisbane.
    expect(servicesToday(rows, new Date('2026-12-31T15:30:00Z'), null).map(({ id }) => id)).toEqual([2, 1]);
  });
});

describe('nextService', () => {
  it('names the nearest later service of the campus, skipping today and earlier days', () => {
    expect(nextService(CHANNELS, SUNDAY_947, 'MNL')?.id).toBe(3);
  });

  it('is null when nothing later is scheduled', () => {
    expect(nextService(CHANNELS.filter((c) => c.id !== 3), SUNDAY_947, 'MNL')).toBeNull();
  });

  it('orders same-day later services by start time', () => {
    const channels = [
      { id: 10, name: 'MNL Sunday Service // December 27, 2026 // 11AM' },
      { id: 11, name: 'MNL Sunday Service // December 27, 2026 // 9AM' },
      { id: 12, name: 'MNL Sunday Service // January 3, 2027 // 8AM' },
    ];
    expect(nextService(channels, SUNDAY_947, 'MNL')?.id).toBe(11);
  });
});

describe('chooseService (R10)', () => {
  // 9:00 runs 8:00 to 10:46, 11:00 runs 10:00 to 12:46 (first activity start to planned end).
  const windows: Record<number, { start: number; end: number }> = { 1: { start: 480, end: 646 }, 2: { start: 600, end: 766 } };
  const today = servicesToday(CHANNELS, SUNDAY_947, 'MNL').map((s) => ({ ...s, window: windows[s.id] }));
  const at = (iso: string) => new Date(iso);

  it('opens the one asked for when it is one of today', () => {
    expect(chooseService(today, 2, SUNDAY_947)?.id).toBe(2);
  });

  it("ignores a request for a service that is not today's", () => {
    expect(chooseService(today, 3, SUNDAY_947)?.id).toBe(1);
    expect(chooseService(today, 999, SUNDAY_947)?.id).toBe(1);
  });

  it('opens the service running now, by its first activity and planned end, not its name', () => {
    expect(chooseService(today, null, at('2026-12-13T00:10:00Z'))?.id).toBe(1); // 8:10AM, before the 9:00 start time
    expect(chooseService(today, null, SUNDAY_947)?.id).toBe(1);
    expect(chooseService(today, null, at('2026-12-13T03:20:00Z'))?.id).toBe(2); // 11:20AM: 9:00 has ended
  });

  it('opens the one that started last when two run at once', () => {
    expect(chooseService(today, null, at('2026-12-13T02:30:00Z'))?.id).toBe(2); // 10:30AM: both running
  });

  it('opens the next one today when none is running, else the last one', () => {
    expect(chooseService(today, null, at('2026-12-12T23:15:00Z'))?.id).toBe(1); // 7:15AM
    expect(chooseService(today, null, at('2026-12-13T05:00:00Z'))?.id).toBe(2); // 1PM, both ended
  });

  it('is null when there is no service today', () => {
    expect(chooseService([], 1, SUNDAY_947)).toBeNull();
  });

  describe('with planned windows that disagree with the names', () => {
    // Named 9AM and 11AM, but the plans say the 9AM runsheet starts at 10:00 and the 11AM one at 9:00.
    const withWindows = (byId: Record<number, { start: number; end: number }>) =>
      servicesToday(CHANNELS, SUNDAY_947, 'MNL').map((s) => ({ ...s, window: byId[s.id] }));
    const disagreeing = withWindows({ 1: { start: 600, end: 720 }, 2: { start: 540, end: 720 } });
    const TEN_FIFTEEN = at('2026-12-13T02:15:00Z'); // 10:15 AM Manila
    const ELEVEN_FIFTEEN = at('2026-12-13T03:15:00Z'); // both names have started

    it('opens the running service whose planned window starts last, whatever the row order', () => {
      expect(chooseService(disagreeing, null, ELEVEN_FIFTEEN)?.id).toBe(1);
      expect(chooseService([...disagreeing].reverse(), null, ELEVEN_FIFTEEN)?.id).toBe(1);
    });

    it('keeps the first row when two running windows start together', () => {
      const tied = withWindows({ 1: { start: 540, end: 600 }, 2: { start: 540, end: 600 } });
      expect(chooseService(tied, null, SUNDAY_947)?.id).toBe(1);
      expect(chooseService([...tied].reverse(), null, SUNDAY_947)?.id).toBe(2);
    });

    it('prefers a running service over a later-starting one that has ended', () => {
      const ended = withWindows({ 1: { start: 540, end: 720 }, 2: { start: 570, end: 600 } });
      expect(chooseService(ended, null, ELEVEN_FIFTEEN)?.id).toBe(1);
    });

    it('opens the latest-starting one when all have ended, whatever the row order', () => {
      const allEnded = withWindows({ 1: { start: 500, end: 540 }, 2: { start: 480, end: 520 } });
      expect(chooseService(allEnded, null, TEN_FIFTEEN)?.id).toBe(1);
      expect(chooseService([...allEnded].reverse(), null, TEN_FIFTEEN)?.id).toBe(1);
    });

    it('opens the earliest planned start when none has started, whatever the row order', () => {
      const early = at('2026-12-12T22:00:00Z'); // 6AM Manila
      expect(chooseService(disagreeing, null, early)?.id).toBe(2);
      expect(chooseService([...disagreeing].reverse(), null, early)?.id).toBe(2);
    });

    it('keeps the first row on a tie when none has started or all have ended', () => {
      const tied = withWindows({ 1: { start: 480, end: 520 }, 2: { start: 480, end: 520 } });
      for (const when of [at('2026-12-12T22:00:00Z'), TEN_FIFTEEN]) {
        expect(chooseService(tied, null, when)?.id).toBe(1);
        expect(chooseService([...tied].reverse(), null, when)?.id).toBe(2);
      }
    });

    it('still honors a request for one of today', () => {
      expect(chooseService(disagreeing, 2, TEN_FIFTEEN)?.id).toBe(2);
    });
  });
});

describe('with no home campus, across clocks', () => {
  const HOUR = 60;
  const named = (id: number, campus: string, time: string, day = 'December 13, 2026') => ({ id, name: `${campus} Sunday Service // ${day} // ${time}` });
  /** Each runs for three hours from the time in its name. */
  const open = (rows: { id: number; name: string }[], now: Date) =>
    servicesToday(rows, now, null).map((s) => ({ ...s, window: { start: s.startMinutes!, end: s.startMinutes! + 3 * HOUR } }));

  // Manila is UTC+8, Seoul UTC+9 and Brisbane UTC+10. Each Manila one looks earlier and starts later.
  describe.each([
    ['BNE', '6PM', '5PM', '2026-12-13T09:30:00Z', '2026-12-13T07:00:00Z', '2026-12-13T13:00:00Z'],
    ['SEL', '6PM', '5:30PM', '2026-12-13T09:45:00Z', '2026-12-13T08:00:00Z', '2026-12-13T13:00:00Z'],
  ])('%s at %s beside Manila at %s', (campus, own, manila, running, before, after) => {
    const rows = [named(1, campus, own), named(2, 'MNL', manila)];
    it.each([
      ['the one that started last while both run', running, 2],
      ['the one that starts next before both', before, 1],
      ['the one that started last when both have ended', after, 2],
    ])('opens %s', (_what, when, id) => {
      const now = new Date(when);
      const services = open(rows, now);
      expect(services).toHaveLength(2);
      for (const order of [services, [...services].reverse()]) expect(chooseService(order, null, now)?.id).toBe(id);
      // The one named in the address still wins.
      for (const asked of [1, 2]) expect(chooseService(services, asked, now)?.id).toBe(asked);
    });

    it('lists them, and names the next one, by the real moment', () => {
      const now = new Date(running);
      expect(servicesToday([...rows].reverse(), now, null).map((s) => s.id)).toEqual([1, 2]);
      expect(nextService([...rows].reverse(), new Date('2026-12-12T03:00:00Z'), null)?.id).toBe(1);
    });
  });

  it('names the next one across a midnight between the clocks', () => {
    // 12:30AM on the 14th in Brisbane is 10:30PM on the 13th in Manila, before 11PM there.
    const rows = [named(1, 'MNL', '11PM'), named(2, 'BNE', '12:30AM', 'December 14, 2026')];
    expect(nextService(rows, new Date('2026-12-12T03:00:00Z'), null)?.id).toBe(2);
  });

  it('works out each start once, however many there are to sort', () => {
    const rows = Array.from({ length: 60 }, (_, i) => named(i + 1, i % 2 ? 'MNL' : 'BNE', `${(i * 7) % 12 || 12}PM`, `January ${(i % 28) + 1}, 2027`));
    const format = jest.spyOn(Intl, 'DateTimeFormat');
    try {
      nextService(rows, SUNDAY_947, null);
      // Today's date for each, and its start.
      expect(format).toHaveBeenCalledTimes(2 * rows.length);
    } finally {
      format.mockRestore();
    }
  });

  it('keeps one with no time after the timed ones of its day and before the next day', () => {
    const rows = [
      { id: 1, name: 'MNL Midnight // December 21, 2026 // 12AM' },
      { id: 2, name: 'MNL Untimed // December 20, 2026' },
      { id: 3, name: 'MNL Late // December 20, 2026 // 11:59PM' },
    ];
    const next = (list: typeof rows) => nextService(list, SUNDAY_947, 'MNL')?.id;
    for (const list of [rows, [...rows].reverse()]) {
      expect(next(list)).toBe(3);
      expect(next(list.filter((row) => row.id !== 3))).toBe(2);
    }
  });
});

describe('parseServiceParam', () => {
  it.each([
    ['42', 42],
    [['7', '8'], 7],
    ['0', null],
    ['007', null],
    ['-4', null],
    ['4.5', null],
    ['1234567890', null],
    ['abc', null],
    ['', null],
    [undefined, null],
  ])('%j -> %j', (raw, expected) => {
    expect(parseServiceParam(raw as string | string[] | undefined)).toBe(expected);
  });
});

describe('elapsedCount', () => {
  const day = '2026-12-13';
  const block = (start: number, end: number) => ({ plannedStartMinutes: start, plannedEndMinutes: end });
  const plan = [block(480, 490), block(490, 505), block(505, 530)];
  const at = (minutes: number, dateKey = day) => ({ dateKey, minutes });

  it('counts the activities whose planned end has passed', () => {
    expect(elapsedCount(plan, day, at(479))).toBe(0);
    expect(elapsedCount(plan, day, at(495))).toBe(1);
    expect(elapsedCount(plan, day, at(520))).toBe(2);
    expect(elapsedCount(plan, day, at(531))).toBe(3);
  });

  it('treats an activity as elapsed the minute its planned end arrives', () => {
    expect(elapsedCount(plan, day, at(489.9))).toBe(0);
    expect(elapsedCount(plan, day, at(490))).toBe(1);
  });

  it('marks nothing when the clock is not on the runsheet date', () => {
    expect(elapsedCount(plan, day, at(600, '2026-12-14'))).toBe(0);
    expect(elapsedCount(plan, day, null)).toBe(0);
  });

  it('is zero for an empty runsheet', () => {
    expect(elapsedCount([], day, at(600))).toBe(0);
  });
});

describe('labels', () => {
  it('summarises the Earlier band', () => {
    expect(earlierSummary([block(480, 490), block(490, 584)])).toBe('2 activities, 8:00 AM to 9:44 AM');
    expect(earlierSummary([block(480, 490)])).toBe('1 activity, 8:00 AM to 8:10 AM');
  });

  it('words the campus time line and floors to the minute', () => {
    expect(campusTimeLine(587.9, 'Manila', 1)).toBe('9:47 AM Manila time. Activities above were planned for earlier.');
    expect(campusTimeLine(587.9, 'Manila', 0)).toBe('9:47 AM Manila time.');
  });

  it('formats the next service for the empty state', () => {
    expect(formatServiceDate('2026-12-20')).toBe('Sun 20 Dec');
    expect(formatServiceDate('2027-01-01')).toBe('Fri 1 Jan');
    expect(describeService({ title: 'Sunday Service', dateKey: '2026-12-20', time: '9AM' })).toBe('Sunday Service, Sun 20 Dec, 9AM');
    expect(describeService({ title: 'Youth Night', dateKey: '2026-12-18' })).toBe('Youth Night, Fri 18 Dec');
  });

  it('reads the campus clock the tab starts from', () => {
    expect(readCampusClock(SUNDAY_947, 'Asia/Manila')).toEqual({ dateKey: '2026-12-13', minutes: 587 });
  });
});

function block(start: number, end: number) {
  return { plannedStartMinutes: start, plannedEndMinutes: end };
}
