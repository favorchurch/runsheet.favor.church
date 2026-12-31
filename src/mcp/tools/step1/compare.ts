import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { listApplyTargets } from '@/server-actions/v3/apply/listApplyTargets';
import { buildComparison, compactName, type CompareService } from '@/v3/actions/compareModel';
import { copyTargets, serviceParts } from '@/v3/actions/services';
import { PAGE_DEFAULT, ToolInputError, type McpTool } from '../../kernel/app-mcp';
import { readPlan, songTitles } from '../plan';
import { ACCESS_INCOMPLETE, accessIncomplete, id, oneLine, parsed, refuseUnread, written } from '../words';

/** The most services the page compares at once. */
const AT_ONCE = 4;
const input = z.object({ serviceId: id, with: z.array(id).min(1).max(AT_ONCE - 1).optional() }).strict();
type Input = z.infer<typeof input>;

/** A service as the compare page names it, always with its day. */
const named = (channelId: number, name: string): CompareService => {
  const { title, time, day } = serviceParts({ name, time: '' }, new Date(0), { keepCampus: true });
  return { channelId, title: oneLine(title), time, day, campus: extractRunsheetCampus(name) ?? undefined };
};

export const compare: McpTool<CallerSession, Input> = {
  name: 'runsheet_compare',
  title: 'Compare services',
  description:
    'Compares a service with others, activity by activity, and gives only what differs: length, people, song, detail, team notes, order, or an activity that one does not have. Left out, "with" is the other services of the same campus and day. It also says which of those can take changes from this service, for people who may edit them. It changes nothing.',
  step: 1,
  class: 'read',
  paged: true,
  inputSchema: {
    type: 'object',
    properties: {
      serviceId: { type: 'integer', minimum: 1, description: 'From runsheet_services. The others are compared with this one.' },
      with: {
        type: 'array',
        items: { type: 'integer', minimum: 1 },
        minItems: 1,
        maxItems: AT_ONCE - 1,
        description: 'Up to three other serviceIds, on any day.',
      },
    },
    required: ['serviceId'],
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => {
    const asked = parsed(input, raw);
    if (asked.with?.every((other) => other === asked.serviceId)) throw new ToolInputError('with: name a service other than serviceId.');
    return asked;
  },
  run: async ({ serviceId, with: asked }, { session, page }) => {
    const { plan } = await readPlan(serviceId, session);
    let others = [...new Set(asked)].filter((other) => other !== serviceId);
    let notCompared = 0;
    if (!asked) {
      const listed = await rockGetAvailableRunsheetChannels(true);
      if (!listed.success) throw new Error('The other services could not be read');
      const same = copyTargets({ channelId: serviceId, name: plan.name }, listed.channels.map(({ id: channelId, name, time }) => ({ channelId, name, time })));
      others = same.slice(0, AT_ONCE - 1).map(({ channelId }) => channelId);
      notCompared = same.length - others.length;
    }
    if (!others.length) refuseUnread(session);
    const plans = [plan, ...(await Promise.all(others.map(async (other) => (await readPlan(other, session)).plan)))];
    const [songs, targets] = await Promise.all([
      songTitles(plans.flatMap(({ activities }) => activities.flatMap(({ songItemId }) => songItemId ?? []))),
      plan.canEdit ? listApplyTargets(serviceId) : null,
    ]);
    const slots = plans.map((one) => ({ service: named(one.channelId, one.name), status: 'ready' as const, plan: one }));
    const { rows, ready } = buildComparison(slots, 'all', (songId) => songs.get(songId) ?? `Song ${songId}`);
    const reference = ready[0];
    const label = (service: CompareService) => compactName(service, reference) || service.title;

    const differing = plans.length > 1 ? rows.filter(({ differs }) => differs) : [];
    const from = Number(page?.after ?? 0);
    const to = from + (page?.limit ?? PAGE_DEFAULT);
    const left = Math.max(0, differing.length - to);
    const differences = differing.slice(from, to).map((row) => ({
      title: oneLine(row.title),
      ...(row.heading ? { section: true as const } : {}),
      tags: row.tags.map((tag) => oneLine(tag)),
      services: row.present.map((cell) => ({
        serviceId: cell.service.channelId,
        segmentId: cell.activityId,
        start: cell.start,
        ...(row.titleDiffers ? { title: oneLine(cell.title) } : {}),
        ...(cell.moved ? { moved: oneLine(cell.moved) } : {}),
        values: [
          ...row.fields.filter(({ key }) => !row.same[key]).map(({ key, label: name }) => ({ field: oneLine(name), value: oneLine(cell.values[key], 600) || null })),
          ...(row.heading && !row.same.setTime ? [{ field: 'Set time', value: oneLine(cell.values.setTime) || null }] : []),
        ],
      })),
    }));

    const services = ready.map((service) => ({ serviceId: service.channelId, name: service.title, day: service.day, time: service.time }));
    const labels = new Map(ready.map((service) => [service.channelId, label(service)]));
    const canTake = targets === null ? [] : targets.success ? targets.targets.map(({ channelId, name }) => ({ serviceId: channelId, name: oneLine(name) })) : null;
    const canTakeUnread = targets !== null && (!targets.success || Boolean(targets.incomplete));
    const body = differences.flatMap((row) => [
      `- ${row.title}: ${row.tags.join(', ')}`,
      ...row.services.flatMap((one) => {
        const facts = [one.title && `called "${one.title}"`, one.moved, ...one.values.map(({ field, value }) => `${field}: ${value ?? 'empty'}`)].filter(Boolean);
        return facts.length ? [`   ${labels.get(one.serviceId)} [segmentId ${one.segmentId}]: ${facts.join('; ')}`] : [];
      }),
    ]);
    const none = plans.length < 2 ? 'There is no other service of this campus and day that you can see.' : 'Nothing differs, apart from start times.';
    return {
      text: [
        ...written([
          'Compared:',
          ...services.map((one, at) => `- ${one.name}, ${one.day} ${one.time}${at === 0 ? ' (the others are compared with this one)' : ''} [serviceId ${one.serviceId}]`),
          ...(body.length ? ['', ...body] : []),
          ...(canTake?.length ? ['', 'Can take changes from it:', ...canTake.map((one) => `- ${one.name} [serviceId ${one.serviceId}]`)] : []),
        ]),
        ...(!body.length ? [none] : []),
        ...(notCompared ? [`${notCompared} more services of that day were not compared. Name them in "with".`] : []),
        ...(canTakeUnread ? [canTake?.length ? 'More services may take changes: one could not be read just now.' : 'Which services can take changes could not be read just now.'] : []),
        ...(accessIncomplete(session) ? [ACCESS_INCOMPLETE] : []),
        ...(left ? [`${left} more differences on the next page.`] : []),
      ].join('\n'),
      // Null: it could not be read.
      data: { services, differences, notCompared, canTakeChanges: canTake?.length || !canTakeUnread ? canTake : null, canTakeChangesIncomplete: canTakeUnread, left },
      screen: {
        title: 'Compare services',
        line: services.map(({ name, day, time }) => `${name}, ${day} ${time}`).join('\n'),
        groups: [
          {
            rows: differences.map((row, at) => ({
              id: String(from + at),
              title: row.title,
              badge: row.tags[0],
              meta: row.services
                .map((one) => `${labels.get(one.serviceId)}: ${[one.title, one.moved, ...one.values.map(({ field, value }) => `${field}: ${value ?? 'empty'}`)].filter(Boolean).join('; ') || one.start}`)
                .join('\n'),
            })),
          },
        ],
        empty: none,
      },
      ...(left ? { next: String(to) } : {}),
    };
  },
};
