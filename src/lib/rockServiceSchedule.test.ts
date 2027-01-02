import { describe, expect, it } from '@jest/globals';
import { matchRockSchedule, parseChannelOccurrence } from './rockServiceSchedule';

const SERVICES = [
  { scheduleId: 27, name: 'MNL Crowne 10AM' },
  { scheduleId: 35, name: 'MNL Family Night' },
  { scheduleId: 491, name: 'MNL Podium 5:30PM' },
  { scheduleId: 565, name: 'MNL Crowne 3PM' },
  { scheduleId: 666, name: 'MNL Filoil 3PM' },
];

describe('parseChannelOccurrence', () => {
  it('splits a channel name into date, prefix and time signature', () => {
    expect(parseChannelOccurrence('MNL Crowne // September 27, 2026 // 3PM')).toEqual({
      isoDate: '2026-09-27',
      prefix: 'MNL Crowne',
      timeSignature: '15:00:00',
    });
  });

  it('returns null for a non-MNL channel', () => {
    expect(parseChannelOccurrence('BNE Service // September 27, 2026 // 10AM')).toBeNull();
  });

  it('returns null when the date cannot be parsed', () => {
    expect(parseChannelOccurrence('MNL Crowne // sometime // 3PM')).toBeNull();
  });
});

describe('matchRockSchedule', () => {
  it('matches on venue prefix plus time signature', () => {
    expect(matchRockSchedule('MNL Crowne // September 27, 2026 // 3PM', SERVICES)).toEqual({
      scheduleId: 565,
      isoDate: '2026-09-27',
    });
  });

  it('tolerates a different but equivalent time spelling', () => {
    expect(matchRockSchedule('MNL Podium // September 27, 2026 // 5:30 PM', SERVICES)?.scheduleId).toBe(491);
  });

  it('matches a time-less schedule by full prefix', () => {
    expect(matchRockSchedule('MNL Family Night // September 30, 2026 // 7PM', SERVICES)).toEqual({
      scheduleId: 35,
      isoDate: '2026-09-30',
    });
  });

  it('returns null when nothing matches', () => {
    expect(matchRockSchedule('MNL Shang // September 27, 2026 // 3PM', SERVICES)).toBeNull();
  });

  it('returns null when two schedules match ambiguously', () => {
    const ambiguous = [
      { scheduleId: 1, name: 'MNL Crowne 3PM' },
      { scheduleId: 2, name: 'MNL Crowne 3:00PM' },
    ];
    expect(matchRockSchedule('MNL Crowne // September 27, 2026 // 3PM', ambiguous)).toBeNull();
  });

  it('returns null for a non-MNL channel even when a name would match', () => {
    expect(matchRockSchedule('BNE Crowne // September 27, 2026 // 3PM', SERVICES)).toBeNull();
  });
});

describe('matchRockSchedule schedule-name parsing', () => {
  const CHANNEL = 'MNL Crowne // September 27, 2026 // 3PM';
  const only = (name: string) => matchRockSchedule(CHANNEL, [{ scheduleId: 1, name }])?.scheduleId ?? null;

  it.each(['MNL Crowne - 3PM', 'MNL Crowne | 3PM', 'MNL Crowne 3 PM', 'mnl crowne 3:00pm', '  MNL Crowne 3PM  '])(
    'reads %p as the 3PM Crowne service',
    (name) => {
      expect(only(name)).toBe(1);
    },
  );

  it('requires the time to end the schedule name', () => {
    expect(only('MNL Crowne 3PM Overflow')).toBeNull();
  });

  it('requires a separator before the time', () => {
    expect(only('MNL Crowne3PM')).toBeNull();
  });

  it('reads two-digit hours', () => {
    expect(
      matchRockSchedule('MNL Podium // September 27, 2026 // 11:30AM', [{ scheduleId: 7, name: 'MNL Podium 11:30AM' }])
        ?.scheduleId,
    ).toBe(7);
  });

  it('does not match a different time at the same venue', () => {
    expect(only('MNL Crowne 10AM')).toBeNull();
  });
});

describe('matchRockSchedule channel normalisation', () => {
  it('ignores case and punctuation in the venue prefix', () => {
    expect(matchRockSchedule('mnl-crowne // September 27, 2026 // 3PM', SERVICES)?.scheduleId).toBe(565);
  });

  it('collapses runs of punctuation and ignores trailing punctuation in the venue prefix', () => {
    expect(matchRockSchedule('MNL -- Crowne! // September 27, 2026 // 3PM', SERVICES)?.scheduleId).toBe(565);
  });

  it('zero-pads the occurrence month and day', () => {
    expect(matchRockSchedule('MNL Crowne // January 4, 2026 // 3PM', SERVICES)?.isoDate).toBe('2026-01-04');
  });

  it('matches a time-less channel only to a time-less schedule with the same name', () => {
    expect(matchRockSchedule('MNL Family Night // September 30, 2026', SERVICES)?.scheduleId).toBe(35);
    expect(matchRockSchedule('MNL Crowne // September 30, 2026', SERVICES)).toBeNull();
  });
});

