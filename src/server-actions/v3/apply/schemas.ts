import { z } from 'zod';
import { MAX_APPLY_CHANGES } from '@/lib/v3/apply/types';
import { canonicalFieldKey, MAX_FIELD_VALUE_LENGTH } from '@/lib/v3/plan/fields';
import { ChannelIdSchema, ItemIdSchema } from '@/server-actions/v3/plan/schemas';

const ChangeIdSchema = z.string().min(1).max(200);
const ValueSchema = z.string().max(MAX_FIELD_VALUE_LENGTH);
const unique = (values: readonly string[]) => new Set(values).size === values.length;

const ChangeSchema = z.discriminatedUnion('kind', [
  z.object({
    id: ChangeIdSchema,
    kind: z.literal('field'),
    itemId: ItemIdSchema,
    field: z.string().trim().min(1).max(120),
    before: ValueSchema,
    after: ValueSchema,
  }),
  z.object({ id: ChangeIdSchema, kind: z.literal('delete'), itemId: ItemIdSchema, title: ValueSchema, siblingKey: z.string().trim().max(200).optional(), section: z.literal(true).optional() }),
]);

/** One change per activity field and one delete per activity. */
const ChangesSchema = z
  .array(ChangeSchema)
  .min(1)
  .max(MAX_APPLY_CHANGES)
  .refine((changes) => unique(changes.map((c) => c.id)))
  .refine((changes) => unique(changes.map((c) => `${c.itemId}:${c.kind === 'field' ? canonicalFieldKey(c.field) : ''}`)));

export const ReadApplyTargetSchema = z.object({
  sourceChannelId: ChannelIdSchema,
  targetChannelId: ChannelIdSchema,
  changes: ChangesSchema,
});

export const ApplyToTargetSchema = ReadApplyTargetSchema.extend({
  selected: z
    .array(z.object({ id: ChangeIdSchema, targetItemId: ItemIdSchema, seen: ValueSchema }))
    .min(1)
    .max(MAX_APPLY_CHANGES)
    .refine((selected) => unique(selected.map((s) => s.id))),
}).refine(({ changes, selected }) => {
  const ids = new Set(changes.map((c) => c.id));
  return selected.every((s) => ids.has(s.id));
});
