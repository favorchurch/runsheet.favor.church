import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { RUNSHEET_KIND_ORDER } from '@/lib/runsheetKind';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { ServiceGroup, ServiceGroupKey, ServiceRow } from '@/lib/v3/services/serviceList';
import { listServices } from '@/server-actions/v3/services/listServices';
import { readLiveNavigation } from '@/server-actions/v3/shell/readLiveNavigation';
import { servicePhase } from '@/v3/live-edit/lifecycle';
import { PAGE_DEFAULT, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { rowWhen, SERVICES_TOOL, servicesAnswer } from '../../order';
import { ACCESS_INCOMPLETE, accessIncomplete, oneLine, parsed, written } from '../words';

const TIMES = ['now', 'today', 'week', 'later', 'earlier'] as const;
const GROUP_OF: Partial<Record<(typeof TIMES)[number], ServiceGroupKey>> = { today: 'today', week: 'week', later: 'later', earlier: 'archived' };

const input = z
  .object({
    query: z.string().trim().max(80).optional(),
    campus: z.enum(RUNSHEET_CAMPUS_CODES as unknown as [RunsheetCampusCode, ...RunsheetCampusCode[]]).optional(),
    when: z.enum(TIMES).optional(),
    kind: z.enum(RUNSHEET_KIND_ORDER as unknown as [ServiceRow['kind'], ...ServiceRow['kind'][]]).optional(),
    withoutRunsheet: z.boolean().optional(),
  })
  .strict();
type Input = z.infer<typeof input>;

/** The services that run now, as the website's live link finds them. */
async function liveIds(campuses: readonly RunsheetCampusCode[]): Promise<Set<number>> {
  const now = new Date();
  const ids = new Set<number>();
  for (const campus of campuses) {
    const near = await readLiveNavigation(campus).catch(() => {
      throw new ToolRefusal('Runsheet could not tell what is live just now. Try again in a moment.');
    });
    for (const service of near) {
      if (servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone)) === 'running') ids.add(service.id);
    }
  }
  return ids;
}

const factsOf = (row: ServiceRow, group: string) => ({
  name: row.name,
  campus: row.global ? 'Global' : row.campus,
  kind: row.kind,
  date: row.date,
  time: row.time,
  group,
  canEdit: row.canEdit,
  youServe: row.flags.youServe,
  ...(row.flags.teamOnly ? { teamOnly: row.flags.teamOnly } : {}),
  ...(row.global ? { shownOnClockOf: row.global.campus, manilaDate: row.global.manilaDate, manilaTime: row.global.manilaTime } : {}),
});

