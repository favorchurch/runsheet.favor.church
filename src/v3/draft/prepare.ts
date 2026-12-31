'use client';

/**
 * A draft Save as it may leave the browser (runsheet 542): rich text and titles are sanitised first, as on
 * the live field save.
 */
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import type { SaveDraftInput } from '@/lib/v3/plan/draft/types';
import { TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';

export function prepareDraftInput(plan: Pick<ServicePlan, 'columns'>, input: SaveDraftInput): SaveDraftInput {
  const clean = (field: string, value: string) =>
    prepareSaveFieldInput(plan, { channelId: input.channelId, itemId: 1, field, baseValue: null, value }).value;
  const cleanAll = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([field, value]) => [field, clean(field, value)]));
  return {
    ...input,
    fields: input.fields.map((change) => ({ ...change, value: clean(change.field, change.value) })),
    newRows: input.newRows.map((row) => ({
      ...row,
      title: clean(TITLE_FIELD_KEY, row.title),
      ...(row.attributeValues ? { attributeValues: cleanAll(row.attributeValues) } : {}),
    })),
    groups: input.groups.map((group) => ({
      ...group,
      fields: group.fields.map((change) => ({ ...change, value: clean(change.field, change.value) })),
      ...(group.insert ? { insert: { ...group.insert, title: clean(TITLE_FIELD_KEY, group.insert.title) } } : {}),
    })),
  };
}
