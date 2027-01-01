import 'server-only';

import { ROCK_API_URL, ROCK_API_KEY, ROCK_FETCH_REVALIDATE_SECONDS } from '@/constants/server';
import { type RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  DEPARTMENT_ADMIN_VIEW_GROUPS,
  GLOBAL_EDIT_GROUP_IDS,
  GROUP_TYPE_23_LEADER_ROLE_IDS,
  resolveRunsheetAccessPolicy,
  type RunsheetPolicyGroup,
} from '@/lib/runsheetAccessPolicy';
import { CAMPUS_MINISTRY_TEAM_ROOT_IDS, CAMPUS_ORG_UNIT_ROOT_IDS } from '@/lib/runsheetAccessRoots';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { AccessDiagnostics } from '@/lib/accessDiagnostics';
import { AuthAccess, AuthContact, AuthRolesMap } from '@/types/AuthUser';
import { resolveGrowAccess } from '@/lib/growAccessPolicy';
import { GROW_EDITOR_ROLE, GROW_VIEWER_ROLE, ROSTERED_VIEWER_ROLE } from '@/lib/permissions';
import { GROW_TEAM_GROUP_ID } from '@/lib/growRunsheets';
import {
  ROCK_CAMPUS_CODES,
  buildRosteredViewerKeys,
  rosteredAttendanceFromOccurrence,
  type RosteredAttendance,
} from '@/lib/rosterAccess';
import { scheduleStartTime } from '@/lib/scheduleOccurrences';
import { excludedDates, scheduleAllowsRosterDate, scheduleFromRow } from '@/lib/v3/roster/leader/scheduleDates';
import { campusToday, isoDatePart } from '@/lib/v3/roster/rosterModel';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchKidsScheduleIds } from '@/server-actions/internal/rockKidsSchedules';
import { fetchGlobalScheduleIds } from '@/server-actions/v3/global/rockGlobalSchedules';

const ROCK_RECORD_STATUS_ACTIVE = 3;

/** Same limit as rockFetch: a hung Rock socket must fail the access check, not stall the page. */
const ROCK_ACCESS_TIMEOUT_MS = 15000;

export class NoRockPersonError extends Error {
  constructor() {
    super('NO_ROCK_PERSON');
    this.name = 'NoRockPersonError';
  }
}

export class NoAccessError extends Error {
  constructor() {
    super('NO_ACCESS');
    this.name = 'NoAccessError';
  }
}

export class CloudflareBlockError extends Error {
  constructor(path: string) {
    super(`Cloudflare blocked the Rock API request for ${path}.`);
    this.name = 'CloudflareBlockError';
  }
}

function isCloudflareChallenge(response: Response, text: string): boolean {
  if (response.status !== 403) return false;
  const server = response.headers.get('server') || '';
  return (
    server.toLowerCase().includes('cloudflare') ||
    text.includes('Just a moment...') ||
    text.includes('__cf_chl') ||
    text.includes('Enable JavaScript and cookies to continue')
  );
}

async function rawRockGet(
  path: string,
  params?: Record<string, string | number | boolean>,
  options: { noCache?: boolean } = {},
): Promise<any> {
  // A fresh caller reads Rock itself, the same as `noCache`: no Redis entry and no Next data cache entry.
  const noCache = options.noCache === true || callerWantsFreshReads();
  if (!noCache) {
    const cached = await readRockObjectCache(path, 'GET', params);
    if (cached.hit && Array.isArray(cached.value)) {
      return cached.value;
    }
  }

  const searchParams = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    }
  }
  const queryString = searchParams.toString();
  const fullUrl = `${ROCK_API_URL}${path}${queryString ? `?${queryString}` : ''}`;

  const read = async (fresh: boolean) => {
    const response = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        'Authorization-Token': ROCK_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'RockRoster/1.0',
      },
      signal: AbortSignal.timeout(ROCK_ACCESS_TIMEOUT_MS),
      ...(noCache || fresh
        ? { cache: 'no-store' as const }
        : { next: { revalidate: ROCK_FETCH_REVALIDATE_SECONDS, tags: ['rock'] } }),
    });
    const text = await response.text();
    let value: unknown;
    try { value = JSON.parse(text); } catch { value = undefined; }
    return { response, text, value };
  };
  let { response, text, value } = await read(false);
  if (response.ok && !Array.isArray(value) && !noCache) {
    ({ response, text, value } = await read(true));
  }

  if (!response.ok) {
    if (isCloudflareChallenge(response, text)) {
      throw new CloudflareBlockError(path);
    }
    throw new Error(`Rock API error ${response.status}: ${text}`);
  }

  if (!Array.isArray(value)) throw new Error(`Rock API returned an invalid list for ${path}`);
  if (!noCache) await writeRockObjectCache(path, 'GET', params, value);
  return value;
}

