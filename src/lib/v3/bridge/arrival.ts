/**
 * Arrival from RSVP on /services (runsheet#455): campus, date, time and type pick one runsheet from
 * the list the person may already see. Pure.
 */
import type { ServiceGroup } from '@/lib/v3/services/serviceList';
import { runsheetService } from './rsvpLink';

export type ArrivalQuery = Partial<Record<'campus' | 'date' | 'time' | 'type', string | string[]>>;

/**
 * The one listed runsheet with exactly that campus, date, time and type, or null when there is none or
 * more than one. An invalid or repeated value equals nothing, so it matches nothing.
 */
export function arrivalChannelId(groups: readonly ServiceGroup[], { campus, date, time, type }: ArrivalQuery): number | null {
  if (!time) return null;
  const matches = groups
    .flatMap((group) => group.services)
    .filter((row) => {
      const service = runsheetService(row.title);
      return service !== null && service.campus === campus && service.date === date && service.time === time && service.type === type;
    });
  return matches.length === 1 ? matches[0].id : null;
}

/** Where sign-in returns to: the Services address with the arrival values it came with. */
export function arrivalReturnPath(query: ArrivalQuery): string {
  const kept = new URLSearchParams();
  for (const key of ['campus', 'date', 'time', 'type'] as const) {
    const value = query[key];
    if (typeof value === 'string') kept.set(key, value);
  }
  return kept.size > 0 ? `/services?${kept}` : '/services';
}
