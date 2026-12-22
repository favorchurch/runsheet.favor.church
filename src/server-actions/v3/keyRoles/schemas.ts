import { z } from 'zod';
import { ChannelIdSchema } from '@/server-actions/v3/plan/schemas';

const RoleTitleSchema = z.string().trim().min(1).max(120);

export const KeyRoleTeamInputSchema = z.object({
  channelId: ChannelIdSchema,
  roleTitle: RoleTitleSchema,
});

export const KeyRoleChangeInputSchema = z.object({
  channelId: ChannelIdSchema,
  roleTitle: RoleTitleSchema,
  op: z.enum(['add', 'remove']),
  personId: z.number().int().positive().max(2_147_483_647),
});