/** `noCache` reads Rock itself: the Data Cache serves an entry once more after its window, however old it is. */
type ReadOptions = { noCache?: boolean };

async function fetchPersonById(personId: number, options: ReadOptions = {}) {
  const people = await rawRockGet('/People', {
    $filter: `Id eq ${personId} and (RecordStatusValueId eq ${ROCK_RECORD_STATUS_ACTIVE} or RecordStatusValueId eq null) and IsDeceased eq false`,
    $select: 'Id,FirstName,LastName,NickName,Email,PrimaryCampusId,PrimaryAliasId,RecordStatusValueId',
    $top: 1,
  }, options);

  return (Array.isArray(people) && people.length > 0 ? people[0] : null) as any | null;
}

async function fetchPersonByEmail(email: string) {
  if (!email || !email.trim()) return null;
  const escaped = email.trim().replace(/'/g, "''");
  const people = await rawRockGet('/People', {
    $filter: `Email eq '${escaped}' and (RecordStatusValueId eq ${ROCK_RECORD_STATUS_ACTIVE} or RecordStatusValueId eq null) and IsDeceased eq false`,
    $select: 'Id,FirstName,LastName,NickName,Email,PrimaryCampusId,PrimaryAliasId,RecordStatusValueId',
    $top: 1,
  });

  return (Array.isArray(people) && people.length > 0 ? people[0] : null) as any | null;
}

/**
 * Leaves out the memberships of groups that are switched off: only an active group gives access. Rock gives no row for a
 * group that is archived or gone, so that one gives none either. A row that does not say is a failed read, never "off".
 */
async function inActiveGroups(memberships: any[], options: ReadOptions): Promise<any[]> {
  const idOf = (m: any) => Number(m.GroupId ?? m.groupId);
  const groups = await rawRockGetByIds('/Groups', 'Id', [...new Set(memberships.map(idOf))], { $select: 'Id,IsActive', $top: 500 }, undefined, options);
  const active = new Set<number>();
  for (const group of groups) {
    if (typeof group?.IsActive !== 'boolean') throw new Error('Rock did not say whether a group is active');
    if (group.IsActive) active.add(Number(group.Id));
  }
  return memberships.filter((m) => active.has(idOf(m)));
}

/** The person's memberships that the access rules look at, in active groups only. */
async function fetchTeamMemberships(personId: number, options: ReadOptions = {}) {
  const memberships = (await rawRockGet('/GroupMembers', {
    $filter: `PersonId eq ${personId} and GroupMemberStatus eq '1' and IsArchived eq false`,
    $select: 'Id,GroupId,GroupRoleId,GroupTypeId,GroupMemberStatus',
    $top: 500,
  }, options)) || [];

  const forRules = memberships.filter((m: any) => {
    const typeId = Number(m.GroupTypeId ?? m.groupTypeId);
    const groupId = Number(m.GroupId ?? m.groupId);
    // Include GroupType 1, Ministry Team (23), Organization Unit (28), and
    // every id-based global grant so the policy module remains authoritative.
    return (
      typeId === 1 ||
      typeId === 23 ||
      typeId === 28 ||
      (GLOBAL_EDIT_GROUP_IDS as readonly number[]).includes(groupId) ||
      groupId in DEPARTMENT_ADMIN_VIEW_GROUPS
    );
  });
  return inActiveGroups(forRules, options);
}

/** Fetch the group records needed for names and ancestry resolution. */
async function fetchGroupsByType(groupTypeId: number): Promise<Map<number, RunsheetPolicyGroup>> {
  const groups = (await rawRockGet('/Groups', {
    $filter: `GroupTypeId eq ${groupTypeId}`,
    $select: 'Id,GroupTypeId,Name,ParentGroupId',
    $top: 2000,
  })) || [];

  const map = new Map<number, RunsheetPolicyGroup>();
  for (const g of groups) {
    map.set(Number(g.Id), {
      groupId: Number(g.Id),
      groupTypeId: Number(g.GroupTypeId || groupTypeId),
      name: g.Name,
      parentGroupId: g.ParentGroupId != null ? Number(g.ParentGroupId) : null,
    });
  }
  return map;
}

function makeCampusRootMap(
  roots: Record<number, RunsheetCampusCode>,
  groupTypeId: number,
): Map<number, RunsheetPolicyGroup> {
  return new Map(
    Object.entries(roots).map(([groupId, campus]) => {
      const id = Number(groupId);
      return [id, { groupId: id, groupTypeId, parentGroupId: null, campus }] as const;
    }),
  );
}

async function fetchGroupType23LeaderRoleIds(): Promise<{ roleIds: Set<number>; lookupFailed: boolean }> {
  try {
    const roles = await rawRockGet('/GroupTypeRoles', {
      $filter: 'GroupTypeId eq 23',
      $select: 'Id,IsLeader',
      $top: 100,
    });

    if (!Array.isArray(roles) || roles.length === 0) {
      throw new Error('Rock returned no GroupType 23 leader roles');
    }

    const roleIds = new Set(
      roles
        .filter((role: any) => role?.IsLeader === true || String(role?.IsLeader).toLowerCase() === 'true')
        .map((role: any) => Number(role.Id))
        .filter((id: number) => Number.isInteger(id) && id > 0),
    );
    if (roleIds.size === 0) throw new Error('Rock returned no GroupType 23 leader roles');

    return { roleIds, lookupFailed: false };
  } catch (error) {
    console.warn(
      `[runsheet-access] GroupTypeRole.IsLeader lookup failed; using fallback role ids ${GROUP_TYPE_23_LEADER_ROLE_IDS.join(',')}`,
      error,
    );
    return { roleIds: new Set<number>(GROUP_TYPE_23_LEADER_ROLE_IDS), lookupFailed: true };
  }
}

async function fetchGroupType23RoleNames(): Promise<Map<number, string>> {
  const roles = (await rawRockGet('/GroupTypeRoles', {
    $filter: 'GroupTypeId eq 23',
    $select: 'Id,Name',
    $top: 100,
  })) || [];
  return new Map((roles as any[]).map((r) => [Number(r.Id), String(r.Name || '')]));
}

function manilaDateDaysAgo(days: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const orFilter = (field: string, ids: number[]) => ids.map((id) => `${field} eq ${id}`).join(' or ');

/**
 * Rock rejects an OData query whose expression tree has more than 100 nodes
 * (400 "The node count limit of '100' has been exceeded"), so a long
 * `Id eq 1 or Id eq 2 or …` chain fails instead of returning rows. A volunteer
 * rostered on about 30 occurrences used to hit that here and silently lose
 * roster and Grow access. Each id list is read in chunks, like
 * internal/rockRosterQueries. 10 leaves room for the extra predicates on
 * /Attendances.
 */
const OR_CHUNK_SIZE = 10;

function chunk<T>(items: T[], size = OR_CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Reads `path` for every id in chunks of OR_CHUNK_SIZE, in parallel, and flattens the rows. */
async function rawRockGetByIds(
  path: string,
  field: string,
  ids: number[],
  params: Record<string, string | number>,
  extraFilter?: string,
  options: { noCache?: boolean } = {},
): Promise<any[]> {
  if (ids.length === 0) return [];
  const pages = await Promise.all(
    chunk(ids).map((batch) =>
      rawRockGet(
        path,
        {
          ...params,
          $filter: extraFilter ? `(${orFilter(field, batch)}) and ${extraFilter}` : orFilter(field, batch),
        },
        options,
      ) as Promise<any[] | null>,
    ),
  );
  return pages.flatMap((page) => page || []);
}

/**
 * Scheduler assignments (any rostering group) from 7 days ago onward: the
 * Grow occurrences for growViewer, and each attendance's campus/start time
 * (with its schedule) for rosteredViewer. An upcoming occurrence whose
 * schedule Rock has cancelled (inactive, outside its effective window, or an
 * EXDATE on that day) grants no rosteredViewer key, the same rule My Roster
 * uses to hide it. Past occurrences keep their key.
 */
async function fetchRosteredOccurrences(personIds: number[], options: ReadOptions = {}, now = new Date()): Promise<{
  grow: Array<{ scheduleId: number; occurrenceDate: string }>;
  attendances: RosteredAttendance[];
}> {
  const empty = { grow: [], attendances: [] };
  const aliases = await rawRockGetByIds('/PersonAlias', 'PersonId', personIds, { $select: 'Id', $top: 100 }, undefined, options);
  const aliasIds = aliases.map((a) => Number(a.Id)).filter((id) => id > 0);
  if (aliasIds.length === 0) return empty;

  const rawAttendances = await rawRockGetByIds(
    '/Attendances',
    'PersonAliasId',
    aliasIds,
    { $select: 'OccurrenceId,CampusId,StartDateTime', $top: 500 },
    `(ScheduledToAttend eq true or RequestedToAttend eq true) and RSVP ne '2' and StartDateTime ge datetime'${manilaDateDaysAgo(7)}T00:00:00'`,
    options,
  );
  const occurrenceIds = [...new Set(rawAttendances.map((a) => Number(a.OccurrenceId)).filter((id) => id > 0))];
  if (occurrenceIds.length === 0) return empty;

  const occurrences = await rawRockGetByIds('/AttendanceOccurrences', 'Id', occurrenceIds, {
    $select: 'Id,ScheduleId,OccurrenceDate,GroupId',
    $top: 500,
  }, undefined, options);
  const occurrenceById = new Map<number, any>(occurrences.map((o) => [Number(o.Id), o]));

  // Check-in overwrites the attendance's start time and clears its campus, so
  // the service time comes from the schedule and the campus from the team.
  const scheduleIds = [...new Set(occurrences.map((o) => Number(o.ScheduleId)).filter((id) => id > 0))];
  const groupIds = [...new Set(occurrences.map((o) => Number(o.GroupId)).filter((id) => id > 0))];
  const [schedules, groups] = await Promise.all([
    // Fresh, like My Roster: a cached schedule must not revive a cancelled service.
    rawRockGetByIds(
      '/Schedules',
      'Id',
      scheduleIds,
      { $select: 'Id,IsActive,iCalendarContent,WeeklyTimeOfDay,EffectiveStartDate,EffectiveEndDate', $top: 500 },
      undefined,
      { noCache: true },
    ),
    rawRockGetByIds('/Groups', 'Id', groupIds, { $select: 'Id,CampusId', $top: 500 }),
  ]);
  const startTimeBySchedule = new Map<number, string | null>(
    (schedules || []).map((sc) => [
      Number(sc.Id),
      scheduleStartTime(sc.iCalendarContent, sc.WeeklyTimeOfDay ?? sc.weeklyTimeOfDay),
    ]),
  );
  const campusByGroup = new Map<number, number | null>(
    (groups || []).map((g) => [Number(g.Id), g.CampusId != null ? Number(g.CampusId) : null]),
  );
  const eligibilityBySchedule = new Map(
    (schedules || [])
      .map(scheduleFromRow)
      .filter((s) => s !== null)
      .map((schedule) => [schedule.id, { schedule, excluded: excludedDates(schedule.iCalendarContent) }]),
  );
  const cancelledUpcoming = (a: any): boolean => {
    const occ = occurrenceById.get(Number(a.OccurrenceId));
    const date = isoDatePart(occ?.OccurrenceDate);
    const eligibility = occ?.ScheduleId != null ? eligibilityBySchedule.get(Number(occ.ScheduleId)) : undefined;
    if (!date || !eligibility) return false;
    const groupCampusId = occ?.GroupId != null ? campusByGroup.get(Number(occ.GroupId)) ?? null : null;
    const campus = groupCampusId !== null ? ROCK_CAMPUS_CODES[groupCampusId] ?? null : null;
    return date >= campusToday(campus, now) && !scheduleAllowsRosterDate(eligibility.schedule, date, eligibility.excluded);
  };

  return {
    grow: occurrences
      .filter((o) => o.ScheduleId != null && o.OccurrenceDate)
      .map((o) => ({ scheduleId: Number(o.ScheduleId), occurrenceDate: String(o.OccurrenceDate) })),
    attendances: rawAttendances.filter((a) => !cancelledUpcoming(a)).map((a) => {
      const occ = occurrenceById.get(Number(a.OccurrenceId));
      const scheduleId = occ?.ScheduleId != null ? Number(occ.ScheduleId) : null;
      return rosteredAttendanceFromOccurrence({
        attendanceCampusId: a.CampusId != null ? Number(a.CampusId) : null,
        attendanceStartDateTime: String(a.StartDateTime || ''),
        occurrenceDate: occ?.OccurrenceDate ? String(occ.OccurrenceDate) : null,
        scheduleId,
        scheduleStartTime: scheduleId !== null ? startTimeBySchedule.get(scheduleId) ?? null : null,
        groupCampusId: occ?.GroupId != null ? campusByGroup.get(Number(occ.GroupId)) ?? null : null,
      });
    }),
  };
}

export interface ResolveResult {
  contact: AuthContact;
  rolesMap: AuthRolesMap;
  access: AuthAccess;
  isMinistryTeamVolunteer?: boolean;
  rosterLookupFailed?: boolean;
  accessDiagnostics?: AccessDiagnostics;
  /**
   * Set when a secondary (non-primary) id in the union failed its
   * `fetchPersonById` validity fetch (network/API error, not a plain
   * not-found). A partial result must never be written to the session
   * cache — see `getRockSession`.
   */
  partial?: boolean;
}

/**
 * Matches the Auth0 Post-Login Action's `PERSON_FETCH_LIMIT`
 * (`~/Git/rock-auth0/src/common/person-match.js`). Truncation always keeps
 * `personIds[0]` (the primary/identity id) and drops from the tail.
 */
export const MAX_UNION_PERSON_IDS = 11;

/**
 * Resolve runsheet authorization by unioning Rock group memberships across
 * every id in `personIds`. **Identity is primary-only:** `contact` (name,
 * email, campusId, primaryAliasId) always resolves from `personIds[0]` alone
 * — the union changes authorization, never who the signed-in person is.
 * Callers (see `getRockSession`) are responsible for ordering `personIds`
 * with the primary id first.
 *
 * `options.noCache` reads what is about these people (record, teams, roster)
 * straight from Rock, for a caller with no session of their own to expire.
 */
export async function rockResolveAccess(
  personIds: number[],
  fallbackEmail?: string,
  options: ReadOptions = {},
): Promise<ResolveResult> {
  const truncate = personIds.length > MAX_UNION_PERSON_IDS;
  const capped = truncate ? personIds.slice(0, MAX_UNION_PERSON_IDS) : personIds;
  if (truncate) {
    console.warn(
      `[runsheet-access] truncating union person ids from ${personIds.length} to ${MAX_UNION_PERSON_IDS}, retaining primary id ${capped[0]}`,
    );
  }

  const primaryId = capped[0] ?? 0;

  // Primary-id failures propagate (unreached here — fetchPersonById below is
  // not wrapped in try/catch), preserving today's behavior including
  // CloudflareBlockError surfacing to the caller.
  let person = primaryId > 0 ? await fetchPersonById(primaryId, options) : null;

  // Whether `person` is still the primary id we were asked to resolve. When the
  // primary fails its validity filter and the email fallback resolves someone
  // else (another household member on the same address), identity is no longer
  // `personIds[0]`, so the union must NOT be applied on top of that stranger's
  // profile — otherwise "identity is primary-only" quietly stops holding.
  const primaryResolved = person?.Id != null && Number(person.Id) === primaryId;

  if (!person && fallbackEmail) {
    person = await fetchPersonByEmail(fallbackEmail);
  }

  // If still not found, return a valid Volunteer profile rather than throwing NoRockPersonError
  const contact: AuthContact = {
    id: person?.Id ? Number(person.Id) : 0,
    primaryAliasId: person?.PrimaryAliasId != null ? Number(person.PrimaryAliasId) : undefined,
    firstName: person?.FirstName || 'Volunteer',
    lastName: person?.LastName || '',
    nickName: person?.NickName || '',
    fullName:
      person?.FullName ||
      [person?.NickName || person?.FirstName || 'Volunteer', person?.LastName || '']
        .filter(Boolean)
        .join(' ')
        .trim(),
    email: person?.Email || fallbackEmail || '',
    campusId: person?.PrimaryCampusId != null ? Number(person.PrimaryCampusId) : null,
  };

  const campusIds: number[] = person?.PrimaryCampusId != null ? [Number(person.PrimaryCampusId)] : [];

  // Defensive per-id filter for <=0/non-integer stays as defence-in-depth:
  // it is unreachable via `parseRockPersonIds`' all-or-nothing gate upstream,
  // but a future caller of this exported function should not be able to
  // smuggle a malformed id into a Rock query.
  const secondaryIds = (primaryResolved ? [...new Set(capped.slice(1))] : []).filter(
    (id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0 && id !== primaryId,
  );

  let partial = false;
  const membershipPersonIds: number[] = [];
  // The person whose identity this session carries — the primary id normally,
  // or the email-fallback person when the primary failed validity. Their fetches
  // are the signed-in user's own, so their failures propagate; `primaryId` alone
  // is the wrong comparand here because it is 0 on the pure email-fallback path.
  const identityPersonId = person?.Id != null && Number(person.Id) > 0 ? Number(person.Id) : 0;
  if (identityPersonId > 0) {
    membershipPersonIds.push(identityPersonId);
  }

  const secondaryPeople = await Promise.all(
    secondaryIds.map(async (secondaryId) => {
      try {
        return await fetchPersonById(secondaryId, options);
      } catch (error) {
        partial = true;
        console.warn(
          `[runsheet-access] secondary person id ${secondaryId} failed its validity fetch; dropping from the union`,
          error,
        );
        return null;
      }
    }),
  );
  // Added in `secondaryIds` order, whatever order Rock answered in, and always after the primary.
  for (const secondaryPerson of secondaryPeople) {
    // Null also means dropped by the validity filter (inactive/deceased/merged away)
    // — not a failure, so `partial` is not set for it.
    if (!(secondaryPerson?.Id > 0)) continue;
    membershipPersonIds.push(Number(secondaryPerson.Id));
    if (secondaryPerson.PrimaryCampusId != null) {
      campusIds.push(Number(secondaryPerson.PrimaryCampusId));
    }
  }

  const rolesMap: AuthRolesMap = {};
  const runsheetCampuses = new Set<string>();
  const runsheetEditCampuses = new Set<string>();
  const teamRunsheetCampuses = new Set<string>();
  const kidsTeamCampuses = new Set<string>();
  const growTeamCampuses = new Set<string>();
  let staffHomeCampus: string | undefined;
  let isMinistryTeamVolunteer = false;
  let rosterLookupFailed = false;
  const membershipCountsByGroupType: Record<number, number> = {};

  if (membershipPersonIds.length > 0) {
    // The primary's membership fetch propagates (its failure is the signed-in
    // user's own failure). A SECONDARY's must not: a transient Rock error on a
    // household member's /GroupMembers query would otherwise deny the primary
    // user their entire session. Drop that id and mark the resolve partial, per
    // T1's error policy.
    const membershipLists = await Promise.all(
      membershipPersonIds.map(async (id) => {
        if (id === identityPersonId) {
          return fetchTeamMemberships(id, options);
        }
        try {
          return await fetchTeamMemberships(id, options);
        } catch (error) {
          partial = true;
          console.warn(
            `[runsheet-access] secondary person id ${id} failed its membership fetch; dropping from the union`,
            error,
          );
          return [];
        }
      }),
    );
    const memberships = membershipLists.flat();
    // The signed-in person's own memberships. Identity inputs (the staff home campus) come from these
    // alone, never from a household member who shares the login email.
    const identityIndex = membershipPersonIds.indexOf(identityPersonId);
    const identityMemberships = identityIndex >= 0 ? membershipLists[identityIndex] : [];
    for (const m of memberships) {
      const typeId = Number(m.GroupTypeId ?? m.groupTypeId);
      if (Number.isInteger(typeId) && typeId > 0) {
        membershipCountsByGroupType[typeId] = (membershipCountsByGroupType[typeId] || 0) + 1;
      }
    }
    const hasGlobalMembership = memberships.some(
      (m: any) =>
        Number(m.GroupTypeId) === 1 ||
        (GLOBAL_EDIT_GROUP_IDS as readonly number[]).includes(Number(m.GroupId)),
    );
    const hasOrgUnitMembership = memberships.some((m: any) => Number(m.GroupTypeId) === 28);
    const hasMinistryTeamMembership = memberships.some(
      (m: any) => Number(m.GroupTypeId ?? m.groupTypeId) === 23,
    );
    isMinistryTeamVolunteer = hasMinistryTeamMembership;

    // Only fetched when actually needed - most sessions hit the group-type
    // caches from `rockObjectCache` anyway, but this skips the round trip
    // entirely for a person with no membership of that type at all.
    const [globalGroups, orgUnitGroups, ministryTeamGroups, leaderRoles] = await Promise.all([
      hasGlobalMembership ? fetchGroupsByType(1) : Promise.resolve(new Map<number, RunsheetPolicyGroup>()),
      hasOrgUnitMembership ? fetchGroupsByType(28) : Promise.resolve(new Map<number, RunsheetPolicyGroup>()),
      hasMinistryTeamMembership ? fetchGroupsByType(23) : Promise.resolve(new Map<number, RunsheetPolicyGroup>()),
      hasMinistryTeamMembership
        ? fetchGroupType23LeaderRoleIds()
        : Promise.resolve({ roleIds: new Set<number>(), lookupFailed: false }),
    ]);

    const groups = new Map<number, RunsheetPolicyGroup>([
      ...globalGroups,
      ...orgUnitGroups,
      ...ministryTeamGroups,
    ]);
    // These declared roots are authoritative even when Rock's GroupType
    // endpoint omits a root. Keep the maps separate from fetched groups so a
    // missing root cannot silently erase a user's campus scope.
    const campusRoots = new Map<number, RunsheetPolicyGroup>([
      ...makeCampusRootMap(CAMPUS_ORG_UNIT_ROOT_IDS, 28),
      ...makeCampusRootMap(CAMPUS_MINISTRY_TEAM_ROOT_IDS, 23),
    ]);
    const policy = resolveRunsheetAccessPolicy(
      memberships.map((m: any) => ({
        groupId: Number(m.GroupId ?? m.groupId),
        groupTypeId: Number(m.GroupTypeId ?? m.groupTypeId),
        groupRoleId: Number(m.GroupRoleId ?? m.groupRoleId),
      })),
      groups,
      campusRoots,
      leaderRoles.roleIds,
      leaderRoles.lookupFailed,
    );

    if (policy.editorGroupIds.length > 0) rolesMap.editor = policy.editorGroupIds;
    if (policy.viewerGroupIds.length > 0) rolesMap.viewer = policy.viewerGroupIds;
    for (const campus of policy.runsheetCampuses) runsheetCampuses.add(campus);
    for (const campus of policy.runsheetEditCampuses) runsheetEditCampuses.add(campus);
    for (const campus of policy.teamRunsheetCampuses) teamRunsheetCampuses.add(campus);
    for (const campus of policy.kidsTeamCampuses) kidsTeamCampuses.add(campus);
    for (const campus of policy.growTeamCampuses) growTeamCampuses.add(campus);
    // Staff whose primary campus is unset or the Global data campus would
    // otherwise fail the home-campus fence on every runsheet. Their single Org
    // Chart staff campus stands in as home; a known primary campus always wins.
    const primaryCode = contact.campusId != null ? ROCK_CAMPUS_CODES[contact.campusId] : undefined;
    if (!primaryCode) {
      const ownStaffCampuses = resolveRunsheetAccessPolicy(
        identityMemberships.map((m: any) => ({
          groupId: Number(m.GroupId ?? m.groupId),
          groupTypeId: Number(m.GroupTypeId ?? m.groupTypeId),
          groupRoleId: Number(m.GroupRoleId ?? m.groupRoleId),
        })),
        groups,
        campusRoots,
      ).staffCampuses;
      if (ownStaffCampuses.length === 1) staffHomeCampus = ownStaffCampuses[0];
    }

    // Grow Course and rostered-only access only ever add to the roles
    // above. Any Rock failure here grants neither, rather than failing the
    // session.
    try {
      const inGrowTeam = memberships.some((m: any) => Number(m.GroupId) === GROW_TEAM_GROUP_ID);
      const [roleNamesById, roster, growSchedules, kidsScheduleIds, globalScheduleIds] = await Promise.all([
        inGrowTeam ? fetchGroupType23RoleNames() : Promise.resolve(new Map<number, string>()),
        fetchRosteredOccurrences(membershipPersonIds, options),
        fetchGrowSchedules(),
        fetchKidsScheduleIds(),
        fetchGlobalScheduleIds(),
      ]);
      const growScheduleIds = new Set(growSchedules.map((s) => s.id));
      const grow = resolveGrowAccess({
        memberships: memberships.map((m: any) => ({
          groupId: Number(m.GroupId ?? m.groupId),
          groupRoleId: Number(m.GroupRoleId ?? m.groupRoleId),
        })),
        roleNamesById,
        rostered: roster.grow,
        growScheduleIds,
      });
      if (grow.growEditor) rolesMap[GROW_EDITOR_ROLE] = [String(GROW_TEAM_GROUP_ID)];
      if (grow.growViewer.length > 0) rolesMap[GROW_VIEWER_ROLE] = grow.growViewer;

      const rosteredKeys = buildRosteredViewerKeys(
        roster.attendances,
        growScheduleIds,
        kidsScheduleIds,
        globalScheduleIds,
      );
      if (rosteredKeys.length > 0) rolesMap[ROSTERED_VIEWER_ROLE] = rosteredKeys;
    } catch (error) {
      rosterLookupFailed = true;
      partial = true;
      console.warn('[runsheet-access] roster/Grow access lookup failed; granting no roster or Grow access', error);
    }
  }

  // Deduplicate group IDs
  for (const key in rolesMap) {
    rolesMap[key] = [...new Set(rolesMap[key])];
  }

  const personResolved = (contact.id ?? 0) > 0;
  const rosterKeyCount = rolesMap[ROSTERED_VIEWER_ROLE]?.length ?? 0;
  const accessDiagnostics: AccessDiagnostics = {
    personId: contact.id > 0 ? contact.id : 0,
    personResolved,
    membershipCountsByGroupType,
    membershipCounts: membershipCountsByGroupType,
    rosterKeyCount,
    rosterLookupFailed,
  };

  return {
    contact,
    rolesMap,
    access: {
      campusIds: [...new Set(campusIds)],
      connectLeaderGroupIds: [],
      regionalLeaderSections: [],
      clusterHeadSections: [],
      departmentHeadSections: [],
      runsheetCampuses: Array.from(runsheetCampuses),
      runsheetEditCampuses: Array.from(runsheetEditCampuses),
      teamRunsheetCampuses: Array.from(teamRunsheetCampuses),
      kidsTeamCampuses: Array.from(kidsTeamCampuses),
      growTeamCampuses: Array.from(growTeamCampuses),
      ...(staffHomeCampus ? { staffHomeCampus } : {}),
      isMinistryTeamVolunteer,
    },
    isMinistryTeamVolunteer,
    rosterLookupFailed,
    accessDiagnostics,
    ...(partial ? { partial: true } : {}),
  };
}
