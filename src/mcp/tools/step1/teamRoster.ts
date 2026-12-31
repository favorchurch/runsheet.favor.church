import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import type { LeaderReadFailure } from '@/lib/v3/roster/leader/leaderTypes';
import { addIsoDays, campusToday } from '@/lib/v3/roster/rosterModel';
import { getViewerScope, getViewerTeamGrid } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { PAGE_DEFAULT, ToolInputError, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { day, id, oneLine, parsed, STATUS_WORDS, written } from '../words';

const WEEKS = 8;
const DAYS = WEEKS * 7;

const input = z.object({ teamId: id.optional(), query: z.string().trim().min(1).max(100).optional(), from: day.optional(), to: day.optional(), gapsOnly: z.boolean().optional() }).strict();
type Input = z.infer<typeof input>;

/** Why a roster was not given. One that cannot be read is an error of its own, never "no team" and never "no access". */
export function refuseRoster(failure: LeaderReadFailure): never {
  if (failure.kind === 'not-found') throw new ToolRefusal('That team was not found, or you cannot see its roster.');
  if (failure.kind === 'invalid') throw new ToolInputError(oneLine(failure.error));
  throw new ToolRefusal('The roster could not be read from Rock just now. Try again in a moment.');
}

export const teamRoster: McpTool<CallerSession, Input> = {
  name: 'runsheet_team_roster',
  title: 'Team roster',
  description:
    `Gives one serving team's roster for up to ${WEEKS} weeks: each service with its positions, who is in them, who accepted, declined or has not answered, and the gaps. Without teamId it lists the teams this person may read: those they lead or serve in, and for staff every team of their campus. It changes nothing and sends nothing.`,
  step: 1,
  class: 'read',
  paged: true,
  inputSchema: {
    type: 'object',
    properties: {
      teamId: { type: 'integer', minimum: 1, description: 'The team, from an earlier answer without teamId or from runsheet_me.' },
      query: { type: 'string', maxLength: 100, description: 'Without teamId: words from the name of the team.' },
      from: { type: 'string', description: 'First date, YYYY-MM-DD. Left out: today at the campus.' },
      to: { type: 'string', description: `Last date, YYYY-MM-DD, at most ${WEEKS} weeks on. Left out: four weeks on.` },
      gapsOnly: { type: 'boolean', description: 'true: only positions with nobody, or where everybody declined.' },
    },
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => {
    const asked = parsed(input, raw);
    if (asked.from && asked.to && asked.to > addIsoDays(asked.from, DAYS)) throw new ToolInputError(`to: at most ${WEEKS} weeks after from.`);
    return asked;
  },
  run: async ({ teamId, query, from: asked, to: until, gapsOnly }, { page }) => {
    const start = Number(page?.after ?? 0);
    const stop = start + (page?.limit ?? PAGE_DEFAULT);

    if (teamId === undefined) {
      const scope = await getViewerScope();
      if (!scope.ok) return refuseRoster(scope);
      const words = query?.toLowerCase().split(/\s+/) ?? [];
      const fitting = scope.data.teams.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
      const teams = fitting.slice(start, stop).map((team) => ({ teamId: team.groupId, name: oneLine(team.name), campus: team.campus, leads: team.led, member: team.via === 'member' }));
      const left = Math.max(0, fitting.length - stop);
      const lines = teams.map((one) => `- ${[one.name, one.campus, one.leads ? 'you lead it' : one.member ? 'you serve in it' : ''].filter(Boolean).join(', ')} [teamId ${one.teamId}]`);
      const none = query ? 'No team whose roster you may read fits.' : 'There is no team whose roster you may read.';
      return {
        text: [...(lines.length ? written(lines) : [none]), ...(left ? [`${left} more on the next page.`] : [])].join('\n'),
        data: { teams, left },
        screen: {
          title: 'Teams',
          groups: [{ rows: teams.map((one) => ({ id: String(one.teamId), title: one.name, meta: one.campus ?? '', ...(one.leads ? { badge: 'You lead' } : {}), open: { tool: 'runsheet_team_roster', args: { teamId: one.teamId } } })) }],
          empty: none,
        },
        ...(left ? { next: String(stop) } : {}),
      };
    }

    // The team's campus is not known before the read. Manila's day is at most two hours from the other campuses'.
    const from = asked ?? (until && until < campusToday('MNL') ? addIsoDays(until, -28) : campusToday('MNL'));
    const to = until ?? addIsoDays(from, 28);
    if (to > addIsoDays(from, DAYS)) throw new ToolInputError(`to: at most ${WEEKS} weeks after from.`);
    const read = await getViewerTeamGrid({ groupId: teamId, from, to });
    if (!read.ok) return refuseRoster(read);
    const grid = read.data;
    const positions = new Map(grid.positions.map(({ locationId, name }) => [locationId, oneLine(name)]));
    const all = grid.occurrences
      .map((one) => ({
        scheduleId: one.scheduleId,
        service: oneLine(one.service),
        date: one.date,
        start: one.startTime,
        end: one.endTime,
        gaps: one.gapCount,
        positions: one.cells
          .filter(({ gap }) => !gapsOnly || gap)
          .map((cell) => ({
            positionId: cell.locationId,
            name: positions.get(cell.locationId) ?? 'Position',
            gap: cell.gap,
            people: cell.occupants.map(({ personId, name, status }) => ({ personId, name: oneLine(name), status })),
          })),
      }))
      .filter((one) => !gapsOnly || one.positions.length > 0);
    const services = all.slice(start, stop);
    const left = Math.max(0, all.length - stop);
    const people = (cell: (typeof all)[number]['positions'][number]) =>
      [...(cell.gap ? ['GAP'] : []), ...cell.people.map(({ name, status }) => `${name} (${STATUS_WORDS[status]})`)].join(', ');
    const notDated = grid.unsupportedSchedules.map(({ service }) => oneLine(service));
    const team = { teamId, name: oneLine(grid.team.name), campus: grid.team.campus };
    const none = gapsOnly ? 'There is no gap in these dates.' : 'The team runs no service in these dates.';
    return {
      text: [
        ...written([
          `${[team.name, team.campus].filter(Boolean).join(', ')} [teamId ${teamId}], ${from} to ${to}`,
          ...services.flatMap((one) => [
            `${one.date} ${one.start ?? ''} ${one.service} [scheduleId ${one.scheduleId}]`,
            ...one.positions.map((cell) => `   ${cell.name} [positionId ${cell.positionId}]: ${people(cell)}`),
          ]),
        ]),
        ...(services.length ? [`Times are in ${grid.team.timeZone}.`] : [none]),
        ...(notDated.length ? [`Not shown, because their dates cannot be worked out here: ${notDated.join(', ')}.`] : []),
        ...(grid.degraded.length ? ['Some names of positions could not be read from Rock just now.'] : []),
        ...(left ? [`${left} more services on the next page.`] : []),
      ].join('\n'),
      data: { team, from, to, timeZone: grid.team.timeZone, services, withoutDates: notDated, left },
      screen: {
        title: team.name,
        line: `${from} to ${to}`,
        back: { label: 'Teams', tool: 'runsheet_team_roster' },
        groups: services.map((one) => ({
          label: [one.date, one.start, one.service].filter(Boolean).join(' · '),
          rows: one.positions.map((cell) => ({
            id: `${one.scheduleId}:${one.date}:${cell.positionId}`,
            title: cell.name,
            meta: cell.people.map(({ name, status }) => `${name}, ${STATUS_WORDS[status]}`).join('\n'),
            ...(cell.gap ? { badge: 'Gap' } : {}),
          })),
        })),
        empty: none,
      },
      ...(left ? { next: String(stop) } : {}),
    };
  },
};
