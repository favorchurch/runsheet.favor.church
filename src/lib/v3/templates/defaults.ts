/**
 * One default per campus and type. Rock has no transactions or conditional
 * writes, so the invariant is kept in two layers:
 *
 * 1. Every default change for a campus and type runs through one in-process
 *    queue, so two requests on the same server never interleave their reads
 *    and writes.
 * 2. Inside the queue the template list is re-read from Rock before writing,
 *    and read back after: a default another server set in the meantime is
 *    cleared and the target re-set, up to a few rounds, and the change fails
 *    loudly when it still does not converge.
 */
import { FALSE_VALUE, TEMPLATE_ATTRIBUTES, planDefaultWrites, toTemplateRecord, type TemplateRecord, type TemplateType } from './model';
import { applyAttributeWrites, listTemplateChannels, type TemplateRock } from './rock';
import type { RunsheetCampusCode } from '../../runsheetCampus';

export const DEFAULT_RECONCILE_ROUNDS = 3;

export class DefaultConflictError extends Error {}

type DefaultScope = { campus: RunsheetCampusCode; type: TemplateType };

const queues = new Map<string, Promise<unknown>>();

/** Runs `fn` after every earlier default change for the same campus and type has settled. */
export async function serializeDefaultChange<T>(scope: DefaultScope, fn: () => Promise<T>): Promise<T> {
  const key = `${scope.campus}:${scope.type}`;
  const previous = queues.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(fn);
  queues.set(key, current);
  try {
    return await current;
  } finally {
    if (queues.get(key) === current) queues.delete(key);
  }
}

export async function readTemplateRecords(rock: TemplateRock): Promise<TemplateRecord[]> {
  return (await listTemplateChannels(rock)).flatMap((channel) => toTemplateRecord(channel) ?? []);
}

function defaultsOf(records: TemplateRecord[], scope: DefaultScope): TemplateRecord[] {
  return records.filter((t) => t.campus === scope.campus && t.type === scope.type && t.isDefault);
}

/** Makes `target` the only default of its campus and type, verified by a read-back. */
export function setSoleDefault(
  rock: TemplateRock,
  target: { id: number } & DefaultScope,
): Promise<void> {
  return serializeDefaultChange(target, async () => {
    let records = await readTemplateRecords(rock);
    for (let round = 1; round <= DEFAULT_RECONCILE_ROUNDS; round++) {
      await applyAttributeWrites(rock, planDefaultWrites(records, target));
      records = await readTemplateRecords(rock);
      const defaults = defaultsOf(records, target);
      if (defaults.length === 1 && defaults[0].id === target.id) return;
    }
    throw new DefaultConflictError(
      `Another default change for ${target.campus} ${target.type} templates happened at the same time.`,
    );
  });
}

/** Clears `templateId`'s default flag, in the same queue as default changes. */
export function clearDefault(rock: TemplateRock, templateId: number, scope: DefaultScope): Promise<void> {
  return serializeDefaultChange(scope, () =>
    applyAttributeWrites(rock, [{ channelId: templateId, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: FALSE_VALUE }]),
  );
}
