import { formatChannelDateDisplay, extractChannelTime, extractChannelTitleDisplay } from '@/lib/runsheetDate';
import { getRunsheetDateKey, getRunsheetTimeZone, getSegmentProgress, readCampusClock } from '@/lib/runsheetLiveProgress';
import { formatDuration } from '@/lib/v3/plan/duration';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { ServiceGroup, ServiceRow } from '@/lib/v3/services/serviceList';
import type { RunsheetDetails } from '@/types/Runsheet';
import { formatClock } from '@/v3/workspace/model';
import type { ChatResult, Row } from './chat-app';

/** The two answers this app gives in a chat. Both are built from named fields, so nothing else on a runsheet can leak in. */

export const SERVICES_TOOL = 'runsheet_services';
export const ORDER_TOOL = 'runsheet_order';

const when = (title: string) => [formatChannelDateDisplay(title), extractChannelTime(title)].filter(Boolean).join(', ');

export interface ServicesQuery {
  campus?: string;
  query?: string;
}

export function servicesAnswer(groups: ServiceGroup[], campuses: readonly string[], asked: ServicesQuery): ChatResult {
  const shown = groups.filter((group) => group.key !== 'archived');
  const args = { ...asked };
  const line = (row: ServiceRow) => `- ${row.name}, ${when(row.title)}${row.flags.youServe ? ' (you serve)' : ''} [serviceId ${row.id}]`;
  const empty = asked.query || asked.campus ? 'No upcoming services match. Clear a filter to see more.' : 'You have no upcoming services in Runsheet.';
  return {
    text: shown.length > 0 ? shown.map((group) => [group.label, ...group.services.map(line)].join('\n')).join('\n\n') : empty,
    data: {
      services: shown.flatMap((group) =>
        group.services.map((row) => ({
          serviceId: row.id,
          name: row.name,
          campus: row.campus,
          date: row.date,
          time: row.time,
          group: group.label,
          youServe: row.flags.youServe,
        })),
      ),
    },
    screen: {
      title: 'Services',
      form: {
        tool: SERVICES_TOOL,
        fields: [
          { type: 'search', name: 'query', label: 'Find a service', value: asked.query, maxLength: 80 },
          ...(campuses.length > 1 || asked.campus
            ? [
                {
                  type: 'choice' as const,
                  name: 'campus',
                  label: 'Campus',
                  value: asked.campus ?? '',
                  options: [{ value: '', label: 'All' }, ...campuses.map((code) => ({ value: code, label: code }))],
                },
              ]
            : []),
        ],
      },
      groups: shown.map((group) => ({
        label: group.label,
        rows: group.services.map((row) => ({
          id: String(row.id),
          title: row.name,
          meta: when(row.title),
          ...(row.flags.youServe ? { badge: 'You serve' } : {}),
          open: { tool: ORDER_TOOL, args: { serviceId: row.id } },
        })),
      })),
      empty,
      refresh: { tool: SERVICES_TOOL, args },
    },
  };
}

export function orderAnswer(details: RunsheetDetails, segmentId: number | undefined, now: Date, appOrigin: string | undefined): ChatResult {
  // The plan model drops roster rows and the restricted columns. Only four plain fields of it go any further.
  const plan = buildServicePlan({ details, canEdit: false, roster: null, now });
  const clock = readCampusClock(now, getRunsheetTimeZone(plan.name));
  const dateKey = getRunsheetDateKey(plan.name);
  const segments = plan.activities.map((activity, index) => ({
    segmentId: activity.id,
    position: index + 1,
    title: activity.titleText.trim() || 'Untitled',
    start: formatClock(activity.plannedStartMinutes),
    minutes: Math.round(activity.durationMinutes * 60) / 60,
    length: formatDuration(activity.durationMinutes),
    now: getSegmentProgress(dateKey, activity.plannedStartMinutes, activity.plannedEndMinutes, clock) === 'current',
  }));
  type Segment = (typeof segments)[number];
  const follows = (segment: Segment) => {
    const next = segments[segment.position];
    return next ? `Next: ${next.title} at ${next.start}, ${next.length}.` : 'Nothing follows. This is the last item.';
  };

  const name = extractChannelTitleDisplay(plan.name);
  const span = segments.length > 0 ? `${formatClock(plan.serviceStartMinutes)} to ${formatClock(plan.plannedEndMinutes)}` : '';
  const line = [when(plan.name), span].filter(Boolean).join(' · ');
  const selected = segments.find((segment) => segment.segmentId === segmentId);
  const gone = segmentId !== undefined && !selected;
  const goneText = 'That item is no longer in this runsheet.';
  const serviceId = details.channelId;

  const row = (segment: Segment): Row => ({
    id: String(segment.segmentId),
    lead: segment.start,
    title: segment.title,
    meta: segment.length,
    ...(segment.now ? { badge: 'Now' } : {}),
    pick: {
      says: `Selected in ${name}: ${segment.position}. ${segment.title}, ${segment.start}, ${segment.length} [segmentId ${segment.segmentId}]. ${follows(segment)}`,
      note: follows(segment),
      ask: `What follows ${segment.title} in ${name}?`,
    },
  });

  const { length: _length, now: _now, ...picked } = selected ?? ({} as Segment);
  const next = selected && segments[selected.position];
  return {
    text: [
      `${name} [serviceId ${serviceId}]`,
      line,
      ...(segments.length > 0
        ? segments.map((s) => `${s.position}. ${s.start} ${s.title} (${s.length})${s.now ? ' <- now' : ''} [segmentId ${s.segmentId}]`)
        : ['This runsheet has no items yet.']),
      ...(selected ? [`Selected: ${selected.position}. ${selected.title}. ${follows(selected)}`] : []),
      ...(gone ? [goneText] : []),
    ].join('\n'),
    data: {
      service: { serviceId, name, when: when(plan.name), start: formatClock(plan.serviceStartMinutes), end: formatClock(plan.plannedEndMinutes) },
      segments: segments.map(({ length: _l, ...segment }) => segment),
      ...(selected
        ? { selected: picked, next: next ? { segmentId: next.segmentId, position: next.position, title: next.title, start: next.start, minutes: next.minutes } : null }
        : {}),
      readAt: now.toISOString(),
    },
    screen: {
      title: name,
      line,
      back: { label: 'Services', tool: SERVICES_TOOL },
      ...(gone ? { notices: [{ tone: 'info', text: goneText }] } : {}),
      groups: [{ rows: segments.map(row) }],
      ...(selected ? { selected: String(selected.segmentId) } : {}),
      empty: 'This runsheet has no items yet.',
      refresh: { tool: ORDER_TOOL, args: { serviceId } },
      ...(appOrigin ? { link: { label: 'Open in Runsheet', href: `${appOrigin}/services/${serviceId}` } } : {}),
    },
  };
}
