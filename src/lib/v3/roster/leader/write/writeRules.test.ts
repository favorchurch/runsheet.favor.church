import { describe, expect, it } from '@jest/globals';
import { CLIENT_REQUEST_ID, isLive, isPastDate, moveProgress, requestFingerprint, standingOf, type AttendanceLite } from '@/lib/v3/roster/leader/write/writeRules';

const row = (attendanceId: number, aliasId: number, status: AttendanceLite['status']): AttendanceLite => ({ attendanceId, occurrenceId: 1, aliasId, status });

describe('CLIENT_REQUEST_ID', () => {
  it('takes URL-safe tokens of 8 to 100 characters', () => {
    for (const ok of ['0b9f7a52-6f0e-4d0a-9b53-2f1a7c3e8d11', 'req_1734.5:abc', 'a'.repeat(8), 'a'.repeat(100)]) expect(CLIENT_REQUEST_ID.test(ok)).toBe(true);
    for (const bad of ['', 'short', 'a'.repeat(101), 'has space here', 'semi;colon-id', 'line\nbreak-id', 'ünïcode-identifier']) expect(CLIENT_REQUEST_ID.test(bad)).toBe(false);
  });
});

describe('requestFingerprint', () => {
  it('is the same whatever order the fields come in, and tells a different change apart', () => {
    expect(requestFingerprint({ a: 1, b: 'x', c: true })).toBe(requestFingerprint({ c: true, b: 'x', a: 1 }));
    expect(requestFingerprint({ a: 1, b: 'x' })).not.toBe(requestFingerprint({ a: 2, b: 'x' }));
    expect(requestFingerprint({ a: 1, override: false })).not.toBe(requestFingerprint({ a: 1, override: true }));
    expect(requestFingerprint({ a: 1, b: undefined })).toBe(requestFingerprint({ a: 1, b: undefined }));
  });
});

describe('isPastDate', () => {
  it('counts only days before today', () => {
    expect(isPastDate('2026-12-05', '2026-12-06')).toBe(true);
    expect(isPastDate('2026-12-06', '2026-12-06')).toBe(false);
    expect(isPastDate('2026-12-07', '2026-12-06')).toBe(false);
  });
});

describe('standingOf', () => {
  const aliases = new Set([10, 11]);
  it('is null when the person holds nothing, or only removed rows', () => {
    expect(standingOf([], aliases)).toBeNull();
    expect(standingOf([row(1, 10, null), row(2, 99, 'confirmed')], aliases)).toBeNull();
  });
  it('reads over every alias and ignores other people', () => {
    expect(standingOf([row(1, 99, 'confirmed'), row(2, 11, 'needs-response')], aliases)).toEqual({ attendanceId: 2, status: 'needs-response' });
  });
  it('lets a live row beat a declined one, then the newest row win', () => {
    expect(standingOf([row(5, 10, 'declined'), row(3, 10, 'needs-response')], aliases)).toEqual({ attendanceId: 3, status: 'needs-response' });
    expect(standingOf([row(3, 10, 'needs-response'), row(7, 11, 'needs-response')], aliases)).toEqual({ attendanceId: 7, status: 'needs-response' });
    expect(standingOf([row(3, 10, 'declined'), row(2, 10, 'declined')], aliases)).toEqual({ attendanceId: 3, status: 'declined' });
  });
});

describe('isLive', () => {
  it('is pending or accepted', () => {
    expect([isLive('needs-response'), isLive('confirmed'), isLive('declined'), isLive(null)]).toEqual([true, true, false, false]);
  });
});

describe('moveProgress', () => {
  it('reads each half from its read-back', () => {
    expect(moveProgress({ attendanceId: 9, status: 'needs-response' }, row(1, 10, null))).toEqual({ added: true, originalRemoved: true, addedAttendanceId: 9 });
    expect(moveProgress({ attendanceId: 9, status: 'needs-response' }, row(1, 10, 'confirmed'))).toEqual({ added: true, originalRemoved: false, addedAttendanceId: 9 });
    expect(moveProgress(null, row(1, 10, 'confirmed'))).toEqual({ added: false, originalRemoved: false, addedAttendanceId: null });
    expect(moveProgress({ attendanceId: 9, status: 'declined' }, row(1, 10, 'confirmed'))).toEqual({ added: false, originalRemoved: false, addedAttendanceId: 9 });
  });
  it('is unknown, not false, for a read that failed, and a missing original row is removed', () => {
    expect(moveProgress(undefined, undefined)).toEqual({ added: null, originalRemoved: null, addedAttendanceId: null });
    expect(moveProgress({ attendanceId: 9, status: 'confirmed' }, null)).toEqual({ added: true, originalRemoved: true, addedAttendanceId: 9 });
  });
});
