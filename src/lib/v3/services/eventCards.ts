/**
 * One card for an explicitly created special event. Runsheets are grouped only by the Rock
 * ContentChannel ForeignGuid that the special-event create path writes (the event id), together
 * with campus and date. Nothing is inferred from titles, dates, times or keywords: a runsheet
 * with no event id, or a lone session of one, stays a normal row. Pure; the caller supplies rows
 * that already passed the per-runsheet access checks and the list filters.
 */
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import type { ServiceRow } from '@/lib/v3/services/serviceList';

type CardRow = Pick<ServiceRow, 'id' | 'eventId' | 'campus' | 'date' | 'time'>;

export interface EventCard<R extends CardRow = ServiceRow> {
  kind: 'event';
  /** Event id, campus and date; stable across loads. */
  key: string;
  campus: NonNullable<R['campus']>;
  date: string;
  /** Sessions by start time, earliest first. Always two or more. */
  sessions: R[];
}

export type ServiceEntry<R extends CardRow = ServiceRow> = { kind: 'row'; row: R } | EventCard<R>;

/** The event id as Rock stores it, or null when the runsheet carries none. */
export function normalizeEventId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return id || null;
}

function cardKey(row: CardRow): string | null {
  const eventId = normalizeEventId(row.eventId);
  return eventId && row.campus && row.date ? `${eventId}|${row.campus}|${row.date}` : null;
}

const bySession = (a: CardRow, b: CardRow) =>
  (parseTimeToSortSignature(a.time) || '99:99:99').localeCompare(parseTimeToSortSignature(b.time) || '99:99:99') || a.id - b.id;

/**
 * Entries in the order of `rows`: runsheets sharing an event id, campus and date become one card
 * at the place of the first of them; everything else stays a row.
 */
export function groupEventCards<R extends CardRow>(rows: R[]): ServiceEntry<R>[] {
  const members = new Map<string, R[]>();
  for (const row of rows) {
    const key = cardKey(row);
    if (key) members.set(key, [...(members.get(key) ?? []), row]);
  }
  const entries: ServiceEntry<R>[] = [];
  const placed = new Set<string>();
  for (const row of rows) {
    const key = cardKey(row);
    const sessions = key ? members.get(key) : undefined;
    if (!key || !sessions || sessions.length < 2) {
      entries.push({ kind: 'row', row });
    } else if (!placed.has(key)) {
      placed.add(key);
      entries.push({
        kind: 'event',
        key,
        campus: row.campus as NonNullable<R['campus']>,
        date: row.date as string,
        sessions: [...sessions].sort(bySession),
      });
    }
  }
  return entries;
}

export const entryDate = (entry: ServiceEntry<CardRow>): string | null => (entry.kind === 'row' ? entry.row.date : entry.date);

export const entryRows = <R extends CardRow>(entry: ServiceEntry<R>): R[] => (entry.kind === 'row' ? [entry.row] : entry.sessions);
