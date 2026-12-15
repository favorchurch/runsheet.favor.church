/**
 * Fixture data for the Home and Roster renders (SPEC section 9). "Today" is Sunday 13 December 2026
 * in Manila, as in the reference renders. All names are fictional.
 */
import type { MyAssignment, RespondToAssignmentResult } from '@/lib/v3/roster/rosterModel';
import type { RespondFn } from './useAssignmentResponses';

export const FIXTURE_TODAY = '2026-12-13';
export const FIXTURE_LOADED_AT = '9:46 AM';

const REASONS = [
  { id: 1, label: 'Away or travelling' },
  { id: 2, label: 'Sick' },
  { id: 3, label: 'Work' },
  { id: 4, label: 'Family commitment' },
  { id: 5, label: 'Other' },
];

let nextId = 9000;

export function assignment(over: Partial<MyAssignment> & Pick<MyAssignment, 'date' | 'service' | 'role' | 'team'>): MyAssignment {
  nextId += 1;
  return {
    attendanceId: nextId,
    startTime: null,
    endTime: null,
    callTime: null,
    campus: 'MNL',
    timeZone: 'Asia/Manila',
    place: 'Main Auditorium',
    status: 'confirmed',
    requiresDeclineReason: false,
    declineReasons: [],
    declineReasonId: null,
    runsheet: null,
    ...over,
  };
}

const sunday = (date: string, time: string, call: string, channelId: number | null, over: Partial<MyAssignment> = {}) =>
  assignment({
    date,
    service: 'Sunday Service',
    startTime: time,
    callTime: call,
    role: 'FOH Engineer',
    team: 'Audio',
    runsheet: channelId ? { channelId, title: `MNL Crowne // Sunday Service // ${date}` } : null,
    ...over,
  });

/** Bea Villanueva, volunteer (M01, M05-M11, D02, D03, T01, T05, S01). */
export function volunteerAssignments(): MyAssignment[] {
  return [
    { ...sunday('2026-12-13', '09:00', '07:30', 4101), attendanceId: 101 },
    assignment({
      attendanceId: 102,
      date: '2026-12-18',
      service: 'Favor Youth Night',
      startTime: '19:00',
      callTime: '17:30',
      role: 'Monitor Engineer',
      team: 'Audio',
      place: 'Level 2 Hall',
      status: 'needs-response',
    }),
    { ...sunday('2026-12-20', '11:00', '09:30', 4112, { status: 'needs-response' }), attendanceId: 103 },
    assignment({
      attendanceId: 104,
      date: '2026-12-24',
      service: 'Christmas Eve Candlelight Service',
      startTime: '18:00',
      callTime: '15:00',
      role: 'Audio Assistant, Wireless and Stage Patch',
      team: 'Audio',
      status: 'needs-response',
      requiresDeclineReason: true,
      declineReasons: REASONS,
      runsheet: { channelId: 4124, title: 'MNL Crowne // Christmas Eve // 2026-12-24' },
    }),
    { ...sunday('2026-12-27', '09:00', '07:30', null, { status: 'declined', declineReasonId: 1 }), attendanceId: 105 },
    assignment({
      attendanceId: 106,
      date: '2027-01-03',
      service: 'Kids Church',
      startTime: '09:00',
      callTime: '08:00',
      role: 'Kids Tech',
      team: 'Kids Production',
      place: 'Kids Hall',
    }),
    { ...sunday('2027-01-10', '16:00', '14:30', null), attendanceId: 107 },
  ];
}

/** Mara Santos, planner who also serves (M02, D01). */
export function plannerAssignments(): MyAssignment[] {
  return [
    {
      ...sunday('2026-12-13', '09:00', '07:30', 4101, { role: 'Service Producer', team: 'Production' }),
      attendanceId: 201,
    },
    {
      ...sunday('2026-12-20', '09:00', '07:30', 4110, {
        role: 'Service Producer',
        team: 'Production',
        status: 'needs-response',
      }),
      attendanceId: 202,
    },
  ];
}

/** Rock answers after a short wait with the status the response asked for. */
export const fixtureRespond: RespondFn = (input) =>
  new Promise<RespondToAssignmentResult>((resolve) => {
    setTimeout(
      () =>
        resolve({
          success: true,
          status: input.response === 'accept' ? 'confirmed' : 'declined',
          declineReasonId: input.reasonValueId ?? null,
        }),
      1200,
    );
  });
