import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import { convertManilaTimeToZone } from '@/lib/v3/global/time';
import { CAMPUS_TIME_ZONES, campusToday } from '@/lib/v3/schedule/campusTime';
import { groupServices, serviceGroup } from '@/lib/v3/services/serviceList';
import type { ServiceGroupView, ServiceRowView } from '../model';

/** A Global row on `campus`'s clock: its date, time and group there. Any other row as it is. */
function onClock(row: ServiceRowView, campus: RunsheetCampusCode, now: Date): ServiceRowView {
  if (!row.global || row.global.campus === campus) return row;
  const { manilaDate, manilaTime } = row.global;
  const time24 = parseTimeToSortSignature(manilaTime);
  const local = manilaDate && time24 ? convertManilaTimeToZone(manilaDate, time24, CAMPUS_TIME_ZONES[campus]) : null;
  const date = local?.date ?? manilaDate;
  return {
    ...row,
    date,
    time: local?.time ?? manilaTime,
    group: serviceGroup(date, campusToday(campus, now)),
    global: { ...row.global, campus },
  };
}

/**
 * Issue 543 C: the Services list is read once, with Global runsheets on the person's own clock. When the
 * page shows another campus, they are read on that campus's clock, and take their place and group there.
 */
export function onCampusClock(groups: ServiceGroupView[], campus: RunsheetCampusCode | null, now: Date = new Date()): ServiceGroupView[] {
  const rows = groups.flatMap((group) => group.services);
  if (!campus || rows.every((row) => !row.global || row.global.campus === campus)) return groups;
  return groupServices(rows.map((row) => onClock(row, campus, now)));
}
