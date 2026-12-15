import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { describe, expect, it } from '@jest/globals';
import { scheduleRootsForCategory } from '@/lib/scheduleCategoryTree';
import { campusToday, CAMPUS_TIME_ZONES } from './campusTime';
import { newScheduleCategoryId, scheduleSearchRoot } from './scheduleCategory';

describe('newScheduleCategoryId', () => {
  it.each([
    ['MNL', 'sunday', 302],
    ['BNE', 'sunday', 303],
    ['SEL', 'sunday', 304],
    ['MNL', 'youth', 479],
    ['BNE', 'youth', 478],
    ['SEL', 'youth', 480],
    ['MNL', 'kids', 472],
    ['BNE', 'kids', 471],
    ['SEL', 'kids', 473],
    ['MNL', 'events', 305],
    ['BNE', 'events', 306],
    ['SEL', 'events', 307],
  ] as Array<[RunsheetCampusCode, ServiceType, number]>)('files a %s %s schedule in category %i', (campus, type, id) => {
    expect(newScheduleCategoryId(campus, type)).toBe(id);
    expect(scheduleSearchRoot(campus, type)).toBe(id);
  });

  it('matches the folder the legacy schedule search starts from', () => {
    const known = new Set([50, 171, 475, 470]);
    expect(scheduleRootsForCategory({ campus: 'BNE', categoryId: 50, knownScheduleCategoryIds: known })).toEqual([
      newScheduleCategoryId('BNE', 'sunday'),
    ]);
    expect(scheduleRootsForCategory({ campus: 'SEL', categoryId: 475, knownScheduleCategoryIds: known })).toEqual([
      newScheduleCategoryId('SEL', 'youth'),
    ]);
    expect(scheduleRootsForCategory({ campus: 'MNL', categoryId: 470, knownScheduleCategoryIds: known })).toEqual([
      newScheduleCategoryId('MNL', 'kids'),
    ]);
    expect(scheduleRootsForCategory({ campus: 'BNE', categoryId: 171, knownScheduleCategoryIds: known })).toEqual([
      newScheduleCategoryId('BNE', 'events'),
    ]);
  });

  it('never files a new Grow schedule; Grow is searched in Grow Courses, Manila only', () => {
    expect(newScheduleCategoryId('MNL', 'grow')).toBeNull();
    expect(scheduleSearchRoot('MNL', 'grow')).toBe(483);
    expect(scheduleSearchRoot('BNE', 'grow')).toBeNull();
  });
});

describe('campusToday', () => {
  it('uses each campus time zone', () => {
    expect(CAMPUS_TIME_ZONES).toEqual({ MNL: 'Asia/Manila', BNE: 'Australia/Brisbane', SEL: 'Asia/Seoul' });
    // 14:30 UTC on 12 Dec: 22:30 in Manila, 00:30 on the 13th in Brisbane, 23:30 in Seoul.
    const now = new Date('2026-12-12T14:30:00Z');
    expect(campusToday('MNL', now)).toBe('2026-12-12');
    expect(campusToday('BNE', now)).toBe('2026-12-13');
    expect(campusToday('SEL', now)).toBe('2026-12-12');
    expect(campusToday('SEL', new Date('2026-12-12T15:00:00Z'))).toBe('2026-12-13');
  });
});
