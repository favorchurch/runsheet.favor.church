import { describe, expect, it } from '@jest/globals';
import { buildServiceTitle, OTHER_CAMPUS_NAME, OTHER_TYPE_NAME } from './serviceTitle';
import { getRunsheetKind } from '@/lib/runsheetKind';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { channelRosterKey } from '@/lib/rosterAccess';

describe('buildServiceTitle', () => {
  it('keeps a campus-named schedule and takes the time from the occurrence', () => {
    expect(
      buildServiceTitle({ scheduleName: 'MNL Crowne 9AM', campus: 'MNL', type: 'sunday', date: '2026-12-20', timeLabel: '9AM' }),
    ).toEqual({ ok: true, title: 'MNL Crowne // December 20, 2026 // 9AM' });
  });

  it('prefixes the campus when the name has none', () => {
    const built = buildServiceTitle({
      scheduleName: 'Christmas Eve Candlelight Service',
      campus: 'BNE',
      type: 'events',
      date: '2026-12-24',
      timeLabel: '6PM',
    });
    expect(built).toEqual({ ok: true, title: 'BNE Christmas Eve Candlelight Service // December 24, 2026 // 6PM' });
  });

  it('refuses a name that names another campus', () => {
    expect(
      buildServiceTitle({ scheduleName: 'SEL Night', campus: 'MNL', type: 'events', date: '2026-12-24', timeLabel: '6PM' }),
    ).toEqual({ ok: false, error: OTHER_CAMPUS_NAME });
  });

  it('makes Kids titles read as Kids so Kids access applies', () => {
    const built = buildServiceTitle({ scheduleName: 'Shang', campus: 'MNL', type: 'kids', date: '2026-12-20', timeLabel: '9AM' });
    expect(built).toEqual({ ok: true, title: 'MNL Shang Kids // December 20, 2026 // 9AM' });
    if (built.ok) {
      expect(getRunsheetKind(built.title)).toBe('kids');
      expect(channelRosterKey(built.title)).toBe('kids:MNL:2026-12-20:09:00:00');
    }
  });

  it('makes Youth titles read as Youth', () => {
    const built = buildServiceTitle({ scheduleName: 'Friday Night', campus: 'SEL', type: 'youth', date: '2026-12-18', timeLabel: '7PM' });
    expect(built.ok && getRunsheetKind(built.title)).toBe('youth');
    expect(buildServiceTitle({ scheduleName: 'MNL FY', campus: 'MNL', type: 'youth', date: '2026-12-18', timeLabel: '7PM' })).toEqual({
      ok: true,
      title: 'MNL FY // December 18, 2026 // 7PM',
    });
  });

  it.each([
    ['sunday', 'Kids Christmas Special'],
    ['events', 'Youth Rally'],
    ['events', 'Grow Night'],
    ['youth', 'Kids Worship'],
  ] as Array<[ServiceType, string]>)('refuses a %s name "%s" whose title reads as another type', (type, scheduleName) => {
    expect(buildServiceTitle({ scheduleName, campus: 'MNL', type, date: '2026-12-24', timeLabel: '6PM' })).toEqual({
      ok: false,
      error: OTHER_TYPE_NAME,
    });
  });

  it('uses the Grow sync title format for Grow', () => {
    expect(
      buildServiceTitle({ scheduleName: 'Grow - Bible Essentials', campus: 'MNL', type: 'grow', date: '2026-12-19', timeLabel: '2PM' }),
    ).toEqual({ ok: true, title: 'MNL Grow - Bible Essentials // December 19, 2026 // 2PM' });
  });

  it('keeps "//" out of the name part', () => {
    const built = buildServiceTitle({ scheduleName: 'A // B', campus: 'MNL', type: 'events', date: '2026-12-24', timeLabel: '6PM' });
    expect(built.ok && built.title.split('//')).toHaveLength(3);
  });
});
