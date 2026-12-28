'use client';

import { minutesSince, type CampusClock } from '@/lib/runsheetLiveProgress';
import { planClock, prepWindow } from '@/lib/v3/prep/model';
import { servicePhase, type ServicePhase, type ServiceSchedule, type ServiceWindow } from './lifecycle';
import { useCampusClock } from './useCampusClock';
import { useEditVisit, type EditVisit } from './useEditVisit';

/** Everything the workspace needs to know about a service's place in its day and the edit visit. */
export interface LiveService extends EditVisit {
  schedule: ServiceSchedule;
  /**
   * The campus wall clock, to the minute. Null for a template. While the service runs, on its own date
   * and once ended before that date began, it is dated as the service and counts on the scale of the
   * plan's rows (see planClock).
   */
  clock: CampusClock | null;
  phase: ServicePhase;
}

const NO_CLOCK: CampusClock = { dateKey: '', minutes: 0 };

/**
 * The service's lifecycle by campus-local time (SPEC 13.2) and the planner's edit visit (13.4). The
 * clock starts from the server's reading, so the server render and the first paint agree, then
 * follows the device in the campus time zone. `frozenClock` keeps fixtures still.
 */
export function useLiveService({
  serviceId,
  canEdit,
  schedule,
  window: span,
  clock,
  frozenClock = false,
  onNewDay,
  initialEditing,
}: {
  serviceId: number;
  canEdit: boolean;
  schedule: ServiceSchedule;
  window: ServiceWindow;
  clock: CampusClock;
  frozenClock?: boolean;
  /** The campus date moved on (the Runsheet tab then looks for the new day's service). */
  onNewDay?: (dateKey: string) => void;
  initialEditing?: boolean;
}): LiveService {
  const dated = schedule.dateKey !== null;
  const ticking = useCampusClock({ initial: dated ? clock : NO_CLOCK, timeZone: schedule.timeZone, frozen: frozenClock || !dated, onNewDay });
  const now = dated ? ticking : null;
  const phase = servicePhase(schedule.dateKey, prepWindow(span, schedule.eventMinutes), now);
  const visit = useEditVisit({ serviceId, canEdit, phase, initialEditing });
  const { dateKey } = schedule;
  const onRows =
    now && dateKey && (phase === 'running' || now.dateKey === dateKey || (phase === 'past' && minutesSince(dateKey, now) < 0))
      ? planClock(dateKey, span.start, schedule.eventMinutes, now)
      : now;
  return { ...visit, schedule, clock: onRows, phase };
}
