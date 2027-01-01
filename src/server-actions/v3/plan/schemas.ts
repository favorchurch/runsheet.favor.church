import { z } from 'zod';
import {
  DRAFT_ID_PATTERN,
  MAX_DRAFT_DELETES,
  MAX_DRAFT_FIELDS,
  MAX_DRAFT_GROUPS,
  MAX_DRAFT_MOVES,
  MAX_DRAFT_NEW_ROWS,
  MAX_DRAFT_ORDER,
} from '@/lib/v3/plan/draft/types';
import { canonicalFieldKey, MAX_DURATION_MINUTES, MAX_FIELD_VALUE_LENGTH } from '@/lib/v3/plan/fields';
import { SECTION_CHANGE_FIELDS } from '@/lib/v3/sections/change/types';
import { PG_INT4_MAX } from '@/server-actions/v3/internal/channelAccess';

export const ChannelIdSchema = z.number().int().positive().max(PG_INT4_MAX);
export const ItemIdSchema = z.number().int().positive().max(PG_INT4_MAX);
/** A song, or 0: music with no song picked. */
const SongIdSchema = z.number().int().min(0).max(PG_INT4_MAX);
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
  songItemId: SongIdSchema.nullable().optional(),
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
  whole: z.boolean().optional(),
});

export const ItemActionInputSchema = z.object({
  channelId: ChannelIdSchema,
  itemId: ItemIdSchema,
});

const BaseFieldsSchema = z.record(FieldSchema, ValueSchema).refine((v) => Object.keys(v).length <= 100);

/** `baseFields`: the row as the person had it, so one someone else has changed since is not deleted unseen. */
export const DeleteActivityInputSchema = ItemActionInputSchema.extend({ baseFields: BaseFieldsSchema.optional() });

export const ActivitySnapshotSchema = z.object({
  title: ValueSchema,
  durationMinutes: DurationSchema,
  songItemId: SongIdSchema.nullable(),
  attributeValues: z.record(z.string().trim().min(1).max(120), ValueSchema).refine((v) => Object.keys(v).length <= 100),
  afterItemId: ItemIdSchema.nullable(),
  position: z.number().int().min(0).max(5000),
  restoredFrom: z.object({ point: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), itemId: ItemIdSchema }).strict().optional(),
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
    remove: z.object({ itemId: ItemIdSchema, title: ValueSchema, section: ValueSchema }).optional(),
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

const DraftIdSchema = z.string().regex(DRAFT_ID_PATTERN);
const DraftRefSchema = z.union([ItemIdSchema, DraftIdSchema]);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const DraftRowBaseSchema = z.object({ itemId: ItemIdSchema, baseFields: BaseFieldsSchema });

const DraftSectionGroupSchema = z
  .object({
    groupId: DraftIdSchema,
    fields: z
      .array(z.object({ itemId: DraftRefSchema, field: z.enum(SECTION_CHANGE_FIELDS), baseValue: BaseValueSchema, value: ValueSchema }))
      .max(MAX_SECTION_FIELDS),
    insert: z
      .object({ beforeItemId: DraftRefSchema.nullable(), afterItemId: DraftRefSchema.nullable(), title: ValueSchema, section: SectionTimingSchema })
      .optional(),
    remove: DraftRowBaseSchema.optional(),
  })
  .refine(({ fields, insert, remove }) => fields.length > 0 || insert || remove, 'Nothing to change.');

/** How often the person has set a cell or place again since it was stored: part of its fingerprint. */
const EditNumberSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional();

/** The one Save (runsheet 542). Every limit is checked before any Rock call. */
export const SaveDraftInputSchema = z
  .object({
    channelId: ChannelIdSchema,
    saveKey: DraftIdSchema,
    baseOrder: z.array(ItemIdSchema).max(MAX_DRAFT_ORDER).refine(unique, 'Row ids must be unique.'),
    fields: z
      .array(
        z.object({
          itemId: ItemIdSchema,
          field: FieldSchema,
          baseValue: BaseValueSchema,
          value: ValueSchema,
          restoring: z.boolean().optional(),
          songItemId: SongIdSchema.nullable().optional(),
          edit: EditNumberSchema,
        }),
      )
      .max(MAX_DRAFT_FIELDS),
    newRows: z
      .array(
        z.object({
          clientId: DraftIdSchema,
          afterItemId: DraftRefSchema.nullable(),
          title: ValueSchema,
          durationMinutes: DurationSchema,
          songItemId: SongIdSchema.nullable().optional(),
          attributeValues: BaseFieldsSchema.optional(),
        }),
      )
      .max(MAX_DRAFT_NEW_ROWS),
    groups: z.array(DraftSectionGroupSchema).max(MAX_DRAFT_GROUPS),
    moves: z.array(z.object({ itemId: ItemIdSchema, afterItemId: DraftRefSchema.nullable(), edit: EditNumberSchema })).max(MAX_DRAFT_MOVES),
    deletes: z.array(DraftRowBaseSchema).max(MAX_DRAFT_DELETES),
  })
  .superRefine((draft, ctx) => {
    const refuse = (ok: boolean, message: string) => {
      if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    };
    const { fields, newRows, groups, moves, deletes } = draft;
    refuse(fields.length + newRows.length + groups.length + moves.length + deletes.length > 0, 'Nothing to save.');
    const made = [...newRows.map((row) => row.clientId), ...groups.filter((g) => g.insert).map((g) => g.groupId)];
    refuse(unique(made) && unique(groups.map((g) => g.groupId)), 'Draft ids must be unique.');
    const cells = [...fields, ...groups.flatMap((g) => g.fields)];
    refuse(unique(cells.map((cell) => `${cell.itemId}:${canonicalFieldKey(cell.field)}`)), 'One value per field.');
    refuse(unique(moves.map((m) => m.itemId)), 'One place per row.');
    const removed = [...deletes.map((d) => d.itemId), ...groups.flatMap((g) => (g.remove ? [g.remove.itemId] : []))];
    refuse(unique(removed), 'A row is removed once.');
    const gone = new Set<number | string>(removed);
    refuse(![...cells, ...moves].some((change) => gone.has(change.itemId)), 'A removed row takes no other change.');
    const places = [...newRows, ...moves, ...groups.flatMap((g) => g.insert ?? [])].map((placed) => placed.afterItemId);
    refuse(unique(places), 'Two rows cannot be directly under the same row.');
    const known = new Set(made);
    const refs = [
      ...cells.map((cell) => cell.itemId),
      ...newRows.map((row) => row.afterItemId),
      ...moves.map((m) => m.afterItemId),
      ...groups.flatMap((g) => (g.insert ? [g.insert.beforeItemId, g.insert.afterItemId] : [])),
    ];
    refuse(refs.every((ref) => typeof ref !== 'string' || known.has(ref)), 'A change points at a row this draft does not make.');
  });

export const ApplyOfflineBatchInputSchema = z.object({
  channelId: ChannelIdSchema,
  ops: z
    .array(OfflineOpSchema)
    .min(1)
    .max(MAX_OFFLINE_OPS)
    .refine((ops) => new Set(ops.map((op) => op.opId)).size === ops.length, 'Op ids must be unique.'),
});
