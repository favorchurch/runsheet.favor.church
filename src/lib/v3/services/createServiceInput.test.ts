import { describe, expect, it } from '@jest/globals';
import { CREATE_MESSAGES, validateCreateService } from './createServiceInput';

const base = { campus: 'MNL', type: 'sunday', date: '2026-12-20' };
const newSchedule = { name: 'Carols', repeats: 'once' as const, startTime: '18:00', endTime: '19:00' };

describe('validateCreateService', () => {
  it('asks for a schedule, mentioning New schedule only when it is offered', () => {
    expect(validateCreateService(base, { mayAddSchedule: true })).toEqual({
      ok: false,
      errors: { schedule: 'Choose a schedule, or add a new one.' },
    });
    expect(validateCreateService(base, { mayAddSchedule: false })).toEqual({
      ok: false,
      errors: { schedule: 'Choose a schedule.' },
    });
  });

  it('refuses both an existing and a new schedule at once', () => {
    const result = validateCreateService({ ...base, scheduleId: 5, newSchedule }, { mayAddSchedule: true });
    expect(result).toEqual({ ok: false, errors: { schedule: CREATE_MESSAGES.scheduleWithAdd } });
  });

  it('passes the new schedule errors through under their fields', () => {
    const result = validateCreateService(
      { ...base, newSchedule: { name: '', repeats: 'weekly', startTime: '10:00', endTime: '09:00', days: [] } },
      { mayAddSchedule: true },
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        name: 'Enter a schedule name.',
        time: 'End time must be after start time.',
        days: 'Choose at least one day.',
      },
    });
  });

  it('checks campus, type, date and start', () => {
    const result = validateCreateService(
      { campus: 'XYZ', type: 'brunch', date: '20/12/2026', scheduleId: 1, templateId: 3, empty: true },
      { mayAddSchedule: false },
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        campus: CREATE_MESSAGES.campus,
        type: CREATE_MESSAGES.type,
        date: CREATE_MESSAGES.date,
        startFrom: CREATE_MESSAGES.startFrom,
      },
    });
  });

  it('returns the parsed request', () => {
    expect(validateCreateService({ ...base, scheduleId: 12, templateId: 9 }, { mayAddSchedule: false })).toEqual({
      ok: true,
      value: {
        campus: 'MNL',
        type: 'sunday',
        date: '2026-12-20',
        startFrom: { kind: 'template', templateId: 9 },
        schedule: { kind: 'existing', scheduleId: 12 },
      },
    });
    const fresh = validateCreateService({ ...base, empty: true, newSchedule }, { mayAddSchedule: true });
    expect(fresh).toEqual({
      ok: true,
      value: expect.objectContaining({
        startFrom: { kind: 'empty' },
        schedule: { kind: 'new', name: 'Carols', rule: { kind: 'once', date: '2026-12-20', startTime: '18:00', endTime: '19:00' } },
      }),
    });
  });

  it('rejects non-integer ids', () => {
    expect(validateCreateService({ ...base, scheduleId: 1.5 }, { mayAddSchedule: false }).ok).toBe(false);
    expect(validateCreateService({ ...base, scheduleId: 1, templateId: -2 }, { mayAddSchedule: false }).ok).toBe(false);
  });
});
