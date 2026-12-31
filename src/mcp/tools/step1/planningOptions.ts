import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { GROW_EDITOR_ROLE } from '@/lib/permissions';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';
import { SERVICE_TYPE_LABELS, SERVICE_TYPES, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { listEventSuggestions } from '@/server-actions/eventSuggestions';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { getScheduleChoices } from '@/server-actions/v3/services/getScheduleChoices';
import { getServicePlanningOptions } from '@/server-actions/v3/services/planningOptions';
import { listTemplates } from '@/server-actions/v3/templates/templateActions';
import { ToolInputError, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { ACCESS_INCOMPLETE, accessIncomplete, day, oneLine, parsed, refuseUnread, written } from '../words';

const ABOUT = ['new_service', 'templates', 'times', 'events', 'suggestions'] as const;
const input = z
  .object({
    about: z.enum(ABOUT),
    campus: z.enum(RUNSHEET_CAMPUS_CODES as unknown as [RunsheetCampusCode, ...RunsheetCampusCode[]]).optional(),
    type: z.enum(SERVICE_TYPES as unknown as [ServiceType, ...ServiceType[]]).optional(),
    date: day.optional(),
    query: z.string().trim().max(100).optional(),
  })
  .strict();
type Input = z.infer<typeof input>;

/** What one question answers: the lines people wrote, the same as data, and what to say when there is nothing. */
type Found = { lines: string[]; data: Record<string, unknown>; none: string };

function needed<T>(value: T | undefined, name: string, about: string): T {
  if (value === undefined) throw new ToolInputError(`${name}: needed for ${about}.`);
  return value;
}

/** The app's own sentence for a refusal or a failed read. Neither is ever told as "none", nor an unread access as "no". */
const refuse = (session: CallerSession, error: string | undefined): never => {
  refuseUnread(session);
  throw new ToolRefusal(oneLine(error) || 'Runsheet could not read that just now. Try again in a moment.');
};

const ANSWERS: Record<(typeof ABOUT)[number], (asked: Input, session: CallerSession) => Promise<Found>> = {
  new_service: async () => {
    const { campuses } = await getServicePlanningOptions();
    return {
      lines: campuses.map(({ campus, types, timeZone }) => `- ${campus}: ${types.map((type) => SERVICE_TYPE_LABELS[type]).join(', ')} (${timeZone})`),
      data: { mayStart: campuses.map(({ campus, types, timeZone }) => ({ campus, types, timeZone })) },
      none: 'You may not start new services.',
    };
  },
  templates: async ({ campus, type }, session) => {
    // The Services page gives the templates to these people only.
    if (plannerCampuses(session).length === 0) return refuse(session, 'Only people who may start new services can see the templates.');
    const read = await listTemplates(campus);
    if (!read.success) return refuse(session, read.error);
    const templates = read.templates
      .filter((template) => !type || template.type === type)
      .map((template) => ({
        templateId: template.id,
        name: oneLine(template.name),
        campus: template.campus,
        type: template.type,
        isDefault: read.defaults.some(({ templateId }) => templateId === template.id),
        canEdit: template.canEdit,
      }));
    return {
      lines: templates.map((one) => `- ${one.name}, ${one.campus}, ${one.type}${one.isDefault ? ', the default' : ''}${one.canEdit ? ', you may edit' : ''} [templateId ${one.templateId}]`),
      data: { templates },
      none: 'No template that you can see fits.',
    };
  },
  times: async ({ campus, type, date }, session) => {
    const read = await getScheduleChoices({
      campus: needed(campus, 'campus', 'times'),
      type: needed(type, 'type', 'times'),
      date: needed(date, 'date', 'times'),
    });
    if (!read.ok) return refuse(session, read.error);
    const times = read.choices.map((choice) => ({ scheduleId: choice.id, name: oneLine(choice.name), time: choice.time }));
    return {
      lines: times.map((one) => `- ${one.time} ${one.name} [scheduleId ${one.scheduleId}]`),
      data: { times, timeZone: read.timeZone, mayAddTime: read.canAddSchedule },
      none: 'Rock has no time for that campus, type and date.',
    };
  },
  events: async ({ campus, date, query }, session) => {
    if (!query && !date) throw new ToolInputError('query: give words or a date to look for events.');
    const read = await rockSearchEvents({ campus: needed(campus, 'campus', 'events'), query: query ?? '', date });
    if (!read.success) return refuse(session, read.error);
    const events = read.matches.map((match) => ({
      title: oneLine(match.title),
      date: match.date,
      venue: oneLine(match.venue) || null,
      sessions: match.sessions.map(({ time, hasRunsheet, channelId }) => ({ time, hasRunsheet, ...(channelId ? { serviceId: channelId } : {}) })),
    }));
    return {
      lines: events.map((one) => {
        const sessions = one.sessions.map(({ time, hasRunsheet, serviceId }) => `${time}${serviceId ? ` [serviceId ${serviceId}]` : hasRunsheet ? '' : ' without a runsheet'}`);
        return `- ${[one.title, one.date, one.venue, sessions.join(' and ')].filter(Boolean).join(', ')}`;
      }),
      data: { events },
      none: 'No event fits.',
    };
  },
  suggestions: async ({ campus }, session) => {
    const read = await listEventSuggestions({ campus: needed(campus, 'campus', 'suggestions') });
    if (!read.success) return refuse(session, read.error);
    const suggestions = read.suggestions.map((one) => ({
      suggestionId: one.id,
      title: oneLine(one.title),
      date: one.date,
      times: one.sessions,
      venue: oneLine(one.venue) || null,
      suggestedAt: one.createdAt,
    }));
    return {
      lines: suggestions.map((one) => `- ${[one.title, one.date, one.times.join(' and '), one.venue].filter(Boolean).join(', ')} [suggestionId ${one.suggestionId}]`),
      data: { suggestions },
      none: 'No event suggestion waits for an answer.',
    };
  },
};

export const planningOptions: McpTool<CallerSession, Input> = {
  name: 'runsheet_planning_options',
  title: 'What a new service can use',
  description:
    'Gives what is needed to plan a new service: new_service (campuses and types this person may start), templates (for people who may start one), times (Rock schedules on a date; needs campus, type and date), events (search by words or date; needs campus) and suggestions (events waiting for an editor; needs campus). It creates nothing.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      about: { type: 'string', enum: [...ABOUT], description: 'What to give.' },
      campus: { type: 'string', enum: [...RUNSHEET_CAMPUS_CODES], description: 'Needed for times, events and suggestions.' },
      type: { type: 'string', enum: [...SERVICE_TYPES], description: 'The type of service. Needed for times, narrows templates.' },
      date: { type: 'string', description: 'YYYY-MM-DD, on the campus calendar. Needed for times, narrows events.' },
      query: { type: 'string', maxLength: 100, description: 'Words from the name of an event.' },
    },
    required: ['about'],
    additionalProperties: false,
  },
  // Those who see a campus's services, and Grow editors. Someone rostered on one service plans none.
  visibleTo: ({ rolesMap }) => ['editor', 'viewer', GROW_EDITOR_ROLE].some((role) => rolesMap[role]?.length),
  parse: (raw) => parsed(input, raw),
  run: async (asked, { session }) => {
    const { lines, data, none } = await ANSWERS[asked.about](asked, session);
    // Times and suggestions do not depend on who asks once they are given at all. The others may leave something out.
    const incomplete = asked.about !== 'times' && asked.about !== 'suggestions' && accessIncomplete(session);
    if (!lines.length && incomplete) refuseUnread(session);
    return {
      text: [...(lines.length ? written(lines) : [none]), ...(incomplete ? [ACCESS_INCOMPLETE] : [])].join('\n'),
      data: { about: asked.about, ...data, accessIncomplete: incomplete },
      screen: {},
    };
  },
};