describe('matchRockSchedule dated one-off services', () => {
  const DATED = [
    { scheduleId: 637, name: 'MNL Metrotent 10AM (2026-12-06)' },
    { scheduleId: 638, name: 'MNL Metrotent 4PM (2026-12-06)' },
    { scheduleId: 864, name: 'MNL Podium 9AM (2026-11-29)' },
    { scheduleId: 493, name: 'MNL Podium 9AM' },
  ];

  it('matches the live 2026-12-06 Metrotent runsheet titles to their dated schedules', () => {
    expect(matchRockSchedule('MNL Metrotent (2026-12-06) // December 6, 2026 // 10AM', DATED)).toEqual({
      scheduleId: 637,
      isoDate: '2026-12-06',
    });
    expect(matchRockSchedule('MNL Metrotent (2026-12-06) // December 6, 2026 // 4PM', DATED)?.scheduleId).toBe(638);
  });

  it('also matches a dated schedule when the title leaves the date out', () => {
    expect(matchRockSchedule('MNL Metrotent // December 6, 2026 // 10AM', DATED)?.scheduleId).toBe(637);
  });

  it('never matches a dated schedule on another date', () => {
    expect(matchRockSchedule('MNL Metrotent // December 13, 2026 // 10AM', DATED)).toBeNull();
    expect(matchRockSchedule('MNL Podium // December 6, 2026 // 9AM', DATED)?.scheduleId).toBe(493);
  });

  it('returns null when the title date disagrees with the title own date', () => {
    expect(matchRockSchedule('MNL Metrotent (2026-12-13) // December 6, 2026 // 10AM', DATED)).toBeNull();
  });

  it('matches a dated time-less schedule by its base name', () => {
    const services = [{ scheduleId: 9, name: 'MNL Family Night (2026-12-09)' }];
    expect(matchRockSchedule('MNL Family Night // December 9, 2026 // 7PM', services)?.scheduleId).toBe(9);
  });
});

describe('month/day schedule suffixes', () => {
  const services = [
    { scheduleId: 1109, name: 'MNL Metrotent 10AM 01/03' },
    { scheduleId: 1110, name: 'MNL Metrotent 4PM 01/03' },
    { scheduleId: 1113, name: 'MNL Metrotent 10AM 01/24' },
    { scheduleId: 1114, name: 'MNL Metrotent 4PM 01/24' },
    { scheduleId: 1111, name: 'MNL Metrotent 10AM - Kids (2027-01-03)' },
    { scheduleId: 1112, name: 'MNL Metrotent 4PM - Kids (2027-01-03)' },
  ];
  it.each([[3, '10AM', 1109], [3, '4PM', 1110], [24, '10AM', 1113], [24, '4PM', 1114]])('matches January %i at %s', (day, time, id) => {
    const dd = String(day).padStart(2, '0');
    expect(matchRockSchedule(`MNL Metrotent 01/${dd} // January ${day}, 2027 // ${time}`, services)).toEqual({ scheduleId: id, isoDate: `2027-01-${dd}` });
  });
  it.each(['', ' 01/03', ' (2027-01-03)'])('pairs title suffix %p with either schedule form', suffix => {
    for (const ending of [' 1/3', ' (2027-01-03)']) {
      expect(matchRockSchedule(`MNL Metrotent${suffix} // January 3, 2027 // 10AM`, [{ scheduleId: 1, name: `MNL Metrotent 10AM${ending}` }])?.scheduleId).toBe(1);
    }
  });
  it('rejects mismatched dates and ambiguous schedules', () => {
    const channel = 'MNL Metrotent // January 3, 2027 // 10AM';
    expect(matchRockSchedule('MNL Metrotent 01/24 // January 3, 2027 // 10AM', services)).toBeNull();
    expect(matchRockSchedule(channel, [services[2]])).toBeNull();
    for (const other of ['MNL Metrotent 10AM 01/03', 'MNL Metrotent 10AM (2027-01-03)', 'MNL Metrotent 10AM']) {
      expect(matchRockSchedule(channel, [services[0], { scheduleId: 99, name: other }])).toBeNull();
    }
    expect(matchRockSchedule('MNL Family Night // January 3, 2027', [{ scheduleId: 1, name: 'MNL Family Night 01/24' }])).toBeNull();
    expect(matchRockSchedule('MNL Family Night // January 3, 2027', [{ scheduleId: 1, name: 'MNL Family Night 01/03' }])?.scheduleId).toBe(1);
  });
});


it.each([['(2027-01-03)', '01/03'], ['01/03', '(2027-01-03)']])('matches both Metrotent slots with Rock %s and runsheets %s', (rockSuffix, sheetSuffix) => {
  const schedules = [{ scheduleId: 1109, name: `MNL Metrotent 10AM ${rockSuffix}` }, { scheduleId: 1110, name: `MNL Metrotent 4PM ${rockSuffix}` }];
  expect(matchRockSchedule(`MNL Metrotent ${sheetSuffix} // January 3, 2027 // 10AM`, schedules)).toEqual({ scheduleId: 1109, isoDate: '2027-01-03' });
  expect(matchRockSchedule(`MNL Metrotent ${sheetSuffix} // January 3, 2027 // 4PM`, schedules)).toEqual({ scheduleId: 1110, isoDate: '2027-01-03' });
});
