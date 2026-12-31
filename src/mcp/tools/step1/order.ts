import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import type { McpTool } from '../../kernel/app-mcp';
import { ORDER_TOOL, planOrderAnswer } from '../../order';
import { readPlan } from '../plan';
import { appOrigin, parsed, written } from '../words';

export const id = z.number().int().positive().max(2_147_483_647);
const input = z.object({ serviceId: id, segmentId: id.optional() }).strict();
type Input = z.infer<typeof input>;

export const order: McpTool<CallerSession, Input> = {
  name: ORDER_TOOL,
  title: 'Order of a service',
  description:
    'Reads the order of one service now: its activities with planned start times and lengths, and which one is on now. Give segmentId to learn what follows an activity. Notes, people and songs are not included: use runsheet_service_details for those. Call it again to refresh.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      serviceId: { type: 'integer', minimum: 1, description: 'From runsheet_services.' },
      segmentId: { type: 'integer', minimum: 1, description: 'An activity from an earlier answer for the same service.' },
    },
    required: ['serviceId'],
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => parsed(input, raw),
  run: async ({ serviceId, segmentId }, { session }) => {
    const { plan } = await readPlan(serviceId, session);
    const { text, data, screen } = planOrderAnswer(plan, segmentId, new Date(), appOrigin());
    return { text: written(text.split('\n')).join('\n'), data, screen: { ...screen } };
  },
};
