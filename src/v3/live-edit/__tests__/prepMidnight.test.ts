/**
 * @jest-environment jsdom
 */
/* Issue 543 part D: prep on the evening before, and a runsheet that runs past midnight. */
import { renderHook } from '@testing-library/react';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { walkRows } from '@/lib/v3/plan/sections';
import { orderAnswer } from '@/mcp/order';
import { serviceWindowFromTimingRows } from '@/server-actions/v3/internal/liveWindowSource';
import { discoverNav, runsheetNav } from '@/v3/shell/liveNavigation';
import type { RunsheetDetails } from '@/types/Runsheet';
import { serviceSchedule, servicePhase, serviceWindow } from '../lifecycle';
import { elapsedCount } from '../timeline';
import { useLiveService } from '../useLiveService';

jest.mock('server-only', () => ({}));
jest.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGetPublic: jest.fn() }));
jest.mock('@/auth0-hooks/server/callerSession', () => ({ callerWantsFreshReads: () => false }));

const ZONE = 'Asia/Manila';

/** Every surface's answer for one runsheet at one instant, each through its own production path. */
function surfaces(name: string, startTime: string, durations: number[], iso: string) {
  const now = new Date(iso);
  const items = durations.map((duration, index) => ({ id: index + 1, order: index, title: `Item ${index + 1}`, duration }));
  const schedule = serviceSchedule(name);

  // The live link and the chat answer's source of truth: the window read from Rock's rows.
  const window = serviceWindowFromTimingRows(
    { Name: name, ForeignKey: startTime },
    items.map(({ id, duration }) => ({ Id: id, AttributeValues: { DURATION: { Value: String(duration) } } })),
  );
  const service = { id: 1, name, title: 'Service', dateKey: schedule.dateKey!, timeZone: ZONE, campusName: 'Manila', window };
  const phase = servicePhase(schedule.dateKey, window, readCampusClock(now, ZONE));

  // The workspace: the plan's rows are clock times counted from the stored start.
  const start = startTime.endsWith('PM') ? 12 * 60 + clockOf(startTime) : clockOf(startTime);
  const walked = walkRows(durations.map((durationMinutes) => ({ durationMinutes })), start);
  const rows = walked.rows.map((row, index) => ({ ...row, durationMinutes: durations[index] }));
  const clock = readCampusClock(now, ZONE);
  const { result } = renderHook(() =>
    useLiveService({ serviceId: 1, canEdit: false, schedule, window: serviceWindow(rows, start), clock, frozenClock: true }),
  );
  const marked = result.current.phase === 'running' ? elapsedCount(rows, schedule.dateKey, result.current.clock) : null;
  // The campus time line stands while the clock the workspace hands on is on the service's date, before its end.
  const line = result.current.clock!.dateKey === schedule.dateKey && result.current.clock!.minutes < walked.plannedEndMinutes;

  const details = { channelId: 1, name, subtitle: '', startTime, columns: [], items } as unknown as RunsheetDetails;
  const answer = orderAnswer(details, undefined, now, undefined);
  const segments = (answer.data as { segments: Array<{ segmentId: number; now?: boolean }> }).segments;

  return {
    phase,
    workspace: result.current.phase,
    /** How many rows the live mark has left behind; null when the service is not live. */
    marked,
    line,
    link: runsheetNav(1, [service], now)!.live,
    home: discoverNav([service], now)?.href ?? null,
    chatNow: segments.filter((segment) => segment.now).map((segment) => segment.segmentId),
  };
}

function clockOf(time: string): number {
  const [hours, minutes] = time.split(':').map((part) => parseInt(part, 10));
  return (hours % 12) * 60 + minutes;
}

const live = (marked: number, now: number) => ({ phase: 'running', workspace: 'running', marked, line: true, link: true, home: '/services/1', chatNow: [now] });
const dark = (phase: 'upcoming' | 'past') => ({ phase, workspace: phase, marked: null, line: false, link: false, home: null, chatNow: [] });

it('prep 11:30 PM for a 12:30 AM event is live from 11:30 PM of the evening before', () => {
  const at = (iso: string) => surfaces('MNL Vigil // January 1, 2027 // 12:30AM', '11:30:00 PM', [45, 30], iso);

  expect(at('2026-12-31T23:29:00+08:00')).toEqual(dark('upcoming'));
  expect(at('2026-12-31T23:30:00+08:00')).toEqual(live(0, 1));
  expect(at('2027-01-01T00:20:00+08:00')).toEqual(live(1, 2));
  expect(at('2027-01-01T00:45:00+08:00')).toEqual(dark('past'));
  // The same clock a day later is not live again.
  expect(at('2027-01-01T23:30:00+08:00')).toEqual(dark('past'));
});

it('a runsheet that runs past midnight stays live until its planned end and only then reads Ended', () => {
  const at = (iso: string) => surfaces('MNL Vigil // December 31, 2026 // 11PM', '10:00:00 PM', [60, 90], iso);

  expect(at('2026-12-31T23:59:00+08:00')).toEqual(live(1, 2));
  expect(at('2027-01-01T00:00:00+08:00')).toEqual(live(1, 2));
  expect(at('2027-01-01T00:29:00+08:00')).toEqual(live(1, 2));
  expect(at('2027-01-01T00:30:00+08:00')).toEqual(dark('past'));
});

it('a start 13 hours before the event, as the classic editor allows, is live on the event’s own day', () => {
  const at = (iso: string) => surfaces('MNL Night // December 31, 2026 // 8PM', '7:00:00 AM', [780, 60], iso);

  // On the service's own date the workspace clock is before the planned end, so only `line` differs from dark.
  expect(at('2026-12-31T06:59:00+08:00')).toEqual({ ...dark('upcoming'), line: true });
  expect(at('2026-12-31T07:00:00+08:00')).toEqual(live(0, 1));
  expect(at('2026-12-31T20:30:00+08:00')).toEqual(live(1, 2));
  expect(at('2026-12-31T21:00:00+08:00')).toEqual(dark('past'));
  // Not live the next morning.
  expect(at('2027-01-01T07:00:00+08:00')).toEqual(dark('past'));
});

it('only a clock later than the event’s can be the evening before, up to 12 hours back', () => {
  const rows = [{ Id: 1, AttributeValues: { DURATION: { Value: '60' } } }];
  const startOf = (time: string, ForeignKey: string) =>
    serviceWindowFromTimingRows({ Name: `MNL Night // December 31, 2026 // ${time}`, ForeignKey }, rows).start;

  expect(startOf('8PM', '12:00:00 AM')).toBe(0);
  expect(startOf('8PM', '7:59:00 AM')).toBe(7 * 60 + 59);
  expect(startOf('8PM', '8:00:00 PM')).toBe(20 * 60);
  expect(startOf('9AM', '9:00:00 PM')).toBe(-3 * 60); // 12 hours before
  expect(startOf('9AM', '8:59:00 PM')).toBe(20 * 60 + 59); // further back: after the event, on its date
  expect(startOf('9AM', '9:30:00 AM')).toBe(9 * 60 + 30);
});
