import { describe, expect, it } from '@jest/globals';
import { extractRunsheetCampus, extractRunsheetCampuses, type RunsheetCampusCode } from './runsheetCampus';
import { extractChannelDate, extractChannelTime } from './runsheetDate';
import { eventSessionGuid } from './eventRunsheetIdentity';
import { buildSuggestionDedupeKey } from './eventSuggestions';
import {
  buildEventSessionTitle,
  findDuplicateSession,
  findEventMatches,
  getCampusTimeZone,
  getCampusTodayIso,
  groupRunsheetEvents,
  isDuplicateSession,
  normalizeSessionTime,
  normalizeEventTitle,
  parseCampusLocalIsoDate,
  type ChannelLike,
  type RockEventOccurrenceInput,
  type SessionDescriptor,
  type SessionTargetInput,
} from './runsheetEvents';

describe('campus-local dates and timezones', () => {
  it.each<[RunsheetCampusCode, string]>([
    ['MNL', 'Asia/Manila'],
    ['BNE', 'Australia/Brisbane'],
    ['SEL', 'Asia/Seoul'],
  ])('maps %s to %s', (campus, expectedTz) => {
    expect(getCampusTimeZone(campus)).toBe(expectedTz);
  });

  // 2026-12-24T15:30:00Z = Dec 24 23:30 in MNL (+8), Dec 25 00:30 in SEL (+9), Dec 25 01:30 in BNE (+10)
  // 2026-12-24T16:30:00Z = Dec 25 00:30 in MNL (+8)
  it.each<[string, RunsheetCampusCode, string]>([
    ['2026-12-24T15:30:00Z', 'MNL', '2026-12-24'],
    ['2026-12-24T15:30:00Z', 'SEL', '2026-12-25'],
    ['2026-12-24T15:30:00Z', 'BNE', '2026-12-25'],
    ['2026-12-24T16:30:00Z', 'MNL', '2026-12-25'],
  ])('resolves %s in %s campus-local time to %s for both Date and ISO string inputs', (utcIso, campus, expectedDate) => {
    const instant = new Date(utcIso);
    expect(getCampusTodayIso(campus, instant)).toBe(expectedDate);
    expect(parseCampusLocalIsoDate(instant, campus)).toBe(expectedDate);
    expect(parseCampusLocalIsoDate(utcIso, campus)).toBe(expectedDate);
  });

  // Year boundary: 2026-12-31T15:30:00Z = Dec 31 23:30 in MNL (2026), Jan 1 00:30 in SEL (2027), Jan 1 01:30 in BNE (2027)
  it.each<[RunsheetCampusCode, string]>([
    ['MNL', '2026-01-01'],
    ['SEL', '2027-01-01'],
    ['BNE', '2027-01-01'],
  ])('infers campus-local year across New Year boundary for %s -> %s', (campus, expectedDate) => {
    const newYearInstant = new Date('2026-12-31T15:30:00Z');
    expect(parseCampusLocalIsoDate('01/01', campus, newYearInstant)).toBe(expectedDate);
  });

  it('parses calendar date strings without server-timezone shifting and rejects false positives', () => {
    expect(parseCampusLocalIsoDate('2026-12-25', 'MNL')).toBe('2026-12-25');
    expect(parseCampusLocalIsoDate('December 25, 2026', 'BNE')).toBe('2026-12-25');
    expect(parseCampusLocalIsoDate('12/25/2026', 'SEL')).toBe('2026-12-25');
    expect(parseCampusLocalIsoDate('12/25', 'SEL', new Date('2026-12-24T15:30:00Z'))).toBe('2026-12-25');
    expect(parseCampusLocalIsoDate('2026-02-29', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('2026-02-30T12:00:00Z', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('12/25/26', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('MNL Trojan 1, 2026', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('February 29, 2026', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('02/29/2026', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('02/29', 'MNL', new Date('2026-06-01T00:00:00Z'))).toBeNull();
    expect(parseCampusLocalIsoDate(new Date('invalid'), 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('   ', 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate(12345 as unknown as string, 'MNL')).toBeNull();
    expect(parseCampusLocalIsoDate('01/01', 'MNL', new Date('invalid'))).toBeNull();
    expect(parseCampusLocalIsoDate('2026-12-24T15:30:00Z', 'XYZ' as RunsheetCampusCode)).toBeNull();
    expect(() => getCampusTimeZone('XYZ' as RunsheetCampusCode)).toThrow();
    expect(() => getCampusTodayIso('XYZ' as RunsheetCampusCode, new Date('2026-12-24T15:30:00Z'))).toThrow();
    expect(() => getCampusTodayIso('MNL', new Date('invalid'))).toThrow();
  });

  it.each<[string, { signature: string; compact: string } | null]>([
    ['0AM', null],
    ['11:60AM', null],
    ['AM', null],
    ['24:00', null],
    ['12:30AM', { signature: '00:30:00', compact: '12:30AM' }],
    ['12:30PM', { signature: '12:30:00', compact: '12:30PM' }],
    ['11:30:45 AM', { signature: '11:30:45', compact: '11:30:45AM' }],
  ])('normalizes boundary/invalid time %j', (raw, expected) => {
    expect(normalizeSessionTime(raw)).toEqual(expected);
  });

  it('forwards campus-local referenceDate across grouping, duplicate detection, and matching', () => {
    const newYearInstant = new Date('2026-12-31T15:30:00Z');
    const channels: ChannelLike[] = [
      { id: 1, name: 'MNL New Year Prayer // 01/01 // 8AM' },
      { id: 2, name: 'SEL New Year Prayer // 01/01 // 8AM' },
    ];
    const groups = groupRunsheetEvents(channels, newYearInstant);
    expect(groups.map((g) => g.key)).toEqual([
      'MNL:2026-01-01:new year prayer',
      'SEL:2027-01-01:new year prayer',
    ]);

    expect(
      isDuplicateSession(
        { campus: 'MNL', title: 'New Year Prayer', date: '2026-01-01', time: '8AM' },
        channels,
        newYearInstant,
      ),
    ).toBe(true);
    expect(
      findDuplicateSession(
        { campus: 'SEL', title: 'New Year Prayer', date: '2027-01-01', time: '8AM' },
        channels,
        newYearInstant,
      )?.id,
    ).toBe(2);

    const mnlMatches = findEventMatches({
      campus: 'MNL',
      query: 'New Year Prayer',
      date: '01/01',
      referenceDate: newYearInstant,
      runsheetChannels: channels,
      rockOccurrences: [{ scheduleId: 50, name: 'MNL New Year Prayer 8AM', date: '01/01' }],
    });
    expect(mnlMatches.map((m) => [m.source, m.date])).toEqual([
      ['runsheet', '2026-01-01'],
      ['rock', '2026-01-01'],
    ]);
    expect(mnlMatches[1].sessions[0].hasRunsheet).toBe(true);

    const selMatches = findEventMatches({
      campus: 'SEL',
      query: 'New Year Prayer',
      date: '01/01',
      referenceDate: newYearInstant,
      runsheetChannels: channels,
      rockOccurrences: [{ scheduleId: 51, name: 'SEL New Year Prayer 8AM', date: '01/01' }],
    });
    expect(selMatches.map((m) => [m.source, m.date])).toEqual([
      ['runsheet', '2027-01-01'],
      ['rock', '2027-01-01'],
    ]);
    expect(selMatches[1].sessions[0].hasRunsheet).toBe(true);
  });
});

describe('buildEventSessionTitle', () => {
  it.each<
    [
      Parameters<typeof buildEventSessionTitle>[0],
      string,
      RunsheetCampusCode,
      [number, number, number],
      string,
    ]
  >([
    [
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
      'MNL Christmas Service // December 25, 2026 // 11AM',
      'MNL',
      [2026, 12, 25],
      '11AM',
    ],
    [
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '16:00' },
      'MNL Christmas Service // December 25, 2026 // 4PM',
      'MNL',
      [2026, 12, 25],
      '4PM',
    ],
    [
      { campus: 'BNE', title: 'BNE Carols Night', date: '2026-12-24', time: '6:30 PM' },
      'BNE Carols Night // December 24, 2026 // 6:30PM',
      'BNE',
      [2026, 12, 24],
      '6:30PM',
    ],
    [
      { campus: 'SEL', title: 'sel - Candlelight Service', date: '2026-12-24', time: '19:00' },
      'SEL Candlelight Service // December 24, 2026 // 7PM',
      'SEL',
      [2026, 12, 24],
      '7PM',
    ],
    [
      { campus: 'MNL', title: 'Manila Christmas Service', date: '2026-12-25', time: '11:00 AM' },
      'Manila Christmas Service // December 25, 2026 // 11AM',
      'MNL',
      [2026, 12, 25],
      '11AM',
    ],
    [
      { campus: 'MNL', title: 'Christmas Service', venue: 'Crowne', date: '2026-12-25', time: '11AM' },
      'MNL Christmas Service // December 25, 2026 // 11AM',
      'MNL',
      [2026, 12, 25],
      '11AM',
    ],
    [
      { campus: 'MNL', title: 'Christmas Service', venue: 'BNE Hall // 2', date: '2026-12-25', time: '11AM' },
      'MNL Christmas Service // December 25, 2026 // 11AM',
      'MNL',
      [2026, 12, 25],
      '11AM',
    ],
    [
      { campus: 'MNL', title: 'Easter', venue: 'East', date: '2026-04-05', time: '10AM' },
      'MNL Easter // April 5, 2026 // 10AM',
      'MNL',
      [2026, 4, 5],
      '10AM',
    ],
    [
      { campus: 'MNL', title: 'Vessel Night', date: '2026-11-20', time: '7PM' },
      'MNL Vessel Night // November 20, 2026 // 7PM',
      'MNL',
      [2026, 11, 20],
      '7PM',
    ],
    [
      { campus: 'MNL', title: 'Christmas Eve', date: new Date('2026-12-24T15:30:00Z'), time: '11PM' },
      'MNL Christmas Eve // December 24, 2026 // 11PM',
      'MNL',
      [2026, 12, 24],
      '11PM',
    ],
    [
      { campus: 'SEL', title: 'Christmas Service', date: '2026-12-24T15:30:00Z', time: '11AM' },
      'SEL Christmas Service // December 25, 2026 // 11AM',
      'SEL',
      [2026, 12, 25],
      '11AM',
    ],
    [
      { campus: 'SEL', title: '찬양의 밤', date: '2026-12-25', time: '7PM' },
      'SEL 찬양의 밤 // December 25, 2026 // 7PM',
      'SEL',
      [2026, 12, 25],
      '7PM',
    ],
    [
      { campus: 'MNL', title: 'Café Night', date: '2026-12-25', time: '7PM' },
      'MNL Café Night // December 25, 2026 // 7PM',
      'MNL',
      [2026, 12, 25],
      '7PM',
    ],
  ])(
    'builds canonical title for %j',
    (input, expectedTitle, expectedCampus, expectedYmd, expectedTime) => {
      const built = buildEventSessionTitle(input);
      expect(built).toBe(expectedTitle);
      expect(extractRunsheetCampuses(built)).toEqual([expectedCampus]);
      expect(extractRunsheetCampus(built)).toBe(expectedCampus);
      const parsedDate = extractChannelDate(built);
      expect(parsedDate).not.toBeNull();
      expect([parsedDate!.getFullYear(), parsedDate!.getMonth() + 1, parsedDate!.getDate()]).toEqual(expectedYmd);
      expect(extractChannelTime(built)).toBe(expectedTime);
    },
  );

  it.each<[string, Parameters<typeof buildEventSessionTitle>[0]]>([
    [
      'different campus code in title',
      { campus: 'MNL', title: 'BNE Christmas Service', date: '2026-12-25', time: '11AM' },
    ],
    [
      'different campus full name in title',
      { campus: 'MNL', title: 'Seoul Christmas Service', date: '2026-12-25', time: '11AM' },
    ],
    [
      'ambiguous multi-campus title',
      { campus: 'MNL', title: 'MNL & BNE Christmas', date: '2026-12-25', time: '11AM' },
    ],
    [
      'invalid campus code',
      { campus: 'XYZ' as RunsheetCampusCode, title: 'Christmas', date: '2026-12-25', time: '11AM' },
    ],
    [
      'empty title',
      { campus: 'MNL', title: '   ', date: '2026-12-25', time: '11AM' },
    ],
    [
      'campus code only without title',
      { campus: 'MNL', title: 'MNL', date: '2026-12-25', time: '11AM' },
    ],
    [
      'campus code with separator only',
      { campus: 'SEL', title: 'SEL - ', date: '2026-12-25', time: '11AM' },
    ],
    [
      'punctuation only after campus code',
      { campus: 'MNL', title: 'MNL --- !', date: '2026-12-25', time: '11AM' },
    ],
    [
      'title containing // separator',
      { campus: 'MNL', title: 'Christmas // Eve', date: '2026-12-25', time: '11AM' },
    ],
    [
      'invalid calendar date',
      { campus: 'MNL', title: 'Christmas', date: '2026-02-29', time: '11AM' },
    ],
    [
      'invalid time (13AM)',
      { campus: 'MNL', title: 'Christmas', date: '2026-12-25', time: '13AM' },
    ],
    [
      'out-of-range 24-hour time (24:00)',
      { campus: 'MNL', title: 'Christmas', date: '2026-12-25', time: '24:00' },
    ],
    [
      'bare AM without hour',
      { campus: 'MNL', title: 'Christmas', date: '2026-12-25', time: 'AM' },
    ],
  ])('rejects %s', (_label, input) => {
    expect(() => buildEventSessionTitle(input)).toThrow();
  });
});

describe('groupRunsheetEvents', () => {
  it('groups Christmas 11AM and 4PM sessions sorted chronologically while falling back to channel-name time', () => {
    const channels: ChannelLike[] = [
      { id: 102, name: 'MNL Christmas Service // December 25, 2026 // 4PM' },
      { id: 101, name: 'mnl  christmas   service // 2026-12-25 // 11:00 AM', time: '   ' },
      { id: 103, name: 'MNL Christmas Service // December 26, 2026 // 11AM', time: '11AM' },
      { id: 104, name: 'BNE Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
      { id: 105, name: 'MNL Year-End Prayer // December 25, 2026 // 7PM', time: '7PM' },
      { id: 106, name: 'MNL Vessel Night // December 25, 2026 // 8PM' },
    ];

    const groups = groupRunsheetEvents(channels);
    expect(groups.map((g) => g.key)).toEqual([
      'MNL:2026-12-25:christmas service',
      'BNE:2026-12-25:christmas service',
      'MNL:2026-12-25:year end prayer',
      'MNL:2026-12-25:vessel night',
      'MNL:2026-12-26:christmas service',
    ]);

    expect(groups[0].sessions.map((s) => ({ id: s.channelId, normalizedTime: s.normalizedTime }))).toEqual([
      { id: 101, normalizedTime: '11AM' },
      { id: 102, normalizedTime: '4PM' },
    ]);
  });

  it('groups Sunday services like siblings (same campus, date, and service prefix) sorted by time', () => {
    const channels: ChannelLike[] = [
      { id: 3, name: 'MNL Crowne // August 16, 2026 // 5PM' },
      { id: 1, name: 'MNL Crowne // August 16, 2026 // 9AM', time: '9AM' },
      { id: 2, name: 'MNL Crowne // August 16, 2026 // 11:30AM', time: '11:30AM' },
      { id: 4, name: 'MNL Podium // August 16, 2026 // 9AM', time: '9AM' },
      { id: 5, name: 'MNL Crowne - Kids // August 16, 2026 // 9AM', time: '9AM' },
      { id: 6, name: 'BNE Chapel // August 16, 2026 // 10AM', time: '10AM' },
      { id: 7, name: 'MNL Crowne // August 23, 2026 // 9AM', time: '9AM' },
    ];

    const groups = groupRunsheetEvents(channels);
    expect(groups.map((g) => g.key)).toEqual([
      'MNL:2026-08-16:crowne',
      'MNL:2026-08-16:crowne kids',
      'MNL:2026-08-16:podium',
      'BNE:2026-08-16:chapel',
      'MNL:2026-08-23:crowne',
    ]);
    expect(groups[0].sessions.map((s) => s.channelId)).toEqual([1, 2, 3]);
  });

  it('uses the channel date segment rather than a date embedded inside the title prefix', () => {
    const channel: ChannelLike = {
      id: 201,
      name: buildEventSessionTitle({
        campus: 'MNL',
        title: 'January 2, 2025 Recap',
        date: '2026-12-25',
        time: '11AM',
      }),
    };
    const groups = groupRunsheetEvents([channel]);
    expect(groups).toHaveLength(1);
    expect(groups[0].date).toBe('2026-12-25');
    expect(groups[0].normalizedTitle).toBe('january 2 2025 recap');
  });

  it.each<[string, ChannelLike]>([
    ['unlabeled campus', { id: 1, name: 'Christmas Service // December 25, 2026 // 11AM' }],
    ['campus-code-only title', { id: 2, name: 'MNL // December 25, 2026 // 11AM' }],
    ['ambiguous multi-campus title', { id: 3, name: 'SEL Service (MNL Backup) // December 25, 2026 // 11AM' }],
    ['missing date', { id: 4, name: 'MNL Master Template' }],
    ['invalid calendar date', { id: 5, name: 'MNL Event // February 29, 2026 // 11AM' }],
    ['punctuation-only title', { id: 6, name: 'MNL --- // December 25, 2026 // 11AM' }],
  ])('excludes %s from event groups', (_label, channel) => {
    expect(groupRunsheetEvents([channel])).toEqual([]);
  });

  it('tie-breaks same-time sessions by channelId ascending, places timeless/invalid-time sessions last, and preserves Unicode titles', () => {
    const groups = groupRunsheetEvents([
      { id: 30, name: 'MNL Tie Break // December 25, 2026 // 11AM' },
      { id: 10, name: 'MNL Tie Break // December 25, 2026 // 11:00 AM' },
      { id: 40, name: 'MNL Tie Break // December 25, 2026', time: 'AM' },
      { id: 50, name: 'MNL Tie Break // December 25, 2026' },
      { id: 60, name: 'SEL 찬양의 밤 // December 25, 2026 // 7PM' },
    ]);
    expect(groups.map((g) => g.key)).toEqual([
      'MNL:2026-12-25:tie break',
      'SEL:2026-12-25:찬양의 밤',
    ]);
    expect(groups[0].sessions.map((s) => [s.channelId, s.timeSignature])).toEqual([
      [10, '11:00:00'],
      [30, '11:00:00'],
      [40, ''],
      [50, ''],
    ]);
  });
});

describe('isDuplicateSession and findDuplicateSession', () => {
  const existing: ChannelLike[] = [
    { id: 101, name: 'MNL Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
    { id: 102, name: 'MNL Christmas Service // December 25, 2026 // 4PM', time: '4PM' },
    { id: 103, name: 'MNL Christmas Service - Crowne // December 25, 2026 // 11AM', time: '11AM' },
    { id: 104, name: 'BNE Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
    { id: 105, name: 'MNL Midnight Prayer // December 25, 2026 // 12AM', time: '12AM' },
    { id: 106, name: 'MNL Noon Prayer // December 25, 2026 // 12PM', time: '12PM' },
    { id: 107, name: 'MNL January 2, 2025 Recap // December 25, 2026 // 11AM' },
  ];

  it.each<[string, SessionTargetInput | string | ChannelLike, boolean, number | null]>([
    [
      'exact match on Christmas 11AM',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
      true,
      101,
    ],
    [
      'case, whitespace, and 11:00 AM vs 11AM insensitive',
      { campus: 'MNL', title: '  mnl   christmas   service  ', date: 'December 25, 2026', time: '11:00 am' },
      true,
      101,
    ],
    [
      'valid string candidate descriptor',
      'MNL Christmas Service // 12/25/2026 // 11:00 AM',
      true,
      101,
    ],
    [
      'channel-like descriptor with whitespace time falling back to name',
      { id: 999, name: 'MNL Christmas Service // December 25, 2026 // 11:00 AM', time: '   ' },
      true,
      101,
    ],
    [
      '24-hour 16:00 matches 4PM session',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '16:00' },
      true,
      102,
    ],
    [
      'midnight 00:00 matches 12AM session',
      { campus: 'MNL', title: 'Midnight Prayer', date: '2026-12-25', time: '00:00' },
      true,
      105,
    ],
    [
      'noon 12:00 matches 12PM session',
      { campus: 'MNL', title: 'Noon Prayer', date: '2026-12-25', time: '12:00' },
      true,
      106,
    ],
    [
      'ignores venue and matches canonical session',
      { campus: 'MNL', title: 'Christmas Service', venue: 'Crowne', date: '2026-12-25', time: '11:00 AM' },
      true,
      101,
    ],
    [
      'title containing an earlier date still duplicates against segment-2 date',
      { campus: 'MNL', title: 'January 2, 2025 Recap', date: '2026-12-25', time: '11:00 AM' },
      true,
      107,
    ],
    [
      'Date instant in campus-local timezone matches Dec 24 for MNL',
      { campus: 'MNL', title: 'Christmas Service', date: new Date('2026-12-24T15:30:00Z'), time: '11AM' },
      false,
      null,
    ],
    [
      'Date instant in campus-local timezone matches Dec 25 for BNE',
      { campus: 'BNE', title: 'Christmas Service', date: new Date('2026-12-24T15:30:00Z'), time: '11AM' },
      true,
      104,
    ],
    [
      'ISO datetime instant string in campus-local timezone matches Dec 25 for MNL',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-24T16:30:00Z', time: '11AM' },
      true,
      101,
    ],
    [
      'same event name on another date is allowed (not duplicate)',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-26', time: '11AM' },
      false,
      null,
    ],
    [
      'same event name and date at a different time (7PM) is not duplicate',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '7PM' },
      false,
      null,
    ],
    [
      'different campus (SEL) is not duplicate of MNL or BNE',
      { campus: 'SEL', title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
      false,
      null,
    ],
    [
      'cross-campus title mismatch fails closed',
      { campus: 'MNL', title: 'BNE Christmas Service', date: '2026-12-25', time: '11AM' },
      false,
      null,
    ],
    [
      'ambiguous multi-campus title fails closed',
      'MNL BNE Christmas Service // December 25, 2026 // 11AM',
      false,
      null,
    ],
    [
      'invalid time does not match',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: 'TBA' },
      false,
      null,
    ],
    [
      'timeless string descriptor fails closed',
      'MNL Christmas Service // December 25, 2026',
      false,
      null,
    ],
    [
      'timeless channel descriptor fails closed',
      { id: 998, name: 'MNL Christmas Service // December 25, 2026', time: '' },
      false,
      null,
    ],
    [
      'invalid campus on target input fails closed',
      { campus: 'XYZ' as RunsheetCampusCode, title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
      false,
      null,
    ],
    [
      'invalid date on target input fails closed',
      { campus: 'MNL', title: 'Christmas Service', date: '2026-02-29', time: '11AM' },
      false,
      null,
    ],
    [
      'empty title on target input fails closed',
      { campus: 'MNL', title: '   ', date: '2026-12-25', time: '11AM' },
      false,
      null,
    ],
    [
      'title with // on target input fails closed',
      { campus: 'MNL', title: 'Christmas // Service', date: '2026-12-25', time: '11AM' },
      false,
      null,
    ],
  ])('%s -> %s', (_label, candidate, expectedDuplicate, expectedId) => {
    expect(isDuplicateSession(candidate, existing)).toBe(expectedDuplicate);
    const match = findDuplicateSession(candidate, existing);
    expect(match?.id ?? null).toBe(expectedId);
  });

  it('supports a single existing descriptor and fails closed on null/undefined runtime inputs', () => {
    expect(
      isDuplicateSession(
        { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '11:00 AM' },
        existing[0],
      ),
    ).toBe(true);
    expect(isDuplicateSession(null as unknown as SessionDescriptor, existing)).toBe(false);
    expect(
      findDuplicateSession(
        { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
        [null as unknown as ChannelLike, existing[0]],
      )?.id,
    ).toBe(101);
    expect(
      isDuplicateSession(
        { campus: 'MNL', title: 'Christmas Service', venue: 'Crowne', date: '2026-12-25', time: '11AM' },
        existing[2], // 'MNL Christmas Service - Crowne // December 25, 2026 // 11AM'
      ),
    ).toBe(false);
    expect(
      isDuplicateSession(
        { campus: 'MNL', title: 'Christmas Service', venue: 'Podium', date: '2026-12-25', time: '11:00 AM' },
        { campus: 'MNL', title: 'Christmas Service', venue: 'Crowne', date: '2026-12-25', time: '11AM' },
      ),
    ).toBe(true);
    expect(
      findDuplicateSession(
        { campus: 'MNL', title: 'Christmas Service', date: '2026-12-25', time: '11AM' },
        [
          { id: 901, name: 'Christmas Service // December 25, 2026 // 11AM' }, // unlabeled campus skipped
          { id: 902, name: 'MNL Christmas Service // December 25, 2026' }, // timeless skipped
          existing[0],
          { id: 903, name: 'MNL Christmas Service // December 25, 2026 // 11:00 AM' }, // second duplicate
        ],
      )?.id,
    ).toBe(101);
    expect(
      isDuplicateSession(
        { campus: 'SEL', title: '찬양의 밤', date: '2026-12-25', time: '7:00 PM' },
        { id: 904, name: 'SEL 찬양의 밤 // December 25, 2026 // 7PM' },
      ),
    ).toBe(true);
  });
});

describe('findEventMatches', () => {
  const runsheetChannels: ChannelLike[] = [
    { id: 101, name: 'MNL Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
    { id: 102, name: 'MNL Christmas Eve // December 24, 2026 // 6PM', time: '6PM' },
    { id: 103, name: 'MNL Christmas Service // January 10, 2027 // 11AM', time: '11AM' },
    { id: 201, name: 'BNE Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
    { id: 204, name: 'BNE Christmas Service // December 25, 2026 // 4PM', time: '4PM' },
    { id: 202, name: 'MNL BNE Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
    { id: 203, name: 'Christmas Service // December 25, 2026 // 11AM', time: '11AM' },
  ];

  const rockOccurrences: RockEventOccurrenceInput[] = [
    {
      scheduleId: 702,
      name: 'MNL Christmas Service 4PM',
      date: '2026-12-25',
      time: '',
      venue: 'Crowne',
    },
    {
      scheduleId: 701,
      name: 'MNL Christmas Service 11AM',
      date: '2026-12-25',
      time: '11:00 AM',
      venue: 'Crowne',
    },
    {
      scheduleId: 801,
      name: 'BNE Christmas Service 11AM',
      date: '2026-12-25',
      campus: 'BNE',
    },
    {
      scheduleId: 802,
      name: 'BNE Christmas Service 4PM',
      date: '2026-12-25',
      // Even if a caller mis-labels campus, an opposite campus marker in the name fails closed.
      campus: 'MNL',
    },
    {
      scheduleId: 803,
      name: 'Christmas Service 11AM',
      date: '2026-12-25',
      // No campus field and no campus marker in name -> excluded.
    },
    {
      scheduleId: 804,
      name: 'SEL MNL Christmas 11AM',
      date: '2026-12-25',
      campus: 'MNL',
    },
    {
      scheduleId: 805,
      name: 'Christmas Service 2PM',
      date: '2026-12-25',
      campus: 'BNE',
    },
    {
      scheduleId: 901,
      name: 'MNL Easter Celebration 10AM',
      date: '2026-04-05',
    },
  ];

  it('ranks Runsheet events before Rock occurrences, excludes cross-campus and ambiguous entries, and marks session runsheet status', () => {
    const matches = findEventMatches({
      campus: 'MNL',
      query: 'Christmas Service',
      date: '2026-12-25',
      runsheetChannels,
      rockOccurrences,
    });

    expect(matches.map((m) => [m.source, m.date, m.normalizedTitle])).toEqual([
      ['runsheet', '2026-12-25', 'christmas service'],
      ['runsheet', '2027-01-10', 'christmas service'],
      ['runsheet', '2026-12-24', 'christmas eve'],
      ['rock', '2026-12-25', 'christmas service'],
    ]);

    // Runsheet match sessions always mark hasRunsheet: true
    expect(matches[0].sessions[0].hasRunsheet).toBe(true);
    expect(matches[0].sessions[0].channelId).toBe(101);

    // Closer date outranks farther date for identical title similarity
    expect(matches[0].score).toBeGreaterThan(matches[1].score);
    expect(matches[0].dateDistanceDays).toBe(0);
    expect(matches[1].dateDistanceDays).toBe(16);

    // Rock group combines 11AM + 4PM sorted by time; 11AM has runsheet 101, 4PM is NOT leaked from BNE 204
    const rockChristmas = matches[3];
    expect(rockChristmas.venue).toBe('Crowne');
    expect(rockChristmas.sessions).toEqual([
      {
        time: '11:00 AM',
        normalizedTime: '11AM',
        timeSignature: '11:00:00',
        hasRunsheet: true,
        channelId: 101,
        channelName: 'MNL Christmas Service // December 25, 2026 // 11AM',
        scheduleId: 701,
      },
      {
        time: '4PM',
        normalizedTime: '4PM',
        timeSignature: '16:00:00',
        hasRunsheet: false,
        channelId: undefined,
        channelName: undefined,
        scheduleId: 702,
      },
    ]);
  });

  it('ranks higher title similarity first on the exact same date', () => {
    const sameDateChannels: ChannelLike[] = [
      { id: 1, name: 'MNL Christmas // December 25, 2026 // 9AM' },
      { id: 2, name: 'MNL Christmas Service Overflow // December 25, 2026 // 11AM' },
      { id: 3, name: 'MNL Christmas Service // December 25, 2026 // 4PM' },
    ];
    const matches = findEventMatches({
      campus: 'MNL',
      query: 'Christmas Service',
      date: '2026-12-25',
      runsheetChannels: sameDateChannels,
    });
    expect(matches.map((m) => m.normalizedTitle)).toEqual([
      'christmas service',
      'christmas service overflow',
      'christmas',
    ]);
    expect(matches[0].titleScore).toBe(1);
    expect(matches[1].titleScore).toBeGreaterThan(matches[2].titleScore);
  });

  it('ignores venue in runsheet title matching and supports unmarked Rock names with explicit campus', () => {
    const venueChannels: ChannelLike[] = [
      {
        id: 301,
        name: buildEventSessionTitle({
          campus: 'MNL',
          title: 'Christmas Service',
          venue: 'Crowne',
          date: '2026-12-25',
          time: '11AM',
        }),
      },
    ];
    const occurrences: RockEventOccurrenceInput[] = [
      {
        scheduleId: 910,
        name: 'Christmas Service 11AM (2026-12-25)',
        date: '2026-12-25',
        campus: 'MNL',
        venue: 'Crowne',
      },
      {
        scheduleId: 911,
        name: 'Christmas Service 4PM (2026-12-24)',
        date: '2026-12-25',
        campus: 'MNL',
        venue: 'Crowne',
      },
    ];
    const matches = findEventMatches({
      campus: 'MNL',
      query: 'Christmas Service',
      date: '2026-12-25',
      runsheetChannels: venueChannels,
      rockOccurrences: occurrences,
    });
    const rockMatch = matches.find((m) => m.source === 'rock');
    expect(rockMatch).toBeDefined();
    expect(rockMatch!.sessions).toEqual([
      {
        time: '11AM',
        normalizedTime: '11AM',
        timeSignature: '11:00:00',
        hasRunsheet: true,
        channelId: 301,
        channelName: 'MNL Christmas Service // December 25, 2026 // 11AM',
        scheduleId: 910,
      },
    ]);
  });

  it('supports date-only queries, title-only queries, limit, and campus-local Date instants', () => {
    const dateOnly = findEventMatches({
      campus: 'MNL',
      query: '',
      date: new Date('2026-12-24T15:30:00Z'), // Dec 24 in Manila
      runsheetChannels,
      rockOccurrences,
    });
    expect(dateOnly.map((m) => m.key)).toEqual([
      'runsheet:MNL:2026-12-24:christmas eve',
      'runsheet:MNL:2026-12-25:christmas service',
      'runsheet:MNL:2027-01-10:christmas service',
      'rock:MNL:2026-12-25:christmas service',
      'rock:MNL:2026-04-05:easter celebration',
    ]);
    expect(dateOnly[0].dateDistanceDays).toBe(0);
    expect(dateOnly.every((m) => m.titleScore === 1)).toBe(true);

    const titleOnly = findEventMatches({
      campus: 'MNL',
      query: 'Christmas',
      runsheetChannels: [
        ...runsheetChannels,
        { id: 108, name: 'MNL Christmas Alpha // December 24, 2026 // 6PM' },
      ],
      rockOccurrences,
    });
    expect(titleOnly.every((m) => m.dateDistanceDays === null && m.dateScore === 1)).toBe(true);
    expect(titleOnly.map((m) => m.key)).toEqual([
      'runsheet:MNL:2026-12-24:christmas alpha',
      'runsheet:MNL:2026-12-24:christmas eve',
      'runsheet:MNL:2026-12-25:christmas service',
      'runsheet:MNL:2027-01-10:christmas service',
      'rock:MNL:2026-12-25:christmas service',
    ]);

    expect(
      findEventMatches({
        campus: 'MNL',
        query: 'Christmas',
        date: '2026-12-25',
        runsheetChannels,
        rockOccurrences,
        limit: 2,
      }),
    ).toHaveLength(2);
    expect(
      findEventMatches({
        campus: 'MNL',
        query: 'Christmas',
        date: '2026-12-25',
        runsheetChannels,
        rockOccurrences,
        limit: 0,
      }),
    ).toEqual([]);
    expect(
      findEventMatches({
        campus: 'MNL',
        query: 'Christmas',
        date: '2026-02-29',
        runsheetChannels,
        rockOccurrences,
        limit: -1,
      }),
    ).toEqual([]);
    expect(
      findEventMatches({
        campus: 'XYZ' as RunsheetCampusCode,
        query: 'Christmas',
        date: '2026-12-25',
        runsheetChannels,
        rockOccurrences,
      }),
    ).toEqual([]);
    expect(
      findEventMatches({
        campus: 'MNL',
        query: '   ',
        date: '2026-02-29',
        runsheetChannels,
        rockOccurrences,
      }),
    ).toEqual([]);

    // Rock occurrence with Date instant resolves campus-locally (Dec 25 in BNE, Dec 24 in MNL)
    const instantRockMatches = findEventMatches({
      campus: 'BNE',
      query: 'New Year Prep',
      date: '2026-12-25',
      runsheetChannels: [],
      rockOccurrences: [
        {
          scheduleId: 950,
          name: 'BNE New Year Prep 10AM',
          date: new Date('2026-12-24T15:30:00Z'),
        },
        {
          scheduleId: 951,
          name: 'MNL Room 13AM',
          date: '2026-12-25',
        },
      ],
    });
    expect(instantRockMatches).toHaveLength(1);
    expect(instantRockMatches[0].date).toBe('2026-12-25');
  });

  it('does not treat invalid or bare AM/PM times as valid session times, keeps timeless pairs unmatched, ranks multiple Rock groups, backfills venue, and drops invalid Rock dates', () => {
    const matches = findEventMatches({
      campus: 'MNL',
      query: 'Room 13AM',
      date: '2026-12-25',
      runsheetChannels: [],
      rockOccurrences: [{ scheduleId: 951, name: 'MNL Room 13AM', date: '2026-12-25' }],
    });
    expect(matches).toHaveLength(1);
    expect(matches[0].title).toBe('MNL Room 13AM');
    expect(matches[0].sessions[0].timeSignature).toBe('');

    // Explicit bare 'AM' / 'PM' / '13AM' must never fall back to parseTimeToSortSignature (9AM/5PM/1PM)
    const invalidExplicitTime = findEventMatches({
      campus: 'MNL',
      query: 'Christmas Service',
      date: '2026-12-25',
      runsheetChannels: [
        { id: 1, name: 'MNL Christmas Service // December 25, 2026 // 9AM' },
        { id: 2, name: 'MNL Christmas Service // December 25, 2026' },
      ],
      rockOccurrences: [
        { scheduleId: 960, name: 'MNL Christmas Service', date: '2026-12-25', time: 'AM' },
        { scheduleId: 961, name: 'MNL Christmas Service', date: '2026-12-25', time: '' },
        { scheduleId: 962, name: 'MNL Christmas Service', date: '2026-02-29', time: '9AM' },
      ],
    });
    const rockInvalidTime = invalidExplicitTime.find((m) => m.source === 'rock');
    expect(rockInvalidTime?.sessions).toEqual([
      expect.objectContaining({ scheduleId: 960, time: 'AM', timeSignature: '', hasRunsheet: false }),
      expect.objectContaining({ scheduleId: 961, time: '', timeSignature: '', hasRunsheet: false }),
    ]);

    // Multiple Rock groups ranked by score and venue backfilled from later session
    const multiRock = findEventMatches({
      campus: 'MNL',
      query: 'Christmas Service',
      date: '2026-12-25',
      runsheetChannels: [],
      rockOccurrences: [
        { scheduleId: 970, name: 'MNL Christmas 11AM', date: '2026-12-25' },
        { scheduleId: 971, name: 'MNL Christmas Service 11AM', date: '2026-12-25', venue: null },
        { scheduleId: 972, name: 'MNL Christmas Service 4PM', date: '2026-12-25', venue: 'Crowne' },
      ],
    });
    expect(multiRock.map((m) => m.normalizedTitle)).toEqual(['christmas service', 'christmas']);
    expect(multiRock[0].score).toBeGreaterThan(multiRock[1].score);
    expect(multiRock[0].venue).toBe('Crowne');
  });

  it('enforces BNE Rock session campus checks (including explicit campus vs name marker)', () => {
    const matches = findEventMatches({
      campus: 'BNE',
      query: 'Christmas',
      date: '2026-12-25',
      runsheetChannels,
      rockOccurrences,
    });
    expect(matches.map((m) => m.key)).toEqual([
      'runsheet:BNE:2026-12-25:christmas service',
      'rock:BNE:2026-12-25:christmas service',
    ]);
    // Excludes scheduleId 802 (name has BNE, but occ.campus is MNL); includes 801 and unmarked 805.
    expect(matches[1].sessions.map((s) => s.scheduleId)).toEqual([801, 805]);
  });

  it.each<[string, RunsheetCampusCode, string, string | undefined, string[]]>([
    [
      'MNL filters out BNE',
      'MNL',
      'Christmas',
      '2026-12-25',
      [
        'runsheet:MNL:2026-12-25:christmas service',
        'runsheet:MNL:2026-12-24:christmas eve',
        'runsheet:MNL:2027-01-10:christmas service',
        'rock:MNL:2026-12-25:christmas service',
      ],
    ],
    [
      'BNE returns only BNE',
      'BNE',
      'Christmas',
      '2026-12-25',
      ['runsheet:BNE:2026-12-25:christmas service', 'rock:BNE:2026-12-25:christmas service'],
    ],
    ['SEL returns empty when no SEL events exist', 'SEL', 'Christmas', '2026-12-25', []],
    ['unrelated query returns empty', 'MNL', 'Pentecost', '2026-12-25', []],
    ['empty query and no date returns empty', 'MNL', '   ', undefined, []],
  ])('%s', (_label, campus, query, date, expectedKeys) => {
    const matches = findEventMatches({
      campus,
      query,
      date,
      runsheetChannels,
      rockOccurrences,
    });
    expect(matches.map((m) => m.key)).toEqual(expectedKeys);
  });
});

describe('month/day event suffixes', () => {
  it('joins matching Rock sessions and keeps another date apart', () => {
    const matches = findEventMatches({ campus: 'MNL', query: 'Metrotent', date: '2027-01-03', runsheetChannels: [
      { id: 42, name: 'MNL Metrotent 01/03 // January 3, 2027 // 10AM' },
      { id: 43, name: 'MNL Metrotent 01/03 // January 3, 2027 // 4PM' },
    ], rockOccurrences: [
      { scheduleId: 1109, name: 'MNL Metrotent 10AM 01/03', date: '2027-01-03' },
      { scheduleId: 1110, name: 'MNL Metrotent 4PM 01/03', date: '2027-01-03' },
      { scheduleId: 1113, name: 'MNL Metrotent 10AM 01/24', date: '2027-01-03' },
    ] });
    const rock = matches.find(m => m.source === 'rock' && m.sessions.some(s => s.scheduleId === 1109));
    expect(rock?.sessions.map(s => [s.scheduleId, s.hasRunsheet, s.channelId])).toEqual([[1109, true, 42], [1110, true, 43]]);
    expect(matches.flatMap(m => m.sessions).find(s => s.scheduleId === 1113)).toBeUndefined();
  });
  it('finds dated and undated titles as duplicate sessions', () => {
    const existing = 'MNL Metrotent // January 3, 2027 // 10AM';
    expect(findDuplicateSession('MNL Metrotent 01/03 // January 3, 2027 // 10AM', existing)).toBe(existing);
  });
});

it('keeps undated normalization and identity keys stable for a month/day title', () => {
  expect(normalizeEventTitle('MNL Metrotent 01/03', 'MNL')).toBe('metrotent 01 03');
  expect(buildSuggestionDedupeKey('MNL', '2027-01-03', 'MNL Metrotent 01/03')).toBe('MNL|2027-01-03|metrotent 01 03');
  expect(eventSessionGuid({ campus: 'MNL', title: 'Metrotent 01/03', date: '2027-01-03', time: '10AM' })).toBe('d54df39c-a80e-8f84-a7ad-f1727aad9bb6');
});

it('never joins a Rock occurrence whose month/day conflicts with its date', () => {
  const matches = findEventMatches({ campus: 'MNL', query: 'Metrotent', date: '2027-01-03', runsheetChannels: [
    { id: 42, name: 'MNL Metrotent 10AM 01/24 // January 3, 2027 // 10AM' },
  ], rockOccurrences: [{ scheduleId: 1113, name: 'MNL Metrotent 10AM 01/24', date: '2027-01-03', time: '10AM' }] });
  expect(matches.flatMap(m => m.sessions).find(s => s.scheduleId === 1113)?.hasRunsheet).not.toBe(true);
});


it.each([['(2027-01-03)', '01/03'], ['01/03', '(2027-01-03)']])('joins both sessions with Rock %s and runsheets %s', (rockSuffix, sheetSuffix) => {
  const matches = findEventMatches({ campus: 'MNL', query: 'Metrotent', date: '2027-01-03', runsheetChannels: [
    { id: 42, name: `MNL Metrotent ${sheetSuffix} // January 3, 2027 // 10AM` },
    { id: 43, name: `MNL Metrotent ${sheetSuffix} // January 3, 2027 // 4PM` },
  ], rockOccurrences: [
    { scheduleId: 1109, name: `MNL Metrotent 10AM ${rockSuffix}`, date: '2027-01-03' },
    { scheduleId: 1110, name: `MNL Metrotent 4PM ${rockSuffix}`, date: '2027-01-03' },
  ] });
  const sessions = matches.filter(m => m.source === 'rock').flatMap(m => m.sessions);
  expect(sessions.map(s => [s.scheduleId, s.hasRunsheet, s.channelId])).toEqual([[1109, true, 42], [1110, true, 43]]);
  expect(matches.flatMap(m => m.sessions).every(s => s.hasRunsheet)).toBe(true);
});
