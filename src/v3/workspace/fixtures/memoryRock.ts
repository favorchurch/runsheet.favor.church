import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot, type SaveFieldResult, type ServicePlan } from '@/lib/v3/plan/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { WorkspaceActions } from '../types';
import { fixtureActions } from './data';

type Held = Pick<ActivitySnapshot, 'title' | 'durationMinutes' | 'songItemId' | 'attributeValues'>;

const history = { recorded: false, reason: 'unconfigured' as const };
const copy = (row: Held): Held => ({ ...row, attributeValues: { ...row.attributeValues } });

/**
 * An in-memory Rock for the Undo and Redo renders (issue 307): the field save and the row actions keep what they are
 * given, so an activity brought back holds what it held when it was taken out. Nothing leaves the browser.
 */
export function memoryRock(plan: Pick<ServicePlan, 'activities'>): { save: FieldSaveTransport; actions: WorkspaceActions; read: (itemId: number) => Held | undefined } {
  const order = fixtureActions(plan);
  const rows = new Map<number, Held>(
    plan.activities.map((a) => [a.id, copy({ title: a.title, durationMinutes: a.durationMinutes, songItemId: a.songItemId, attributeValues: a.fields })]),
  );
  /** Keeps a row under the id the action answered with. */
  const under = async <T extends { status: string }>(answer: Promise<T>, row: Held): Promise<T> => {
    const result = await answer;
    if ('itemId' in result) rows.set(result.itemId as number, row);
    return result;
  };
  return {
    read: (itemId) => rows.get(itemId),
    save: async ({ itemId, field, value }): Promise<SaveFieldResult> => {
      const row = rows.get(itemId);
      if (!row) return { status: 'failed', reason: 'rock-error', error: 'This activity is no longer on the runsheet.' };
      row.attributeValues[field] = value;
      if (field === TITLE_FIELD_KEY) row.title = value;
      if (field === DURATION_FIELD_KEY) row.durationMinutes = Number(value) || 0;
      if (field === SONG_FIELD_KEY) row.songItemId = Number(value) || null;
      return { status: 'saved', itemId, field, value, history };
    },
    actions: {
      ...order,
      addActivity: (input) =>
        under(order.addActivity(input), { title: input.title ?? '', durationMinutes: input.durationMinutes ?? 0, songItemId: null, attributeValues: {} }),
      duplicateActivity: (input) => {
        const source = rows.get(input.itemId);
        return source ? under(order.duplicateActivity(input), copy(source)) : order.duplicateActivity(input);
      },
      deleteActivity: async (input) => {
        const result = await order.deleteActivity(input);
        const row = rows.get(input.itemId);
        if (!row || !('restore' in result)) return result;
        rows.delete(input.itemId);
        return { ...result, restore: { ...(result.restore as ActivitySnapshot), ...copy(row) } };
      },
      restoreActivity: (input) => {
        const { title, durationMinutes, songItemId, attributeValues } = input.snapshot;
        return under(order.restoreActivity(input), copy({ title, durationMinutes, songItemId, attributeValues }));
      },
    },
  };
}
