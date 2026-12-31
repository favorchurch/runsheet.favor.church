import {
  buildCreateInput,
  dateTileParts,
  filterGroups,
  firstErrorField,
  formatClock,
  formatDayMonth,
  formatEndTimes,
  nextDatesPreview,
  primaryLabel,
  scheduleChoiceLabel,
  serviceRowMeta,
  serviceRowTitle,
  validateNewService,
  type NewServiceForm,
} from '../model';
import { FIXTURE_GROUPS } from '../fixtures/data';

const FORM: NewServiceForm = {
  startFrom: 't:901',
  campus: 'MNL',
  type: 'sunday',
  date: '2026-12-20',
  schedule: '',
  name: '',
  repeats: 'once',
  startTime: '',
  endTime: '',
  days: [],
  lastDate: '',
};

const names = (groups: ReturnType<typeof filterGroups>) => groups.map((g) => [g.key, g.services.map((s) => s.id)]);

describe('filterGroups', () => {
  it('lists one campus, keeping group order and Archived for the filter line to choose', () => {
    expect(names(filterGroups(FIXTURE_GROUPS, null)).map(([k]) => k)).toEqual(['today', 'week', 'later', 'archived']);
    expect(filterGroups(FIXTURE_GROUPS, 'BNE')).toEqual([]);
    expect(filterGroups(FIXTURE_GROUPS, 'MNL')).toEqual(FIXTURE_GROUPS);
  });

  it('keeps a runsheet whose title names no campus under every campus', () => {
    const [first, ...rest] = FIXTURE_GROUPS;
    const unnamed = { ...first.services[0], id: 999, campus: null };
    const groups = [{ ...first, services: [...first.services, unnamed] }, ...rest];
    expect(filterGroups(groups, 'MNL').flatMap((g) => g.services.map((s) => s.id))).toContain(999);
    expect(names(filterGroups(groups, 'BNE'))).toEqual([['today', [999]]]);
  });
});

describe('row text', () => {
  it('formats Rock time slots as clock times', () => {
    expect(formatClock('9AM')).toBe('9AM');
    expect(formatClock('6:30pm')).toBe('6:30PM');
    expect(formatClock('')).toBe('');
    expect(formatClock('Evening')).toBe('Evening');
  });

  it('titles a row by name and time, or the name alone when there is no time', () => {
    expect(serviceRowTitle({ name: 'Sunday Service', time: '11AM', title: 'x' })).toBe('Sunday Service · 11AM');
    expect(serviceRowTitle({ name: '', time: '', title: 'MNL Crowne' })).toBe('MNL Crowne');
  });

  it('formats end times in meta lines in short form and leaves rows without one unchanged (S3)', () => {
    expect(formatEndTimes('Main Auditorium · 13 activities, ends 11:46 AM')).toBe('Main Auditorium · 13 activities, ends 11:46AM');
    expect(formatEndTimes('Midweek · 9 activities, ends 1:00 PM')).toBe('Midweek · 9 activities, ends 1PM');
    expect(formatEndTimes('11 activities, ends 12:15 AM')).toBe('11 activities, ends 12:15AM');
    expect(formatEndTimes('Level 2 Hall · From template, not edited yet')).toBe('Level 2 Hall · From template, not edited yet');
    expect(serviceRowMeta({ ...FIXTURE_GROUPS[0].services[0], meta: 'Sunday · 13 activities, ends 1:00 PM' })).toBe('Sunday · 13 activities, ends 1PM');
  });

  it('falls back to campus and type for the meta line', () => {
    const row = { ...FIXTURE_GROUPS[1].services[0], meta: undefined };
    expect(serviceRowMeta(row)).toBe('Manila · Youth');
  });

  it('builds date tiles, with Today for the Today group', () => {
    expect(dateTileParts('2026-12-13', true)).toEqual({ weekday: 'Today', day: 13, month: 'Dec', label: 'Today, Sunday 13 December' });
    expect(dateTileParts('2026-12-18', false)).toMatchObject({ weekday: 'Fri', day: 18, label: 'Friday 18 December' });
    expect(dateTileParts(null, false)).toBeNull();
    expect(dateTileParts('2026-02-30', false)).toBeNull();
  });

  it('adds the year only for another year', () => {
    expect(formatDayMonth('2026-12-02', 2026)).toBe('2 Dec');
    expect(formatDayMonth('2025-12-02', 2026)).toBe('2 Dec 2025');
  });

  it('labels a schedule choice with its start unless the name says it', () => {
    expect(scheduleChoiceLabel({ name: 'Sunday Service', time: '9AM' })).toBe('Sunday Service · 9AM');
    expect(scheduleChoiceLabel({ name: 'MNL Sunday 9AM', time: '9AM' })).toBe('MNL Sunday 9AM');
    expect(scheduleChoiceLabel({ name: 'Prayer', time: '' })).toBe('Prayer');
  });
});

