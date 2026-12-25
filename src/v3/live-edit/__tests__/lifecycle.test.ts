import { campusName, phaseWord, serviceSchedule, servicePhase, serviceWindow } from '../lifecycle';
import { finishEditingMessage } from '../finishMessage';

const DAY = '2026-12-13';
const at = (minutes: number, dateKey = DAY) => ({ dateKey, minutes });
const WINDOW = { start: 480, end: 646 }; // 8:00 AM to 10:46 AM

describe('servicePhase (SPEC 13.2, R1)', () => {
  it('is upcoming before the first activity starts, running until the planned end, then past', () => {
    expect(servicePhase(DAY, WINDOW, at(479.9))).toBe('upcoming');
    expect(servicePhase(DAY, WINDOW, at(480))).toBe('running');
    expect(servicePhase(DAY, WINDOW, at(645.9))).toBe('running');
    expect(servicePhase(DAY, WINDOW, at(646))).toBe('past');
  });

  it('reads other dates as past or upcoming whatever the time of day', () => {
    expect(servicePhase('2026-12-06', WINDOW, at(500))).toBe('past');
    expect(servicePhase('2026-12-20', WINDOW, at(500))).toBe('upcoming');
  });

  it('never runs a template or an empty runsheet', () => {
    expect(servicePhase(null, WINDOW, at(500))).toBe('template');
    expect(servicePhase(DAY, serviceWindow([], 540), at(540))).toBe('past');
    expect(servicePhase(DAY, serviceWindow([], 540), at(539))).toBe('upcoming');
  });

  it('takes the window from the first activity start to the last planned end', () => {
    const rows = [
      { plannedStartMinutes: 480, durationMinutes: 10 },
      { plannedStartMinutes: 490, durationMinutes: 156 },
    ];
    expect(serviceWindow(rows, 480)).toEqual({ start: 480, end: 646 });
  });

  it('ends at the last section set end, not the last row', () => {
    const rows = [
      { plannedStartMinutes: 480, durationMinutes: 0, section: { kind: 'end' as const, minutes: 75 } },
      { plannedStartMinutes: 480, durationMinutes: 10 },
    ];
    expect(serviceWindow(rows, 480)).toEqual({ start: 480, end: 555 });
  });

  it('marks Live and Ended as words, and nothing else', () => {
    expect(phaseWord('running')).toBe('Live');
    expect(phaseWord('past')).toBe('Ended');
    expect(phaseWord('upcoming')).toBeNull();
    expect(phaseWord('template')).toBeNull();
  });
});

describe('serviceSchedule', () => {
  it('reads date, time zone and campus from a runsheet name', () => {
    expect(serviceSchedule('BNE Sunday Service // December 13, 2026 // 9:30AM')).toEqual({
      dateKey: '2026-12-13',
      timeZone: 'Australia/Brisbane',
      campusName: 'Brisbane',
    });
    expect(campusName('Sunday Service // December 13, 2026 // 9AM')).toBe('Manila');
  });

  it('recognises a Global title: Manila clock, campus name "Global", flagged global', () => {
    expect(serviceSchedule('Global Prayer Night // January 20, 2027 // 6PM')).toEqual({
      dateKey: '2027-01-20',
      timeZone: 'Asia/Manila',
      campusName: 'Global',
      global: true,
    });
    // A title naming a campus stays that campus's runsheet.
    expect(serviceSchedule('MNL Global Night // January 20, 2027 // 6PM')).not.toHaveProperty('global');
  });

  it('treats a campus master template as a template with no date', () => {
    expect(serviceSchedule('MNL // Runsheet Master Template')).toEqual({ dateKey: null, timeZone: 'Asia/Manila', campusName: 'Manila', template: true });
  });
});

describe('finishEditingMessage (SPEC 13.4)', () => {
  it('says the changes are saved when nothing is pending', () => {
    expect(finishEditingMessage(undefined)).toBe('Editing is off. Your changes are saved.');
    expect(finishEditingMessage({ kind: 'saved' })).toBe('Editing is off. Your changes are saved.');
  });

  it('says how many changes are still saving, on this device or waiting for a decision', () => {
    expect(finishEditingMessage({ kind: 'saving', count: 1 })).toBe('Editing is off. 1 change is still saving.');
    expect(finishEditingMessage({ kind: 'offline', count: 3 })).toBe(
      'Editing is off. 3 changes are saved on this device and will sync when you reconnect.',
    );
    expect(finishEditingMessage({ kind: 'conflict', count: 2 })).toBe('Editing is off. 2 changes are waiting for your decision.');
    expect(finishEditingMessage({ kind: 'failed', count: 1 })).toBe('Editing is off. 1 change is not saved yet. Retry from the save status.');
  });
});
