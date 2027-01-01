import { isPersonColumn, RESERVED_RUNSHEET_COLUMN_KEYS } from '@/constants/runsheetColumns';
import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import { getVitalRoleValue, parsePeopleString, VITAL_ROLES } from '@/lib/eventTeamRoster';
import { htmlToPlainText } from '@/lib/richText';
import { groupSchedulerUrl } from '@/lib/rockSchedulerLink';
import { parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import type { PreacherNote } from '@/types/PreacherNotes';
import type { RunsheetDetails, RunsheetItemRow } from '@/types/Runsheet';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { SONG_KEYS_FIELD_KEY } from '../songs/serviceKey';
import { durationToStored } from './duration';
import { SECTION_FIELD_KEY, parseSection } from './sections';
import { normalizeDuration, planTimes, type PlannedTimes } from './timeline';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type KeyRoleState,
  type PlanActivity,
  type PlanColumn,
  type PlanKeyRole,
  type ServicePlan,
} from './types';

const ROSTER_TITLE_PREFIX = 'Roster:';
const DETAIL_KEYS = ['DESCRIPTION', 'DETIAL'];

/** Rows titled `Roster: <role>` store key-role values; they are not activities. */
export function isRosterRow(row: { title?: string | null }): boolean {
  return typeof row.title === 'string' && row.title.startsWith(ROSTER_TITLE_PREFIX);
}

/** The Rock roster read for this service (shape of `rockGetRosterAssignments`). */
export interface PlanRosterSource {
  success: boolean;
  rockManaged: boolean;
  linked: boolean;
  /** The Rock Schedule this service matched; with a role's team it builds the roster link. */
  scheduleId?: number | null;
  roles: {
    roleTitle: string;
    groupId?: number;
    locationIds?: number[];
    people: { personId?: number; name: string; initials?: string; hasPhoto?: boolean }[];
  }[];
}

export interface BuildServicePlanInput {
  details: RunsheetDetails;
  canEdit: boolean;
  /** Pass only what was read for an entitled caller; ignored unless `canEdit`. */
  preacherNotes?: PreacherNote[] | null;
  /** Null when the roster could not be asked at all. */
  roster: PlanRosterSource | null;
  /** Web address of the Rock host (see rockWebOrigin). No roster links are built without it. */
  rockOrigin?: string | null;
  now?: Date;
}

function keyRoleState(role: string, roster: PlanRosterSource | null): KeyRoleState {
  if (!roster) return 'unavailable';
  if (!roster.success) return 'unavailable';
  if (!roster.rockManaged || !roster.linked) return 'not-linked';
  return roster.roles.some((r) => r.roleTitle === `Roster: ${role}`) ? 'linked' : 'not-linked';
}

/** Each linked role's own team roster page, for this service's schedule. */
function roleRosterUrl(role: string, roster: PlanRosterSource | null, rockOrigin: string | null | undefined): string | undefined {
  if (!roster || keyRoleState(role, roster) !== 'linked' || !roster.scheduleId) return undefined;
  const entry = roster.roles.find((r) => r.roleTitle === `Roster: ${role}`);
  if (!entry?.groupId) return undefined;
  return (
    groupSchedulerUrl(rockOrigin, { scheduleId: roster.scheduleId, groupIds: [entry.groupId], locationIds: entry.locationIds }) ??
    undefined
  );
}

/** Who Rock has on a linked role, in the order the role's value names them. */
function peopleOnRole(role: string, roster: PlanRosterSource | null): KeyRolePerson[] | undefined {
  if (keyRoleState(role, roster) !== 'linked') return undefined;
  const people = roster?.roles.find((r) => r.roleTitle === `Roster: ${role}`)?.people ?? [];
  return people.flatMap(({ personId, name, initials, hasPhoto }) => (personId ? [{ personId, name, initials, hasPhoto }] : []));
}

/** One roster page for this service across every team that has a linked key role. */
function serviceRosterUrl(roster: PlanRosterSource | null, rockOrigin: string | null | undefined): string | undefined {
  if (!roster || !roster.success || !roster.rockManaged || !roster.linked || !roster.scheduleId) return undefined;
  const groupIds = roster.roles.flatMap((r) => (r.groupId ? [r.groupId] : []));
  return groupSchedulerUrl(rockOrigin, { scheduleId: roster.scheduleId, groupIds }) ?? undefined;
}

function buildKeyRoles(
  details: RunsheetDetails,
  roster: PlanRosterSource | null,
  rockOrigin?: string | null,
): PlanKeyRole[] {
  const source = roster
    ? { linked: roster.linked, readFailed: !roster.success, roles: roster.roles }
    : undefined;
  return VITAL_ROLES.map((role) => {
    const rosterUrl = roleRosterUrl(role, roster, rockOrigin);
    const people = peopleOnRole(role, roster);
    return {
      role,
      state: keyRoleState(role, roster),
      value: getVitalRoleValue(role, details.items, details.columns.filter((col) => !isRestrictedColumn(col)), source),
      ...(rosterUrl ? { rosterUrl } : {}),
      ...(people?.length ? { people } : {}),
    };
  });
}

export function isRestrictedColumn(col: { key: string; name?: string }): boolean {
  return isRestrictedPreacherNoteField(col.key) || isRestrictedPreacherNoteField(col.name);
}