describe('New service form', () => {
  it('sends an existing schedule and the chosen template', () => {
    expect(buildCreateInput({ ...FORM, schedule: 's:502' })).toEqual({
      campus: 'MNL',
      type: 'sunday',
      date: '2026-12-20',
      templateId: 901,
      scheduleId: 502,
    });
  });

  it('sends an empty runsheet and a weekly new schedule', () => {
    const input = buildCreateInput({
      ...FORM,
      startFrom: 'empty',
      schedule: 'new',
      name: 'Youth Midweek',
      repeats: 'weekly',
      startTime: '19:00',
      endTime: '21:00',
      days: ['WE'],
      lastDate: '2027-01-27',
    });
    expect(input).toEqual({
      campus: 'MNL',
      type: 'sunday',
      date: '2026-12-20',
      empty: true,
      newSchedule: {
        name: 'Youth Midweek',
        repeats: 'weekly',
        startTime: '19:00',
        endTime: '21:00',
        days: ['WE'],
        lastDate: '2027-01-27',
      },
    });
  });

  it('drops weekly-only entries from a one-time schedule', () => {
    const input = buildCreateInput({ ...FORM, schedule: 'new', name: 'X', days: ['MO'], lastDate: '2027-01-01', startTime: '09:00', endTime: '10:00' });
    expect(input.newSchedule).toMatchObject({ repeats: 'once', days: [], lastDate: null });
  });

  it('uses the createService messages under the same fields', () => {
    expect(validateNewService(FORM, true)).toEqual({ schedule: 'Choose a schedule, or add a new one.' });
    expect(validateNewService(FORM, false)).toEqual({ schedule: 'Choose a schedule.' });
    const errors = validateNewService(
      { ...FORM, schedule: 'new', repeats: 'weekly', name: ' ', startTime: '19:00', endTime: '18:00' },
      true,
    );
    expect(errors).toEqual({
      name: 'Enter a schedule name.',
      time: 'End time must be after start time.',
      days: 'Choose at least one day.',
    });
    expect(firstErrorField(errors)).toBe('name');
    expect(validateNewService({ ...FORM, schedule: 's:501' }, true)).toEqual({});
  });

  it('previews the next dates for one time and weekly', () => {
    expect(nextDatesPreview({ ...FORM, date: '2026-12-31', schedule: 'new' })).toEqual(['Thu 31 Dec']);
    expect(nextDatesPreview({ ...FORM, date: '2026-12-16', repeats: 'weekly', days: ['WE'] })).toEqual([
      'Wed 16 Dec',
      'Wed 23 Dec',
      'Wed 30 Dec',
      'Wed 6 Jan',
    ]);
    expect(nextDatesPreview({ ...FORM, date: '2026-12-16', repeats: 'weekly', days: ['WE'], lastDate: '2026-12-23' })).toEqual([
      'Wed 16 Dec',
      'Wed 23 Dec',
    ]);
    expect(nextDatesPreview({ ...FORM, repeats: 'weekly', days: [] })).toEqual([]);
    expect(nextDatesPreview({ ...FORM, date: '' })).toEqual([]);
  });

  it('labels the primary button by schedule choice', () => {
    expect(primaryLabel({ schedule: '' })).toBe('Create runsheet');
    expect(primaryLabel({ schedule: 's:1' })).toBe('Create runsheet');
    expect(primaryLabel({ schedule: 'new' })).toBe('Create schedule and runsheet');
  });
});
