import 'server-only';

import { getRockRootUrl } from '@/server-actions/internal/rockContentUpload';
import { cellStatus } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderTeam } from '@/lib/v3/roster/leader/leaderTypes';
import { isoDatePart } from '@/lib/v3/roster/rosterModel';
import { readByIds } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { plannedOccurrences } from '@/server-actions/v3/roster/leader/read/teamGrid';
import { loadTeamStructure, type TeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';

const PHOTO_TIMEOUT_MS = 10_000;
/** A profile photo is small. Anything larger is not served, so a bad file cannot fill the server. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
/** Occurrences checked per Rock read (its OData filter limit is about ten ids). */
const OCCURRENCE_BATCH = 10;
/** Drawn at 24px, shown up to 2x. */
const PHOTO_PIXELS = 96;
/** Only these are relayed, so Rock's HTML error pages and any SVG are never served from this origin. */
const IMAGE_TYPES = /^image\/(jpeg|png|gif|webp)$/i;

export interface PersonPhoto {
  bytes: ArrayBuffer;
  contentType: string;
}

/**
 * Whether a person is on a team's roster grid: they hold a live assignment
 * (pending, accepted or declined, not a removed row) in a cell the grid draws.
 * That is the grid loader's own rule: an occurrence of the team on a date one of
 * its active schedules runs (excluded dates and switched-off schedules never
 * show), at a position wired to that schedule. Membership alone is not enough,
 * since a member nobody scheduled is on no grid.
 */
export async function isOnTeamGrid(team: LeaderTeam, personId: number): Promise<boolean> {
  const groupId = team.groupId;
  const aliases = await readByIds('/PersonAlias', [personId], 'Id,PersonId', { property: 'PersonId', noCache: true });
  const aliasIds = aliases.filter((a) => Number(a.PersonId) === personId).map((a) => Number(a.Id));
  if (aliasIds.length === 0) return false;
  const attendances = await readByIds('/Attendances', aliasIds, 'Id,OccurrenceId,RSVP,RequestedToAttend,ScheduledToAttend', {
    property: 'PersonAliasId',
    noCache: true,
  });
  let structure: TeamStructure | undefined;
  // Newest first, and stop at the first hit: the person is usually on this grid, so the first batch decides.
  const occurrenceIds = [...new Set(attendances.filter((a) => cellStatus(a) !== null).map((a) => Number(a.OccurrenceId)))].sort((a, b) => b - a);
  for (let i = 0; i < occurrenceIds.length; i += OCCURRENCE_BATCH) {
    const rows = (
      await readByIds('/AttendanceOccurrences', occurrenceIds.slice(i, i + OCCURRENCE_BATCH), 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate', {
        extraFilter: `GroupId eq ${groupId}`,
      })
    ).filter((o) => Number(o.GroupId) === groupId && o.ScheduleId != null && isoDatePart(o.OccurrenceDate));
    if (rows.length === 0) continue;
    structure ??= await loadTeamStructure(team, []);
    if (rows.some((o) => isDrawnOccurrence(team, structure as TeamStructure, Number(o.ScheduleId), Number(o.LocationId), isoDatePart(o.OccurrenceDate) as string))) {
      return true;
    }
  }
  return false;
}

/** The grid draws this occurrence's cell: a position wired to the schedule, on a date the schedule runs. */
function isDrawnOccurrence(team: LeaderTeam, structure: TeamStructure, scheduleId: number, locationId: number, date: string): boolean {
  if (!structure.positions.some((p) => p.locationId === locationId && p.scheduleIds.includes(scheduleId))) return false;
  return plannedOccurrences(team, structure, date, date).some((o) => o.scheduleId === scheduleId && o.date === date);
}

/** The Rock profile photo id of each of these people who has one, by person id. */
export async function readPhotoIds(personIds: readonly number[]): Promise<Map<number, number>> {
  return photoIdsFrom(await readByIds('/People', personIds, 'Id,PhotoId'), new Set(personIds));
}

/** `/People` rows read with `PhotoId`, as photo ids by person id. Only the people asked for are kept. */
export function photoIdsFrom(rows: readonly any[], personIds: ReadonlySet<number>): Map<number, number> {
  return new Map(
    rows
      .map((p): [number, number] => [Number(p.Id), Number(p.PhotoId)])
      .filter(([id, photoId]) => personIds.has(id) && Number.isInteger(photoId) && photoId > 0),
  );
}

/** The person's Rock profile photo id, or null when they have none. */
export async function readPhotoId(personId: number): Promise<number | null> {
  return (await readPhotoIds([personId])).get(personId) ?? null;
}

/**
 * Fetches a profile photo from Rock on the server, by Rock's own image handler.
 * It follows Rock's person photo rules: a photo Rock will not serve to an
 * anonymous request is refused here and the caller falls back to initials. The
 * Rock address and the photo id exist only in this call, and nothing logged or
 * thrown carries them. Null for any refusal, failure, oversize or non-image reply.
 */
export async function fetchPersonPhoto(photoId: number): Promise<PersonPhoto | null> {
  const root = getRockRootUrl();
  if (!root) return null;
  try {
    const response = await fetch(`${root}/GetImage.ashx?id=${photoId}&width=${PHOTO_PIXELS}&height=${PHOTO_PIXELS}&mode=crop`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
    });
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !IMAGE_TYPES.test(contentType)) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > 0 && bytes.byteLength <= MAX_PHOTO_BYTES ? { bytes, contentType } : null;
  } catch {
    return null;
  }
}
