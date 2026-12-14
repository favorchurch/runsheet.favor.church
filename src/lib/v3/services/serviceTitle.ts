/**
 * Builds the runsheet title for a service: `<prefix> // <Month D, YYYY> // <time>`.
 * The title is the only link Rock keeps between a runsheet and its campus,
 * kind, date and time (access, roster matching and the list all read it), so
 * the prefix must name exactly the chosen campus, and Kids and Youth titles
 * must read as Kids and Youth.
 */
import { buildGrowRunsheetTitle, formatWordyDate } from '@/lib/growRunsheets';
import { extractRunsheetCampus, extractRunsheetCampuses, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getRunsheetKind } from '@/lib/runsheetKind';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';

const TIME_TOKEN = /\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\b/i;

export const OTHER_CAMPUS_NAME = 'The schedule name names another campus. Use a name for this campus.';
export const OTHER_TYPE_NAME = 'The schedule name reads as another type of service. Choose that type, or use another name.';

export function buildServiceTitle(input: {
  scheduleName: string;
  campus: RunsheetCampusCode;
  type: ServiceType;
  /** YYYY-MM-DD */
  date: string;
  /** The schedule's start on that date, e.g. "9AM" or "5:30PM". */
  timeLabel?: string;
}): { ok: true; title: string } | { ok: false; error: string } {
  // "//" separates the title's parts, so it may not appear inside one.
  const name = input.scheduleName.replace(/\/{2,}/g, '/').replace(/\s+/g, ' ').trim();
  const nameTime = name.match(TIME_TOKEN)?.[0];
  const slot = (input.timeLabel || nameTime || 'AM').toUpperCase().replace(/\s+/g, '');

  const named = extractRunsheetCampuses(name);
  if (named.length > 1 || (named.length === 1 && named[0] !== input.campus)) {
    return { ok: false, error: OTHER_CAMPUS_NAME };
  }

  if (input.type === 'grow') {
    // The Grow sync and Grow access match this exact format.
    const title = buildGrowRunsheetTitle(name, input.date, slot);
    return extractRunsheetCampus(title) === input.campus ? { ok: true, title } : { ok: false, error: OTHER_CAMPUS_NAME };
  }

  let prefix = name
    .replace(new RegExp(TIME_TOKEN.source, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s|-]+|[\s|-]+$/g, '');
  if (named.length === 0) prefix = `${input.campus} ${prefix}`.trim();
  if (input.type === 'kids' && !/\bkids\b/i.test(prefix)) prefix += ' Kids';
  if (input.type === 'youth' && !/youth|\bfy\b/i.test(prefix)) prefix += ' Youth';

  const title = `${prefix} // ${formatWordyDate(input.date)} // ${slot}`;
  // Access, the list and the picker sort by the kind the title reads as, so it must be this type.
  const kind = getRunsheetKind(title);
  const fits = input.type === 'kids' || input.type === 'youth' ? kind === input.type : kind !== 'grow' && kind !== 'kids' && kind !== 'youth';
  return fits ? { ok: true, title } : { ok: false, error: OTHER_TYPE_NAME };
}
