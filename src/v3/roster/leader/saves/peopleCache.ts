/**
 * The people lists the picker has read, one per position, service, date and search. A save never
 * reads them again: only the changed person's "already assigned" and conflict marks move, by the
 * same clash rules the server uses.
 */
import { compareConflicts, servicesClash, type ServiceWindow } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderTeam, PickerCandidate, PickerConflict, PickerResult } from '@/lib/v3/roster/leader/leaderTypes';
import type { Place } from '../edit/editTypes';

/** A list older than this is read again, quietly, when it is opened. */
export const PEOPLE_FRESH_MS = 2 * 60_000;

export interface PeopleKey {
  groupId: number;
  locationId: number;
  scheduleId: number;
  date: string;
  query: string;
}

export interface PeopleEntry extends PeopleKey {
  result: PickerResult;
  readAt: number;
}

/** One person gained or lost one assignment. */
export interface MarkChange {
  type: 'add' | 'remove';
  personId: number;
  attendanceId: number;
  place: Place;
  team: Pick<LeaderTeam, 'groupId' | 'name' | 'campus' | 'timeZone'>;
}

export const peopleKey = (k: PeopleKey) => `${k.groupId}|${k.locationId}|${k.scheduleId}|${k.date}|${k.query}`;

const windowOf = (place: Place, timeZone: string): ServiceWindow => ({
  scheduleId: place.scheduleId,
  date: place.date,
  startTime: place.startTime,
  endTime: place.endTime ?? null,
  timeZone: place.timeZone ?? timeZone,
});

function withMarks(candidate: PickerCandidate, entry: PeopleEntry, change: MarkChange): PickerCandidate {
  const { place } = change;
  const sameTeam = entry.groupId === change.team.groupId;
  const here = sameTeam && entry.locationId === place.locationId && entry.scheduleId === place.scheduleId;
  let conflicts = candidate.conflicts.filter((c) => c.attendanceId !== change.attendanceId);
  let assigned = candidate.unassignableReason === 'already-assigned';
  if (change.type === 'add') {
    if (here) assigned = true;
    else {
      const occurrence = entry.result.occurrence;
      const { clash, sameService } = servicesClash(
        { ...occurrence, date: entry.date },
        windowOf(place, change.team.timeZone),
      );
      if (clash) {
        const conflict: PickerConflict = {
          attendanceId: change.attendanceId,
          sameService,
          sameTeam,
          team: change.team.name,
          role: place.position,
          service: place.service,
          campus: change.team.campus,
          date: place.date,
          startTime: place.startTime,
          endTime: place.endTime ?? null,
          status: 'needs-response',
        };
        conflicts = [...conflicts, conflict].sort(compareConflicts);
      }
    }
  } else if (here) {
    assigned = false;
  }
  const blocked = candidate.blackout !== null;
  return {
    ...candidate,
    conflicts,
    unassignable: blocked || assigned,
    unassignableReason: blocked ? 'blackout' : assigned ? 'already-assigned' : null,
  };
}

/** The list with these changes marked on the people they name. The same list when none of them shows in it. */
export function markPeople(entry: PeopleEntry, changes: readonly MarkChange[]): PickerResult {
  let candidates = entry.result.candidates;
  for (const change of changes) {
    if (change.place.date !== entry.date) continue;
    if (!candidates.some((c) => c.personId === change.personId)) continue;
    candidates = candidates.map((c) => (c.personId === change.personId ? withMarks(c, entry, change) : c));
  }
  return candidates === entry.result.candidates ? entry.result : { ...entry.result, candidates };
}

/**
 * The team's names from a list already held, to show while a cell's own list is read. Conflicts and
 * "already assigned" belong to the other cell, so they are left out; a blackout covers its whole
 * date, so it stays for the same date only.
 */
export function borrowedPeople(entries: Iterable<PeopleEntry>, key: PeopleKey): PickerResult | null {
  if (key.query !== '') return null;
  // The same date first (its blackouts hold), then the newest read.
  const [best] = [...entries]
    .filter((e) => e.groupId === key.groupId && e.query === '')
    .sort((a, b) => Number(b.date === key.date) - Number(a.date === key.date) || b.readAt - a.readAt);
  if (!best) return null;
  const sameDate = best.date === key.date;
  const candidates = best.result.candidates
    .filter((c) => c.source === 'team-member')
    .map((c): PickerCandidate => {
      const blackout = sameDate ? c.blackout : null;
      return { ...c, blackout, conflicts: [], unassignable: blackout !== null, unassignableReason: blackout ? 'blackout' : null };
    });
  return { ...best.result, query: '', candidates, truncated: false };
}
