import { afterEach, describe, expect, it } from '@jest/globals';
import type { GridOccurrence } from '@/lib/v3/roster/leader/leaderTypes';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import { rsvpLinkEnabled, rsvpTeamUrl } from './flag';
import { clockTime, myRosterRsvpHref, runsheetRsvpHref, teamDayRsvpLink } from './rsvpLink';

const BASE = 'https://rsvp-preview.favor.church/team';
/** Sunday 13 December 2026, 10:00 in Manila, 12:00 in Brisbane. */
const NOW = new Date('2026-12-13T02:00:00Z');
const at = (now: Date) => ({ teamUrl: BASE, now });

describe('RSVP_LINK_ENABLED', () => {
  const before = process.env.RSVP_LINK_ENABLED;
  afterEach(() => {
    if (before === undefined) delete process.env.RSVP_LINK_ENABLED;
    else process.env.RSVP_LINK_ENABLED = before;
  });

  it('is on only for exactly "true"', () => {
    for (const [value, expected] of [['true', true], ['TRUE', false], ['True', false], ['1', false], [' true', false], ['false', false], ['', false]] as const) {
      process.env.RSVP_LINK_ENABLED = value;
      expect([value, rsvpLinkEnabled()]).toEqual([value, expected]);
    }
  });

  it('is off when missing', () => {
    delete process.env.RSVP_LINK_ENABLED;
    expect(rsvpLinkEnabled()).toBe(false);
  });
});

