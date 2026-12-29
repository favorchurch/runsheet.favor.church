import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { groupServices, rowOnClock, serviceGroup } from '@/lib/v3/services/serviceList';
import type { ServiceGroupView, ServiceRowView } from '../model';

/** A Global row on `campus`'s clock: its date, time and group there. Any other row as it is. */
function onClock(row: ServiceRowView, campus: RunsheetCampusCode, now: Date): ServiceRowView {
  if (!row.global || row.global.campus === campus) return row;
  const { date, time } = rowOnClock(row, campus);
  const group = serviceGroup(date, campusToday(campus, now));
  // One that runs past midnight stays under Today on every clock.
  const fromYesterday = group === 'archived' && row.runsPastMidnight === true;
  const { fromYesterday: _there, ...rest } = row;
  return {
    ...rest,
    date,
    time,
    group: fromYesterday ? 'today' : group,
    ...(fromYesterday ? { fromYesterday } : {}),
    global: { ...row.global, campus },
  };
}

/**
 * Issue 543 C: the Services list is read once, with Global runsheets on the person's own clock. When the
 * page shows another campus, they are read on that campus's clock, and take their place and group there.
 * Global events with no runsheet yet (`awaiting`) take theirs among them until their day is over.
 */
export function onCampusClock(
  groups: ServiceGroupView[],
  campus: RunsheetCampusCode | null,
  now: Date = new Date(),
  awaiting: ServiceRowView[] = [],
): ServiceGroupView[] {
  const rows = [...groups.flatMap((group) => group.services), ...awaiting];
  if (awaiting.length === 0 && (!campus || rows.every((row) => !row.global || row.global.campus === campus))) return groups;
  return groupServices(
    rows.map((row) => (campus ? onClock(row, campus, now) : row)).filter((row) => !row.awaiting || row.group !== 'archived'),
  );
}
