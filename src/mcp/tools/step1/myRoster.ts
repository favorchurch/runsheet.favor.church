import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { addIsoDays, campusToday } from '@/lib/v3/roster/rosterModel';
import { getMyAssignments } from '@/server-actions/v3/roster/rosterActions';
import { ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { accessIncomplete, day, oneLine, parsed, STATUS_WORDS, written } from '../words';

const STATUSES = ['needs-response', 'confirmed', 'declined'] as const;
const DAYS_AHEAD = 90;
const MOST = 100;

const input = z.object({ from: day.optional(), to: day.optional(), status: z.enum(STATUSES).optional() }).strict();
type Input = z.infer<typeof input>;

export const myRoster: McpTool<CallerSession, Input> = {
  name: 'runsheet_my_roster',
  title: 'My roster',
  description:
    'Lists when and where this person is rostered to serve, across all their teams, and which requests still need their answer. Left out, it covers the next three months. It shows only their own assignments: use runsheet_team_roster for a team. It cannot accept or decline: that is on the Roster page.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'First date, YYYY-MM-DD. Left out: today. Earlier dates give what was served before.' },
      to: { type: 'string', description: 'Last date, YYYY-MM-DD.' },
      status: { type: 'string', enum: [...STATUSES], description: 'needs-response: still waiting for an answer.' },
    },
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => parsed(input, raw),
  run: async ({ from: asked, to: until, status }, { session }) => {
    const from = asked ?? campusToday(runsheetHomeCampus(session));
    const to = until ?? addIsoDays(from, DAYS_AHEAD);
    const read = await getMyAssignments({ from, to });
    // Dates that do not fit and a roster that cannot be read both come with the app's own sentence.
    if (!read.success) throw new ToolRefusal(oneLine(read.error) || 'Your roster could not be read from Rock just now. Try again in a moment.');
    const fitting = read.assignments.filter((one) => !status || one.status === status);
    const assignments = fitting.slice(0, MOST).map((one) => ({
      assignmentId: one.attendanceId,
      date: one.date,
      start: one.startTime,
      end: one.endTime,
      timeZone: one.timeZone,
      campus: one.campus,
      service: oneLine(one.service),
      team: oneLine(one.team),
      position: oneLine(one.role),
      place: oneLine(one.place) || null,
      status: one.status,
      declineReason: oneLine(one.declineReasons.find(({ id }) => id === one.declineReasonId)?.label) || null,
      serviceId: one.runsheet?.channelId,
    }));
    // The runsheet of an assignment is found through this person's access.
    const runsheetsUnread = accessIncomplete(session) && assignments.some(({ serviceId }) => !serviceId);
    const waiting = assignments.filter((one) => one.status === 'needs-response').length;
    const left = fitting.length - assignments.length;
    return {
      text: [
        ...(assignments.length
          ? written(
              assignments.map(
                (one) =>
                  `- ${[
                    one.date,
                    [one.start, one.end].filter(Boolean).join(' to '),
                    one.service,
                    `${one.team}: ${one.position || 'position not known'}`,
                    one.place,
                    STATUS_WORDS[one.status] + (one.declineReason ? ` (${one.declineReason})` : ''),
                  ]
                    .filter(Boolean)
                    .join(', ')}${one.serviceId ? ` [serviceId ${one.serviceId}]` : ''}`,
              ),
            )
          : [`You are not rostered from ${from} to ${to}${status ? ' with that status' : ''}.`]),
        ...(waiting ? [`${waiting} still need your answer. Answer them on the Roster page.`] : []),
        ...(left ? [`${left} more are not shown. Ask for fewer days.`] : []),
        ...(runsheetsUnread ? ['Your access could not be read in full from Rock just now, so the serviceId of some may be missing. Try again in a moment.'] : []),
        ...(assignments.length ? ['Times are on the clock of each campus.'] : []),
      ].join('\n'),
      data: { from, to, assignments, needAnswer: waiting, notShown: left, runsheetsUnread },
      screen: {},
    };
  },
};