function buildActivity(
  row: RunsheetItemRow & { id: number },
  columns: PlanColumn[],
  times: PlannedTimes,
  detailRestricted: boolean,
  canEdit: boolean,
  songKeysEnabled: boolean,
): PlanActivity {
  const values = row.attributeValues || {};
  const title = values[TITLE_FIELD_KEY] || row.title || '';
  const storedMinutes = normalizeDuration(row.duration);
  const section = parseSection(values[SECTION_FIELD_KEY]);
  const songItemId = typeof row.songItemId === 'number' && row.songItemId > 0 ? row.songItemId : null;
  const detailKey = columns.find((col) => DETAIL_KEYS.includes(col.key))?.key;

  const fields: Record<string, string> = {
    [TITLE_FIELD_KEY]: title,
    // The stored form V3 writes (issue 355), so a duration typed back to the same second is not an edit.
    [DURATION_FIELD_KEY]: durationToStored(storedMinutes),
    [SONG_FIELD_KEY]: songItemId ? String(songItemId) : '',
  };
  for (const col of columns) fields[col.key] = values[col.key] ?? '';
  // Only on a heading, so a plan with no sections is exactly as before.
  if (section) fields[SECTION_FIELD_KEY] = values[SECTION_FIELD_KEY];
  // Empty too, so a first key is saved against the value the client loaded.
  const songKeys = songKeysEnabled ? (values[SONG_KEYS_FIELD_KEY] ?? '') : '';
  if (songKeysEnabled) fields[SONG_KEYS_FIELD_KEY] = songKeys;

  return {
    id: row.id,
    order: row.order,
    title,
    titleText: htmlToPlainText(title),
    durationMinutes: section ? 0 : storedMinutes,
    plannedStartMinutes: times.plannedStartMinutes,
    plannedEndMinutes: times.plannedEndMinutes,
    ...(times.liveEndMinutes === undefined ? {} : { liveEndMinutes: times.liveEndMinutes }),
    ...(section ? { section } : {}),
    songItemId,
    ...(songKeys ? { songKeys } : {}),
    ...(canEdit && row.siblingKey ? { siblingKey: row.siblingKey } : {}),
    ...(canEdit && row.songItemId === 0 ? { unpickedMusic: true as const } : {}),
    // row.detail is read from Rock's DESCRIPTION/DETIAL attribute, so it is dropped with a restricted one.
    detail: detailKey ? fields[detailKey] : detailRestricted ? '' : row.detail || '',
    people: columns
      .filter((col) => col.kind === 'person')
      .map((col) => ({ key: col.key, label: col.name, names: parsePeopleString(fields[col.key]).map((p) => p.name) })),
    teamNotes: columns
      .filter((col) => col.kind === 'richText' && col.key !== detailKey)
      .map((col) => ({ key: col.key, label: col.name, value: fields[col.key] })),
    fields,
  };
}

/**
 * Turns a runsheet read from Rock into the V3 plan view model. Preacher notes are attached only
 * for a caller who may edit the runsheet (the same entitlement the preacher-notes actions use).
 */
export function buildServicePlan(input: BuildServicePlanInput): ServicePlan {
  const { details } = input;
  const serviceStart = details.startTime?.trim() || parseStartTimeFromRunsheetName(details.name);
  const serviceStartMinutes = parseTimeToMinutes(serviceStart);

  // A Rock item attribute holding preacher notes never reaches a plan, whatever the caller's role:
  // only the entitled top-level preacherNotes carries them.
  const columns: PlanColumn[] = details.columns
    .filter((col) => !RESERVED_RUNSHEET_COLUMN_KEYS.includes(col.key.toUpperCase()))
    .filter((col) => !isRestrictedColumn(col))
    .map((col) => ({ key: col.key, name: col.name, kind: isPersonColumn(col) ? 'person' : 'richText' }));

  const rows = details.items
    .filter((row): row is RunsheetItemRow & { id: number } => typeof row.id === 'number' && !isRosterRow(row))
    .sort((a, b) => a.order - b.order || a.id - b.id);
  const { times, plannedEndMinutes } = planTimes(
    rows.map((row) => ({ id: row.id, durationMinutes: row.duration, section: parseSection(row.attributeValues?.[SECTION_FIELD_KEY]) })),
    serviceStartMinutes,
  );
  const detailRestricted = details.columns.some((col) => DETAIL_KEYS.includes(col.key) && isRestrictedColumn(col));
  const activities = rows.map((row, index) => buildActivity(row, columns, times[index], detailRestricted, input.canEdit, Boolean(details.songKeysEnabled)));

  const rosterUrl = serviceRosterUrl(input.roster, input.rockOrigin);

  return {
    channelId: details.channelId,
    name: details.name,
    ...(details.templateName ? { templateName: details.templateName } : {}),
    subtitle: details.subtitle || '',
    serviceStart,
    serviceStartMinutes,
    plannedEndMinutes,
    canEdit: input.canEdit,
    ...(details.sectionsEnabled ? { sectionsEnabled: true as const } : {}),
    ...(details.songKeysEnabled ? { songKeysEnabled: true as const } : {}),
    columns,
    activities,
    keyRoles: buildKeyRoles(details, input.roster, input.rockOrigin),
    ...(rosterUrl ? { rosterUrl } : {}),
    ...(input.canEdit && input.preacherNotes ? { preacherNotes: input.preacherNotes } : {}),
    loadedAt: (input.now ?? new Date()).toISOString(),
  };
}
