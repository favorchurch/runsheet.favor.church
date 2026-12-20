import { describe, expect, it } from '@jest/globals';
import { REASON_INVALID, REASON_ONLY_DECLINE, REASON_REQUIRED_MESSAGE } from '@/v3/roster/responseMessages';
import {
  addIsoDays,
  assignmentSlotKey,
  assignmentStatus,
  campusToday,
  canRespond,
  channelSlotKey,
  clockTime,
  declineReasonError,
  declineReasonsFor,
  expectedStatus,
  icalEndTime,
  isoDatePart,
  parseIdList,
  pickRunsheet,
  rangeError,
  rsvpCode,
} from './rosterModel';

const REASONS = [
  { id: 728, label: 'Family Emergency' },
  { id: 729, label: 'Have to Work' },
];

describe('assignmentStatus', () => {
  it('reads Rock RSVP: Yes confirmed, No declined, Unknown and Maybe need a response', () => {
    expect(assignmentStatus({ RSVP: 1, RequestedToAttend: true })).toBe('confirmed');
    expect(assignmentStatus({ RSVP: 0, RequestedToAttend: true })).toBe('declined');
    expect(assignmentStatus({ RSVP: 3, RequestedToAttend: true })).toBe('needs-response');
    expect(assignmentStatus({ RSVP: 2, ScheduledToAttend: true })).toBe('needs-response');
  });

  it('accepts RSVP names and numeric strings', () => {
    expect(rsvpCode('Yes')).toBe(1);
    expect(rsvpCode('no')).toBe(0);
    expect(rsvpCode('3')).toBe(3);
    expect(rsvpCode('bogus')).toBeNull();
    expect(assignmentStatus({ RSVP: 'No', RequestedToAttend: true })).toBe('declined');
  });

  it('reads a decline as declined even after Rock clears both flags', () => {
    expect(assignmentStatus({ RSVP: 0, RequestedToAttend: false, ScheduledToAttend: false })).toBe('declined');
  });

  it('drops rows Rock has unscheduled (both flags false)', () => {
    expect(assignmentStatus({ RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false })).toBeNull();
    expect(assignmentStatus({ RSVP: 1 })).toBeNull();
  });
});

describe('responses', () => {
  it('maps accept, decline and cancel to the statuses Rock must show', () => {
    expect(expectedStatus('accept')).toBe('confirmed');
    expect(expectedStatus('decline')).toBe('declined');
    expect(expectedStatus('cancel')).toBe('declined');
  });

  it('allows "Accept instead" from declined and "I can no longer serve" only from confirmed', () => {
    expect(canRespond('accept', 'declined')).toBe(true);
    expect(canRespond('accept', 'needs-response')).toBe(true);
    expect(canRespond('accept', 'confirmed')).toBe(false);
    expect(canRespond('decline', 'needs-response')).toBe(true);
    expect(canRespond('decline', 'confirmed')).toBe(false);
    expect(canRespond('cancel', 'confirmed')).toBe(true);
    expect(canRespond('cancel', 'needs-response')).toBe(false);
  });
});

describe('declineReasonError', () => {
  it('requires a reason when the team asks for one', () => {
    expect(declineReasonError({ response: 'decline', requiresReason: true, reasonValueId: null, options: REASONS })).toBe(REASON_REQUIRED_MESSAGE);
    expect(declineReasonError({ response: 'cancel', requiresReason: true, reasonValueId: undefined, options: REASONS })).toBe(REASON_REQUIRED_MESSAGE);
  });

  it('accepts a listed reason, or no reason when none is required', () => {
    expect(declineReasonError({ response: 'decline', requiresReason: true, reasonValueId: 729, options: REASONS })).toBeNull();
    expect(declineReasonError({ response: 'decline', requiresReason: false, reasonValueId: null, options: REASONS })).toBeNull();
  });

  it('rejects an unlisted reason and a reason sent with accept', () => {
    expect(declineReasonError({ response: 'decline', requiresReason: false, reasonValueId: 9999, options: REASONS })).toBe(REASON_INVALID);
    expect(declineReasonError({ response: 'accept', requiresReason: true, reasonValueId: 728, options: REASONS })).toBe(REASON_ONLY_DECLINE);
  });

  it('narrows reasons to the occurrence list when Rock sets one', () => {
    expect(parseIdList('729, x,0,728')).toEqual([729, 728]);
    expect(parseIdList(null)).toEqual([]);
    expect(declineReasonsFor(REASONS, [729])).toEqual([REASONS[1]]);
    expect(declineReasonsFor(REASONS, [])).toEqual(REASONS);
  });
});

