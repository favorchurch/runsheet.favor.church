import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { VITAL_ROLES } from '@/lib/eventTeamRoster';
import { peopleSearchScope } from '@/lib/peopleSearchScope';
import { ALL_CAMPUSES } from '@/lib/runsheetCampus';
import { findRockPeople } from '@/server-actions/searchRockPeople';
import { getKeyRoleTeam } from '@/server-actions/v3/keyRoles/getKeyRoleTeam';
import { searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { ToolInputError, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { ACCESS_INCOMPLETE, accessIncomplete, day, id, oneLine, parsed, refuseService, refuseUnread, written } from '../words';
import { refuseRoster } from './teamRoster';

const ROLES = VITAL_ROLES as unknown as [string, ...string[]];
const input = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    serviceId: id.optional(),
    keyRole: z.enum(ROLES).optional(),
    teamId: id.optional(),
    positionId: id.optional(),
    scheduleId: id.optional(),
    date: day.optional(),
  })
  .strict();
type Input = z.infer<typeof input>;

type Person = { personId: number; name: string; onRole?: boolean; available?: boolean; why?: string; roles?: string[]; alsoServing?: string[] };

const line = (one: Person): string =>
  `- ${[one.name, one.roles?.join(' and '), one.onRole && 'on the role now', one.available === false && `cannot be assigned: ${one.why}`, ...(one.alsoServing ?? [])].filter(Boolean).join(', ')} [personId ${one.personId}]`;

const answer = (people: Person[], none: string, more = false, unread = false, narrowed = false) => ({
  text: [
    ...(people.length ? written(people.map(line)) : [none]),
    ...(more ? ['More people fit. Give more of the name.'] : []),
    ...(unread ? ['Some people may be missing: part of the search could not be read from Rock just now.'] : []),
    ...(narrowed ? [ACCESS_INCOMPLETE] : []),
  ].join('\n'),
  // True: people may be missing, because a read from Rock failed.
  data: { people, more, incomplete: unread || narrowed },
  screen: {},
});

/** Whom a key role of a service may go to: the people of the role's own team. */
async function forKeyRole(serviceId: number, keyRole: string, session: CallerSession) {
  const read = await getKeyRoleTeam({ channelId: serviceId, roleTitle: `Roster: ${keyRole}` });
  if (read.status === 'unlinked') return answer([], 'Rock does not roster this role for this service. A name can be typed on the page.');
  if (read.status === 'failed') {
    if (read.reason === 'not-found') refuseService(session);
    if (read.reason === 'unauthorized') refuseUnread(session);
    throw new ToolRefusal(oneLine(read.error));
  }
  const now = new Set(read.onRole.map(({ personId }) => personId));
  return answer(
    read.members.map(({ personId, name }) => ({ personId, name: oneLine(name), onRole: now.has(personId) })),
    'The team of this role has no members.',
  );
}

export const peopleSearch: McpTool<CallerSession, Input> = {
  name: 'runsheet_people_search',
  title: 'Find people for a service',
  description:
    'Finds whom this person may put on a service, in one of three ways: name alone, for an activity (editors, people of their campus); serviceId with keyRole, for the team of a key role (editors); teamId, positionId, scheduleId and date from runsheet_team_roster, for the members of a team they lead, with who is unavailable. Names only, never contact details.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 60, description: 'Part of a name, at least two letters.' },
      serviceId: { type: 'integer', minimum: 1, description: 'With keyRole: the service.' },
      keyRole: { type: 'string', enum: [...ROLES], description: 'With serviceId: the key role.' },
      teamId: { type: 'integer', minimum: 1, description: 'A team this person leads.' },
      positionId: { type: 'integer', minimum: 1, description: 'With teamId: the position.' },
      scheduleId: { type: 'integer', minimum: 1, description: 'With teamId: the service time.' },
      date: { type: 'string', description: 'With teamId: the date, YYYY-MM-DD.' },
    },
    additionalProperties: false,
  },
  // Whether someone leads a team is only in Rock, so the tool shows to all and each way asks for itself.
  visibleTo: () => true,
  parse: (raw) => {
    const asked = parsed(input, raw);
    const team = [asked.teamId, asked.positionId, asked.scheduleId, asked.date];
    const role = [asked.serviceId, asked.keyRole];
    const whole = (parts: unknown[]) => parts.every((part) => part !== undefined);
    const any = (parts: unknown[]) => parts.some((part) => part !== undefined);
    if (any(team) && any(role)) throw new ToolInputError('teamId: ask for a team or for a key role, not both.');
    if (any(team) && !whole(team)) throw new ToolInputError('teamId: give teamId, positionId, scheduleId and date together.');
    if (any(role) && !whole(role)) throw new ToolInputError('keyRole: give serviceId and keyRole together.');
    if (!any(team) && !any(role) && !asked.name) throw new ToolInputError('name: give a name, a key role of a service, or a position of a team.');
    return asked;
  },
  run: async ({ name, serviceId, keyRole, teamId, positionId, scheduleId, date }, { session }) => {
    if (serviceId && keyRole) return forKeyRole(serviceId, keyRole, session);
    if (teamId && positionId && scheduleId && date) {
      const read = await searchLeaderPicker({ groupId: teamId, locationId: positionId, scheduleId, date, query: name });
      if (!read.ok) return refuseRoster(read);
      // Guests are found across Rock on the page. An assistant gets the leader's own team only.
      const members = read.data.candidates.filter(({ source }) => source === 'team-member');
      return answer(
        members.map((one) => ({
          personId: one.personId,
          name: oneLine(one.name),
          roles: one.roles.map((role) => oneLine(role)),
          available: !one.unassignable,
          ...(one.unassignable ? { why: one.unassignableReason === 'blackout' ? 'unavailable that day' : 'already in this position' } : {}),
          alsoServing: one.conflicts.map((other) => `also in ${oneLine(other.team)}, ${oneLine(other.role)}, at ${oneLine(other.service)}`),
        })),
        'No member of this team fits.',
        read.data.truncated && members.length >= 60,
      );
    }
    const scope = peopleSearchScope(session);
    if (scope.length === 0) {
      refuseUnread(session);
      throw new ToolRefusal('Only runsheet editors can search people by name.');
    }
    const { people: found, unread } = await findRockPeople(name!);
    if (unread && !found.length) throw new ToolRefusal('The people could not be read from Rock just now. Try again in a moment.');
    // An unread access may leave out campuses, unless this person already searches all of them.
    const narrowed = scope !== ALL_CAMPUSES && accessIncomplete(session);
    if (!found.length && narrowed) refuseUnread(session);
    return answer(
      found.map((person) => ({ personId: person.id, name: oneLine(person.name) })),
      'Nobody you can search has that name.',
      found.length >= 15,
      unread,
      narrowed,
    );
  },
};
