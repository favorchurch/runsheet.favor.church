import { z } from 'zod';
import { MAX_DURATION_MINUTES, MAX_FIELD_VALUE_LENGTH } from '@/lib/v3/plan/fields';
import { SECTION_CHANGE_FIELDS } from '@/lib/v3/sections/change/types';
import { PG_INT4_MAX } from '@/server-actions/v3/internal/channelAccess';

export const ChannelIdSchema = z.number().int().positive().max(PG_INT4_MAX);
export const ItemIdSchema = z.number().int().positive().max(PG_INT4_MAX);
const FieldSchema = z.string().trim().min(1).max(120);
const ValueSchema = z.string().max(MAX_FIELD_VALUE_LENGTH);
const BaseValueSchema = z.string().max(MAX_FIELD_VALUE_LENGTH).nullable();
const DurationSchema = z.number().finite().min(0).max(MAX_DURATION_MINUTES);
const ClientIdSchema = z.string().trim().min(1).max(100);
const ItemRefSchema = z.union([ItemIdSchema, ClientIdSchema]);
const DirectionSchema = z.enum(['up', 'down']);

export const SaveFieldInputSchema = z.object({
  channelId: ChannelIdSchema,
  itemId: ItemIdSchema,
  field: FieldSchema,
  baseValue: BaseValueSchema,
  value: ValueSchema,
  restoring: z.boolean().optional(),
});

export const SectionTimingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('end'), minutes: DurationSchema }),
  z.object({ kind: z.literal('length'), minutes: DurationSchema }),
]);

export const AddActivityInputSchema = z.object({
  channelId: ChannelIdSchema,
  afterItemId: ItemIdSchema.nullable().optional(),
  title: ValueSchema,
  durationMinutes: DurationSchema.optional(),
  /** Adds a section heading instead: it takes no time, so `durationMinutes` is ignored. */
  section: SectionTimingSchema.optional(),
});

/** No runsheet is read past this many rows, so no move passes more. */
export const MAX_MOVE_PASSING = 5000;

export const MoveActivityInputSchema = z.object({
  channelId: ChannelIdSchema,
  itemId: ItemIdSchema,
  direction: DirectionSchema,
  passing: z.array(ItemIdSchema).min(1).max(MAX_MOVE_PASSING).optional(),
});

export const ItemActionInputSchema = z.object({
  channelId: ChannelIdSchema,
  itemId: ItemIdSchema,
});

export const ActivitySnapshotSchema = z.object({
  title: ValueSchema,
  durationMinutes: DurationSchema,
  songItemId: ItemIdSchema.nullable(),
  attributeValues: z.record(z.string().trim().min(1).max(120), ValueSchema).refine((v) => Object.keys(v).length <= 100),
  afterItemId: ItemIdSchema.nullable(),
  position: z.number().int().min(0).max(5000),
});

/** Short enough to fit Rock's 100-character ForeignKey with the op marker prefix. */
const OpIdSchema = z.string().trim().min(1).max(64);

/** A change and its inverse touch one heading and the rows under it. */
export const MAX_SECTION_FIELDS = 200;

export const ApplySectionChangeInputSchema = z
  .object({
    channelId: ChannelIdSchema,
    requestKey: OpIdSchema,
    fields: z
      .array(z.object({ itemId: ItemIdSchema, field: z.enum(SECTION_CHANGE_FIELDS), baseValue: BaseValueSchema, value: ValueSchema }))
      .max(MAX_SECTION_FIELDS)
      .refine((fields) => new Set(fields.map((f) => `${f.itemId}:${f.field}`)).size === fields.length, 'One value per field.'),
    insert: z.object({ beforeItemId: ItemIdSchema.nullable(), title: ValueSchema, section: SectionTimingSchema }).optional(),
    remove: z.object({ itemId: ItemIdSchema }).optional(),
  })
  .refine(({ fields, insert, remove }) => fields.length > 0 || insert || remove, 'Nothing to change.')
  .refine(
    ({ fields, insert, remove }) => !remove || (insert?.beforeItemId !== remove.itemId && fields.every((f) => f.itemId !== remove.itemId)),
    'A removed row takes no other change.',
  );

export const RestoreActivityInputSchema = z.object({
  channelId: ChannelIdSchema,
  snapshot: ActivitySnapshotSchema,
  requestKey: OpIdSchema.optional(),
});

export const OfflineOpSchema = z.discriminatedUnion('kind', [
  z.object({ opId: OpIdSchema, kind: z.literal('saveField'), itemId: ItemRefSchema, field: FieldSchema, baseValue: BaseValueSchema, value: ValueSchema }),
  z.object({
    opId: OpIdSchema,
    kind: z.literal('add'),
    clientId: ClientIdSchema.optional(),
    afterItemId: ItemRefSchema.nullable(),
    title: ValueSchema,
    durationMinutes: DurationSchema.optional(),
  }),
  z.object({
    opId: OpIdSchema,
    kind: z.literal('move'),
    itemId: ItemRefSchema,
    direction: DirectionSchema,
    baseAfterItemId: ItemRefSchema.nullable().optional(),
  }),
  z.object({ opId: OpIdSchema, kind: z.literal('duplicate'), clientId: ClientIdSchema.optional(), itemId: ItemRefSchema }),
  z.object({ opId: OpIdSchema, kind: z.literal('delete'), itemId: ItemRefSchema }),
]);

export const MAX_OFFLINE_OPS = 200;

export const ApplyOfflineBatchInputSchema = z.object({
  channelId: ChannelIdSchema,
  ops: z
    .array(OfflineOpSchema)
    .min(1)
    .max(MAX_OFFLINE_OPS)
    .refine((ops) => new Set(ops.map((op) => op.opId)).size === ops.length, 'Op ids must be unique.'),
});
