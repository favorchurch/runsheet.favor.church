import { describe, expect, it } from '@jest/globals';
import {
  convertManilaTimeToZone,
  formatAllCampusTimes,
  formatFavorTime,
  formatFavorTimeString,
  formatGlobalEventTimeForCampus,
  isValidIsoDate,
  manilaInstant,
} from '@/lib/v3/global/time';

describe('Global time helpers — Favor format and IANA timezone conversion', () => {
  it('converts a Manila 18:00 event to 6PM MNL, 8PM BNE, and 7PM SEL', () => {
    const all = formatAllCampusTimes('2026-12-20', '18:00');
    expect(all).not.toBeNull();
    expect(all?.MNL).toMatchObject({ date: '2026-12-20', time: '6PM', label: '6PM MNL', dayShift: 0 });
    expect(all?.BNE).toMatchObject({ date: '2026-12-20', time: '8PM', label: '8PM BNE', dayShift: 0 });
    expect(all?.SEL).toMatchObject({ date: '2026-12-20', time: '7PM', label: '7PM SEL', dayShift: 0 });
  });

  it('preserves non-zero minutes without a space before AM/PM', () => {
    expect(formatGlobalEventTimeForCampus('2026-12-20', '18:30', 'MNL')?.label).toBe('6:30PM MNL');
    expect(formatGlobalEventTimeForCampus('2026-12-20', '18:30', 'BNE')?.label).toBe('8:30PM BNE');
    expect(formatGlobalEventTimeForCampus('2026-12-20', '18:30', 'SEL')?.label).toBe('7:30PM SEL');
    expect(formatGlobalEventTimeForCampus('2026-12-20', '09:05', 'MNL')?.label).toBe('9:05AM MNL');
  });

  it('Favor format never prints ":00" or a space before AM/PM across all 24 hours', () => {
    for (let h = 0; h < 24; h++) {
      const onHour = formatFavorTime(h, 0);
      expect(onHour).not.toContain(':00');
      expect(onHour).not.toMatch(/\s(?:AM|PM)$/);
      expect(onHour).toMatch(/^(?:[1-9]|1[0-2])(?:AM|PM)$/);

      const halfPast = formatFavorTime(h, 30);
      expect(halfPast).not.toMatch(/\s(?:AM|PM)$/);
      expect(halfPast).toMatch(/^(?:[1-9]|1[0-2]):30(?:AM|PM)$/);
    }
    expect(formatFavorTime(0, 0)).toBe('12AM');
    expect(formatFavorTime(12, 0)).toBe('12PM');
    expect(formatFavorTimeString('6:00 PM')).toBe('6PM');
    expect(formatFavorTimeString('06:30 AM')).toBe('6:30AM');
    expect(formatFavorTimeString('18:00:00')).toBe('6PM');
  });

  it('tracks next-day rollover when Manila late evening crosses midnight in BNE/SEL', () => {
    const bne = formatGlobalEventTimeForCampus('2026-12-20', '23:00', 'BNE');
    expect(bne).toMatchObject({ date: '2026-12-21', time: '1AM', label: '1AM BNE', dayShift: 1 });

    const sel = formatGlobalEventTimeForCampus('2026-12-20', '23:00', 'SEL');
    expect(sel).toMatchObject({ date: '2026-12-21', time: '12AM', label: '12AM SEL', dayShift: 1 });
  });

  it('supports arbitrary viewer IANA timezones and rejects invalid inputs', () => {
    const utc = convertManilaTimeToZone('2026-12-20', '18:00', 'UTC');
    expect(utc).toMatchObject({ date: '2026-12-20', time: '10AM', time24: '10:00', dayShift: 0 });

    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(manilaInstant('2026-02-30', '18:00')).toBeNull();
    expect(manilaInstant('2026-12-20', '25:00')).toBeNull();
    expect(convertManilaTimeToZone('2026-12-20', '18:00', 'Invalid/Zone')).toBeNull();
    expect(formatFavorTimeString('25:99 PM')).toBeNull();
    expect(formatFavorTimeString('9:60AM')).toBeNull();
    expect(formatFavorTimeString('13AM')).toBeNull();
    expect(formatFavorTimeString('0PM')).toBeNull();
    expect(formatFavorTimeString('AM')).toBeNull();
    expect(formatFavorTimeString('9:00:99 AM')).toBeNull();
  });
});
