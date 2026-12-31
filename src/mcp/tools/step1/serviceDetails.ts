import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { extractChannelTitleDisplay } from '@/lib/runsheetDate';
import { formatDuration } from '@/lib/v3/plan/duration';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { buildExportPayload } from '@/v3/actions/exportPayload';
import { formatClock, TEAM_VIEWS, type TeamViewId } from '@/v3/workspace/model';
import { PAGE_DEFAULT, type McpTool } from '../../kernel/app-mcp';
import { when } from '../../order';
import { readPlan } from '../plan';
import { appOrigin, cellText, oneLine, parsed, written } from '../words';
import { id } from './order';

const VIEWS = TEAM_VIEWS.map((view) => view.id) as [TeamViewId, ...TeamViewId[]];
const input = z.object({ serviceId: id, view: z.enum(VIEWS).optional() }).strict();
type Input = z.infer<typeof input>;

/** The titles of these songs. One that cannot be read is left out, and its id still stands in the answer. */
async function songTitles(ids: number[]): Promise<Map<number, string>> {
  const found = await Promise.all([...new Set(ids)].map(async (songId) => ({ songId, read: await rockGetSongDetails({ songId }) })));
  return new Map(found.flatMap(({ songId, read }) => (read.song ? [[songId, oneLine(read.song.title)] as const] : [])));
}

export const serviceDetails: McpTool<CallerSession, Input> = {
  name: 'runsheet_service_details',
  title: 'Everything in a service',
  description:
    'Reads one service in full: activities with times, people, songs, detail and team notes, the key roles, and links to the service and its PDF. Give view for one team: band, screens, broadcast, lighting, audio, or platform. People who may edit the service also get the names of its preacher notes, never the files. For times alone use runsheet_order.',
  step: 1,
  class: 'read',
  paged: true,
  inputSchema: {
    type: 'object',
    properties: {
      serviceId: { type: 'integer', minimum: 1, description: 'From runsheet_services.' },
      view: { type: 'string', enum: [...VIEWS], description: 'What to include, as the views of the page: all (default), platform for people and detail, or the notes of one team.' },
    },
    required: ['serviceId'],
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => parsed(input, raw),
  run: async ({ serviceId, view = 'all' }, { session, page }) => {
    const { plan, preacherNotesUnread } = await readPlan(serviceId, session);
    // The cut the PDF is made of: the columns of the view, and nothing restricted.
    const cut = buildExportPayload(plan, { view, includeKeyRoles: true }).plan;

    const from = Number(page?.after ?? 0);
    const to = from + (page?.limit ?? PAGE_DEFAULT);
    let position = 0;
    const placed = cut.activities.map((activity) => ({ activity, position: activity.section ? null : (position += 1) }));
    const onPage = placed.slice(from, to);
    const left = Math.max(0, placed.length - to);
    const songs = await songTitles(onPage.flatMap(({ activity }) => activity.songItemId ?? []));

    const activities = onPage.map(({ activity, position: at }) => ({
      segmentId: activity.id,
      title: activity.titleText.trim() || 'Untitled',
      start: formatClock(activity.plannedStartMinutes),
      ...(at === null ? { section: true as const } : { position: at, length: formatDuration(activity.durationMinutes) }),
      ...(activity.songItemId ? { song: { songId: activity.songItemId, title: songs.get(activity.songItemId) ?? null } } : {}),
      people: activity.people
        .map(({ label, names }) => ({ role: oneLine(label), names: names.map((name) => oneLine(name)).filter(Boolean) }))
        .filter(({ names }) => names.length > 0),
      detail: cellText(activity.detail) || null,
      notes: activity.teamNotes.map(({ label, value }) => ({ team: oneLine(label), text: cellText(value) })).filter(({ text }) => text !== ''),
    }));

    const origin = appOrigin();
    const first = from === 0;
    // A roster that could not be read is said, and never told as nobody.
    const keyRoles = cut.keyRoles.map(({ role, state, value }) => ({
      role,
      people: state === 'unavailable' ? null : oneLine(value) || 'nobody yet',
    }));
    const rolesUnread = keyRoles.some(({ people }) => people === null);
    const notes = plan.canEdit ? (preacherNotesUnread ? null : (plan.preacherNotes ?? []).map(({ name }) => oneLine(name))) : undefined;
    const service = {
      serviceId,
      name: oneLine(plan.templateName || extractChannelTitleDisplay(plan.name)),
      when: when(plan.name),
      start: formatClock(plan.serviceStartMinutes),
      end: formatClock(plan.plannedEndMinutes),
      about: cellText(plan.subtitle) || null,
      canEdit: plan.canEdit,
      page: `${origin}/services/${serviceId}`,
      pdf: `${origin}/api/runsheet-export/${serviceId}`,
    };
    const lines = activities.flatMap((one) => [
      'position' in one
        ? `${one.position}. ${one.start} ${one.title} (${one.length}) [segmentId ${one.segmentId}]`
        : `Section: ${one.title}, from ${one.start} [segmentId ${one.segmentId}]`,
      ...(one.song ? [`   Song: ${one.song.title ?? 'title not read'} [songId ${one.song.songId}]`] : []),
      ...one.people.map(({ role, names }) => `   ${role}: ${names.join(', ')}`),
      ...(one.detail ? [`   Detail: ${one.detail}`] : []),
      ...one.notes.map(({ team, text }) => `   ${team} notes: ${text}`),
    ]);
    const head = [
      `${service.name} [serviceId ${serviceId}]`,
      [service.when, `${service.start} to ${service.end}`].filter(Boolean).join(' · '),
      ...(service.about ? [service.about] : []),
      ...(first ? keyRoles.filter(({ people }) => people !== null).map(({ role, people }) => `${role}: ${people}`) : []),
      ...(first && notes?.length ? [`Preacher notes, files on the page: ${notes.join(', ')}`] : []),
    ];
    return {
      text: [
        ...written([...head, '', ...(lines.length ? lines : ['No activities.'])]),
        ...(first && rolesUnread ? ['The key roles could not be read from Rock just now. Try again in a moment.'] : []),
        ...(first && notes === null ? ['The preacher notes could not be read from Rock just now. Try again in a moment.'] : []),
        ...(left ? [`${left} more activities on the next page.`] : []),
        ...(first ? [`Page: ${service.page}`, `PDF: ${service.pdf}`] : []),
      ].join('\n'),
      data: {
        service,
        view,
        activities,
        ...(first ? { keyRoles, keyRolesUnread: rolesUnread } : {}),
        ...(first && notes !== undefined ? { preacherNotes: notes } : {}),
        left,
      },
      screen: {
        title: service.name,
        line: [service.when, `${service.start} to ${service.end}`].filter(Boolean).join(' · '),
        groups: [
          {
            rows: activities.map((one) => ({
              id: String(one.segmentId),
              lead: one.start,
              title: one.title,
              meta: [
                'length' in one ? one.length : 'Section',
                one.song?.title,
                ...one.people.map(({ role, names }) => `${role}: ${names.join(', ')}`),
                one.detail,
                ...one.notes.map(({ team, text }) => `${team}: ${text}`),
              ]
                .filter(Boolean)
                .join('\n'),
            })),
          },
        ],
        empty: 'This runsheet has no items yet.',
        link: { label: 'Open in Runsheet', href: service.page },
      },
      ...(left ? { next: String(to) } : {}),
    };
  },
};