describe('campus-local dates and times', () => {
  it('keeps Rock times as written, with no Date conversion', () => {
    expect(clockTime('09:00:00')).toBe('09:00');
    expect(clockTime('bad')).toBeNull();
    expect(icalEndTime('BEGIN:VEVENT\r\nDTEND:20260816T133000\r\nDTSTART:20260816T113000')).toBe('13:30');
    expect(icalEndTime('DTSTART:20260816T113000')).toBeNull();
    expect(isoDatePart('2026-12-20T00:00:00+08:00')).toBe('2026-12-20');
    expect(isoDatePart('2026-12-20T23:30:00')).toBe('2026-12-20');
  });

  it("reads today on each campus's own clock", () => {
    // 2026-12-13 15:30 UTC is 23:30 on the 13th in Manila and already the 14th in Brisbane and Seoul.
    const now = new Date('2026-12-13T15:30:00Z');
    expect(campusToday('MNL', now)).toBe('2026-12-13');
    expect(campusToday('BNE', now)).toBe('2026-12-14');
    expect(campusToday('SEL', now)).toBe('2026-12-14');
  });

  it('validates date windows', () => {
    expect(rangeError('2026-12-01', '2026-12-31')).toBeNull();
    expect(rangeError('2026-12-31', '2026-12-01')).toMatch(/before/);
    expect(rangeError('2026-02-30', '2026-03-01')).toMatch(/real/);
    expect(rangeError('12/01/2026', '2026-12-31')).toMatch(/YYYY/);
    // Impossible months and days return the message instead of throwing a RangeError (#270).
    expect(rangeError('2026-13-01', '2026-12-31')).toBe('Dates must be real calendar dates.');
    expect(rangeError('2026-12-01', '2026-12-32')).toBe('Dates must be real calendar dates.');
    expect(rangeError('2026-00-10', '2026-00-12')).toBe('Dates must be real calendar dates.');
    expect(rangeError('2026-01-01', addIsoDays('2026-01-01', 401))).toMatch(/at most/);
  });
});

describe('runsheet matching', () => {
  const none = new Set<number>();
  it('binds an assignment to a runsheet title by campus, date and start time', () => {
    const key = assignmentSlotKey({ campus: 'MNL', date: '2099-01-04', startTime: '11:30:00', scheduleId: 557, growScheduleIds: none, kidsScheduleIds: none });
    expect(key).toBe(channelSlotKey('MNL Crowne // January 4, 2099 // 11:30AM', []));
    expect(key).not.toBe(channelSlotKey('MNL Crowne // January 4, 2099 // 5:30PM', []));
  });

  it('keeps kids and grow keys apart from Sunday services', () => {
    const kids = assignmentSlotKey({ campus: 'MNL', date: '2099-01-04', startTime: '11:30', scheduleId: 9, growScheduleIds: none, kidsScheduleIds: new Set([9]) });
    expect(kids).toBe(channelSlotKey('MNL Kids // January 4, 2099 // 11:30AM', []));
    const grow = [{ id: 77, name: 'Grow Foundations', iCalendarContent: '' }];
    const growKey = assignmentSlotKey({ campus: 'MNL', date: '2099-01-04', startTime: '15:00', scheduleId: 77, growScheduleIds: new Set([77]), kidsScheduleIds: none });
    expect(growKey).toBe(channelSlotKey('MNL Grow Foundations // January 4, 2099 // 3PM', grow));
  });

  it('prefers the runsheet whose venue starts the service name', () => {
    const picked = pickRunsheet(
      [
        { channelId: 1, title: 'MNL Other // January 4, 2099 // 11:30AM' },
        { channelId: 2, title: 'MNL Crowne // January 4, 2099 // 11:30AM' },
      ],
      'MNL Crowne 11:30AM',
    );
    expect(picked?.channelId).toBe(2);
    expect(pickRunsheet([], 'x')).toBeNull();
  });
});