export const services: McpTool<CallerSession, Input> = {
  name: SERVICES_TOOL,
  title: 'Services in Runsheet',
  description:
    'Lists the services whose runsheet this person may see, by time, campus, kind or words, with the serviceId other tools need. Use when: "now" for what is live. Earlier services show only to people who may edit them. withoutRunsheet lists upcoming events that have no runsheet yet. It does not give what is in a service: use runsheet_order or runsheet_service_details.',
  step: 1,
  class: 'read',
  paged: true,
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', maxLength: 80, description: 'Words from the service name, date or time.' },
      campus: { type: 'string', enum: [...RUNSHEET_CAMPUS_CODES], description: 'Only this campus. Global services belong to every campus.' },
      when: {
        type: 'string',
        enum: [...TIMES],
        description: 'now: running at this moment. week: the rest of this week after today. earlier: before today. Left out: today and everything after.',
      },
      kind: { type: 'string', enum: [...RUNSHEET_KIND_ORDER], description: 'Only this kind of service.' },
      withoutRunsheet: { type: 'boolean', description: 'true: upcoming events that have no runsheet yet, in place of the services.' },
    },
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => parsed(input, raw),
  run: async ({ query, campus, when, kind, withoutRunsheet }, { session, page }) => {
    const list = await listServices({
      query,
      campus,
      type: kind,
      archived: when === 'earlier',
      keyRoles: false,
      ...(withoutRunsheet ? { awaiting: 'all' as const } : {}),
    });
    if (!list.ok) throw new Error('The services could not be read');
    if (list.awaitingUnread) throw new ToolRefusal('The events without a runsheet could not be read just now. Try again in a moment.');

    // Earlier services and events without a runsheet do not depend on what still runs.
    let runningUnread = Boolean(list.runningUnread) && !withoutRunsheet && (!when || when === 'now' || when === 'today');

    const wanted = when && GROUP_OF[when];
    const fits = (key: ServiceGroupKey) => (wanted ? key === wanted : key !== 'archived');
    let rows: { row: ServiceRow; group: ServiceGroup }[];
    if (withoutRunsheet) {
      const label = { today: 'Today', week: 'This week', later: 'Later', archived: 'Earlier' };
      rows = (list.awaiting ?? [])
        .filter((row) => when !== 'now' && fits(row.group))
        .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.name.localeCompare(b.name))
        .map((row) => ({ row, group: { key: row.group, label: label[row.group], services: [] } }));
    } else {
      rows = list.groups
        .filter(({ key }) => fits(key))
        // The website calls it Archived. The other answers call it earlier.
        .flatMap((group) => group.services.map((row) => ({ row, group: group.key === 'archived' ? { ...group, label: 'Earlier' } : group })));
      if (when === 'now') {
        const home = campus ?? runsheetHomeCampus(session);
        const live = await liveIds(home ? [home] : list.campuses);
        // The live read is complete for its campuses, so only a live service that the list left out is missing.
        const listed = new Set(list.groups.flatMap(({ services: all }) => all.map(({ id: one }) => one)));
        runningUnread &&= [...live].some((one) => !listed.has(one));
        rows = rows.filter(({ row }) => live.has(row.id));
      }
    }
    if (runningUnread && !rows.length) throw new ToolRefusal('Runsheet could not tell just now whether a service of the day before still runs. Try again in a moment.');
    rows = rows.map(({ row, group }) => ({ row: { ...row, name: oneLine(row.name) }, group }));

    const from = Number(page?.after ?? 0);
    const to = from + (page?.limit ?? PAGE_DEFAULT);
    const shown = rows.slice(from, to);
    const left = Math.max(0, rows.length - to);
    const labels = [...new Set(shown.map(({ group }) => group.label))];
    const line = (row: ServiceRow) =>
      [
        `- ${row.name}`,
        rowWhen(row),
        row.global ? `Global, shown on the clock of ${row.global.campus}` : row.campus,
        row.flags.youServe && 'you serve',
        row.canEdit && (withoutRunsheet ? 'you may start its runsheet' : 'you may edit'),
      ]
        .filter(Boolean)
        .join(', ') + (withoutRunsheet ? '' : ` [serviceId ${row.id}]`);
    const incomplete = accessIncomplete(session);
    const none = incomplete ? ACCESS_INCOMPLETE : when === 'now' ? 'Nothing is live now.' : withoutRunsheet ? 'No upcoming event without a runsheet fits.' : 'No service fits.';

    // The screen's own groups never hold earlier services, so those go in under their own label.
    const pageGroups: ServiceGroup[] = labels.map((label) => ({
      key: 'later',
      label,
      services: shown.filter(({ group }) => group.label === label).map(({ row }) => row),
    }));
    const { screen } = servicesAnswer(withoutRunsheet ? [] : pageGroups, list.campuses, { query, campus });
    return {
      text: [
        ...(shown.length
          ? written(labels.flatMap((label) => [`${label}:`, ...shown.filter(({ group }) => group.label === label).map(({ row }) => line(row))]))
          : [none]),
        ...(left ? [`${left} more on the next page.`] : []),
        ...(runningUnread ? ['Whether a service of the day before still runs could not be read just now, so one may be missing.'] : []),
        ...(incomplete && shown.length ? [ACCESS_INCOMPLETE] : []),
      ].join('\n'),
      data: {
        ...(withoutRunsheet
          ? { events: shown.map(({ row, group }) => factsOf(row, group.label)) }
          : { services: shown.map(({ row, group }) => ({ serviceId: row.id, ...factsOf(row, group.label) })) }),
        left,
        accessIncomplete: incomplete,
        // True: a service of the day before may still run and be missing here.
        runningUnread,
      },
      screen: {
        ...screen,
        ...(withoutRunsheet
          ? {
              title: 'Events without a runsheet',
              form: undefined,
              refresh: undefined,
              groups: pageGroups.map(({ label, services: events }) => ({
                label,
                rows: events.map((row, at) => ({ id: `${label}-${at}`, title: row.name, meta: rowWhen(row) })),
              })),
            }
          : { refresh: { tool: SERVICES_TOOL, args: { query, campus, when, kind } } }),
        empty: none,
      },
      ...(left ? { next: String(to) } : {}),
    };
  },
};