describe('the address the link opens', () => {
  const before = { flag: process.env.RSVP_LINK_ENABLED, env: process.env.VERCEL_ENV };
  const set = (key: 'RSVP_LINK_ENABLED' | 'VERCEL_ENV', value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  afterEach(() => {
    set('RSVP_LINK_ENABLED', before.flag);
    set('VERCEL_ENV', before.env);
  });

  it.each([
    ['production', 'https://rsvp.favor.church/team'],
    ['preview', 'https://rsvp-preview.favor.church/team'],
    [undefined, 'https://rsvp-preview.favor.church/team'],
    ['development', 'https://rsvp-preview.favor.church/team'],
    ['Production', 'https://rsvp-preview.favor.church/team'],
  ])('with VERCEL_ENV=%s is %s', (env, url) => {
    set('RSVP_LINK_ENABLED', 'true');
    set('VERCEL_ENV', env);
    expect(rsvpTeamUrl()).toBe(url);
  });

  it('is nothing with the flag off, production included', () => {
    set('RSVP_LINK_ENABLED', undefined);
    set('VERCEL_ENV', 'production');
    expect(rsvpTeamUrl()).toBeNull();
  });
});

describe('clockTime', () => {
  it('reads real clock times', () => {
    expect([clockTime('9AM'), clockTime('11:30AM'), clockTime('6PM'), clockTime('12AM'), clockTime('17:30')]).toEqual(['09:00', '11:30', '18:00', '00:00', '17:30']);
  });

  it('gives nothing for a bare AM or PM, or a value that is not a time', () => {
    for (const value of ['AM', 'PM', 'pm', '', 'Session A', '99AM', '9AM & 11AM', null, undefined]) expect([value, clockTime(value)]).toEqual([value, null]);
  });
});

describe('the service page link', () => {
  const href = (name: string, now = NOW) => runsheetRsvpHref(name, at(now));

  it('carries campus, date, time and type, and nothing else', () => {
    expect(href('MNL Crowne // December 13, 2026 // 9AM')).toBe(`${BASE}?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday`);
    expect(href('BNE Youth // December 18, 2026 // 7PM')).toBe(`${BASE}?campus=BNE&date=2026-12-18&time=19%3A00&type=youth`);
    expect(href('MNL Kids Church // December 13, 2026 // 9AM')).toContain('type=kids');
    expect(href('SEL Prayer Night // December 16, 2026 // 7PM')).toContain('campus=SEL&date=2026-12-16&time=19%3A00&type=other');
  });

  it('leaves the time out when the title has no real clock time', () => {
    expect(href('MNL Crowne // December 13, 2026 // AM')).toBe(`${BASE}?campus=MNL&date=2026-12-13&type=sunday`);
  });

  it('shows today and later on the runsheet campus clock, never earlier', () => {
    expect(href('MNL Crowne // December 12, 2026 // 9AM')).toBeNull();
    expect(href('MNL Crowne // December 13, 2026 // 9AM')).not.toBeNull();
    // 23:00 on the 13th in Manila is already the 14th in Brisbane.
    const late = new Date('2026-12-13T15:00:00Z');
    expect(href('MNL Crowne // December 13, 2026 // 9AM', late)).not.toBeNull();
    expect(href('BNE Sunday // December 13, 2026 // 9AM', late)).toBeNull();
  });

  it('has none for a Global runsheet, a template, an undated runsheet or no single campus', () => {
    for (const name of [
      'Global Prayer // December 20, 2026 // 6PM',
      'MNL // Runsheet Master Template',
      'MNL // Youth Night // Runsheet Master Template',
      // A template whose own name carries a date is still a template.
      'MNL // December 20, 2026 // Runsheet Master Template',
      'MNL Crowne // 9AM',
      'Sunday Service // December 20, 2026 // 9AM',
      'MNL BNE Joint // December 20, 2026 // 9AM',
    ]) expect([name, href(name)]).toEqual([name, null]);
  });
});

describe('the Team grid link', () => {
  const day = (date: string, startTime: string | null, service = 'Sunday AM') => ({ date, startTime, service }) as GridOccurrence;

  it('belongs to the first service day from today, with its time when that day has one service', () => {
    const link = teamDayRsvpLink([day('2026-12-20', '09:00'), day('2026-12-06', '09:00'), day('2026-12-27', '09:00')], 'MNL', at(NOW));
    expect(link).toEqual({ date: '2026-12-20', href: `${BASE}?campus=MNL&date=2026-12-20&time=09%3A00&type=sunday` });
    expect(teamDayRsvpLink([day('2026-12-13', '09:00')], 'MNL', at(NOW))?.date).toBe('2026-12-13');
  });

  it('carries the date without a time when the day has several services', () => {
    const link = teamDayRsvpLink([day('2026-12-20', '09:00'), day('2026-12-20', '11:30')], 'MNL', at(NOW));
    expect(link?.href).toBe(`${BASE}?campus=MNL&date=2026-12-20&type=sunday`);
  });

  it('leaves the type out when the day mixes types', () => {
    const link = teamDayRsvpLink([day('2026-12-20', '09:00'), day('2026-12-20', '09:00', 'Kids Church')], 'MNL', at(NOW));
    expect(link?.href).toBe(`${BASE}?campus=MNL&date=2026-12-20`);
  });

  it('reads today on the team campus clock', () => {
    const late = new Date('2026-12-13T15:00:00Z');
    const days = [day('2026-12-13', '09:00'), day('2026-12-20', '09:00')];
    expect(teamDayRsvpLink(days, 'MNL', at(late))?.date).toBe('2026-12-13');
    expect(teamDayRsvpLink(days, 'BNE', at(late))?.date).toBe('2026-12-20');
  });

  it('is nothing when no service day is left', () => {
    expect(teamDayRsvpLink([day('2026-12-06', '09:00')], 'MNL', at(NOW))).toBeNull();
    expect(teamDayRsvpLink([], 'MNL', at(NOW))).toBeNull();
  });
});

describe('the My roster link', () => {
  const mine = (over: Partial<MyAssignment> = {}) =>
    ({ date: '2026-12-13', startTime: '09:00', campus: 'MNL', service: 'Sunday Service', runsheet: null, ...over }) as MyAssignment;
  const service = `${BASE}?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday`;

  it('carries the service when exactly one of today\'s assignments is on screen', () => {
    expect(myRosterRsvpHref([mine(), mine({ date: '2026-12-20' })], 'MNL', at(NOW))).toBe(service);
  });

  it('carries only the campus with none or several today', () => {
    expect(myRosterRsvpHref([mine({ date: '2026-12-20' })], 'MNL', at(NOW))).toBe(`${BASE}?campus=MNL`);
    expect(myRosterRsvpHref([mine(), mine({ startTime: '11:30' })], 'BNE', at(NOW))).toBe(`${BASE}?campus=BNE`);
    expect(myRosterRsvpHref([], 'SEL', at(NOW))).toBe(`${BASE}?campus=SEL`);
  });

  it('names the assignment\'s own campus, and only the shown campus when it has none', () => {
    expect(myRosterRsvpHref([mine({ campus: 'BNE' })], 'MNL', at(NOW))).toContain('campus=BNE&date=2026-12-13');
    expect(myRosterRsvpHref([mine({ campus: null })], 'MNL', at(NOW))).toBe(`${BASE}?campus=MNL`);
  });

  it('takes the type from the matched runsheet, which tells Kids from the main service', () => {
    const kids = mine({ service: 'Champions 9AM', runsheet: { channelId: 2, title: 'MNL Kids Church // December 13, 2026 // 9AM' } });
    expect(myRosterRsvpHref([kids], 'MNL', at(NOW))).toContain('type=kids');
    expect(myRosterRsvpHref([mine({ service: 'Favor Youth Night' })], 'MNL', at(NOW))).toContain('type=youth');
  });

  it('sends no time when Rock has none', () => {
    expect(myRosterRsvpHref([mine({ startTime: null })], 'MNL', at(NOW))).toBe(`${BASE}?campus=MNL&date=2026-12-13&type=sunday`);
  });
});
