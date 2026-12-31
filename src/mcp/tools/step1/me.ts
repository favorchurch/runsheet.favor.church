import 'server-only';

import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { GROW_EDITOR_ROLE, hasGrowRole } from '@/lib/permissions';
import {
  canEditGlobalRunsheet,
  canViewGlobalRunsheet,
  runsheetEditCampuses,
  runsheetHomeCampus,
  runsheetViewCampusScope,
} from '@/lib/runsheetChannelAccess';
import { getViewerScope } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import type { McpTool } from '../../kernel/app-mcp';
import { ACCESS_INCOMPLETE, accessIncomplete, oneLine } from '../words';

const UNKNOWN = 'not known just now';

/** With an unread access the campuses are the least this person has, and "none" is not certain. */
const campusWords = (codes: string[], incomplete: boolean): string => {
  if (codes.includes('ALL')) return 'every campus';
  if (!codes.length) return incomplete ? UNKNOWN : 'none';
  return `${incomplete ? 'at least ' : ''}${codes.join(', ')}`;
};

/** `tools` are all tools of the app, so that the answer can name those this person may use. */
export const me = (tools: () => readonly { name: string; title: string }[]): McpTool<CallerSession, Record<string, never>> => ({
  name: 'runsheet_me',
  title: 'Who I am in Runsheet',
  description:
    'Tells who the signed-in person is in Runsheet: name, home campus, whose runsheets they can see and edit, the serving teams they lead or serve in, and which Runsheet tools they can use. Use it first, or when asked "what can I do here". It does not list services: use runsheet_services for those.',
  step: 1,
  class: 'read',
  inputSchema: { type: 'object', properties: {} },
  visibleTo: () => true,
  parse: () => ({}),
  run: async (_args, { session, sees }) => {
    const scope = await getViewerScope();
    const view = runsheetViewCampusScope(session);
    const edit = session.rolesMap.editor?.length ? runsheetEditCampuses(session) : [];
    const own = scope.ok ? scope.data.teams.filter(({ via }) => via === 'member') : null;
    const incomplete = accessIncomplete(session);
    const data = {
      name: oneLine(session.contact.fullName || session.contact.nickName || session.contact.firstName),
      homeCampus: runsheetHomeCampus(session),
      seesCampuses: view,
      editsCampuses: edit,
      seesGlobal: canViewGlobalRunsheet(session),
      editsGlobal: canEditGlobalRunsheet(session),
      grow: session.rolesMap[GROW_EDITOR_ROLE]?.length ? 'edits' : hasGrowRole(session) ? 'sees those they are rostered on' : null,
      // Null: Rock could not be read. That is not the same as no team.
      teams: own?.map(({ groupId, name, campus, led }) => ({ teamId: groupId, name: oneLine(name), campus, leads: led })) ?? null,
      readsEveryTeamOf: scope.ok ? scope.data.staffCampus : null,
      accessIncomplete: incomplete,
      tools: tools().filter(({ name }) => sees?.(name)).map(({ name, title }) => ({ name, title })),
    };
    const lines = [
      `${data.name || 'This person'} in Runsheet.`,
      `Home campus: ${data.homeCampus ?? 'none known'}.`,
      view.length || incomplete ? `Can see the runsheets of: ${campusWords(view, incomplete)}. Kids and Grow runsheets show only to their teams.` : 'Can see only the services they are rostered on.',
      `Can edit the runsheets of: ${campusWords(edit, incomplete)}.`,
      `Global runsheets: ${data.editsGlobal ? 'can edit' : incomplete ? (data.seesGlobal ? 'can see, editing not known just now' : UNKNOWN) : data.seesGlobal ? 'can see' : 'only those they are rostered on'}.`,
      ...(data.grow ? [`Grow class runsheets: ${data.grow}.`] : []),
      ...(data.teams === null
        ? ['The serving teams could not be read from Rock just now. Try again in a moment.']
        : [
            `Serving teams: ${data.teams.map((team) => `${team.name}${team.leads ? ' (leads it)' : ''} [teamId ${team.teamId}]`).join(', ') || (incomplete ? UNKNOWN : 'none')}.`,
          ]),
      ...(data.readsEveryTeamOf ? [`As staff, can read the roster of every team of ${data.readsEveryTeamOf}.`] : []),
      ...(incomplete ? [ACCESS_INCOMPLETE] : []),
      `Tools this person can use: ${data.tools.map(({ name, title }) => `${name} (${title})`).join(', ')}.`,
    ];
    return { text: lines.join('\n'), data, screen: {} };
  },
});
