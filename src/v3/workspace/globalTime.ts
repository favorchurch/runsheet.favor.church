import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { CAMPUS_TIME_ZONES } from '@/lib/v3/schedule/campusTime';
import { convertManilaTimeToZone, formatFavorTime } from '@/lib/v3/global/time';

const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

/**
 * How a Global runsheet reads for one viewer. The runsheet is planned in Manila time (the source
 * zone, #287); every time on screen is shown in the viewer's own campus zone, and a viewer outside
 * Manila also gets the Manila reference.
 */
export interface GlobalViewerTime {
  /** The campus whose clock the viewer reads: MNL when the viewer has none. */
  code: RunsheetCampusCode;
  /** "Brisbane": names the clock in the live time line. */
  campusName: string;
  /** Minutes to add to a Manila minute of the day to read it in the viewer's zone. */
  shiftMinutes: number;
  /** Whole days the viewer's date is from the Manila date (-1, 0 or +1) at the service start. */
  dayShift: number;
  /** "Times are in BNE time. Starts 6PM MNL.": only for a viewer outside Manila. */
  strip?: string;
}

/** Minutes past midnight as a Favor time ("6PM", "6:30PM"), wrapping past midnight. */
export function formatFavorMinutes(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return formatFavorTime(Math.floor(total / 60), total % 60);
}

const clock24 = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * The viewer's reading of a Global runsheet on its Manila `dateKey` that starts at `startMinutes`
 * (Manila). Falls back to Manila (no shift, no strip) when the zone or date cannot be converted.
 */
export function globalViewerTime(dateKey: string, startMinutes: number, viewer: RunsheetCampusCode | null): GlobalViewerTime {
  const code = viewer && RUNSHEET_CAMPUS_CODES.includes(viewer) ? viewer : 'MNL';
  const manila: GlobalViewerTime = { code: 'MNL', campusName: CAMPUS_NAMES.MNL, shiftMinutes: 0, dayShift: 0 };
  if (code === 'MNL') return manila;

  const start = Math.min(Math.max(Math.round(startMinutes), 0), 1439);
  const converted = convertManilaTimeToZone(dateKey, clock24(start), CAMPUS_TIME_ZONES[code]);
  if (!converted) return manila;
  const [hours, minutes] = converted.time24.split(':').map(Number);
  return {
    code,
    campusName: CAMPUS_NAMES[code],
    shiftMinutes: converted.dayShift * 1440 + hours * 60 + minutes - start,
    dayShift: converted.dayShift,
    strip: `Times are in ${code} time. Starts ${formatFavorMinutes(start)} MNL.`,
  };
}
